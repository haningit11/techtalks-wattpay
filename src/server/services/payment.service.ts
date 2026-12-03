import { randomBytes } from "node:crypto";
import { Prisma, type Payment, type PrismaClient } from "@/generated/prisma/client";
import { BillStatus, type SubscriptionStatus, type UserRole } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import {
  listPaymentsQuerySchema,
  paymentIdParamSchema,
  recordPaymentSchema,
  type ParsedRecordPayment,
} from "@/lib/validators/payment.schema";
import {
  AuthError,
  requireRecordAccess,
  requireRole,
  requireRouteAccess,
  requireUser,
  type SessionUser,
} from "@/server/auth/guards";

type User = SessionUser | null | undefined;
type PrismaExecutor = PrismaClient | Prisma.TransactionClient;

export const MAX_RECEIPT_GENERATION_ATTEMPTS = 5;

/**
 * Generates a collision-safe, human-readable receipt number scoped to the
 * bill's UTC billing month (`RCP-YYYYMM-XXXXXXXX`, 19 chars <= VARCHAR(50)).
 */
export function generateReceiptNumber(billingMonth: Date): string {
  const year = billingMonth.getUTCFullYear();
  const month = String(billingMonth.getUTCMonth() + 1).padStart(2, "0");
  const suffix = randomBytes(4).toString("hex").toUpperCase();
  return `RCP-${year}${month}-${suffix}`;
}

export class PaymentValidationError extends Error {
  constructor(
    message: string,
    readonly reason: "CURRENCY_MISMATCH" = "CURRENCY_MISMATCH",
  ) {
    super(message);
    this.name = "PaymentValidationError";
  }
}

export class PaymentNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PaymentNotFoundError";
  }
}

export type PaymentConflictReason =
  | "OVERPAYMENT"
  | "BILL_ALREADY_PAID"
  | "CONCURRENT_UPDATE"
  | "RECEIPT_NUMBER_COLLISION"
  | "IDEMPOTENCY_KEY_CONFLICT";

export class PaymentConflictError extends Error {
  constructor(
    message: string,
    readonly reason: PaymentConflictReason,
  ) {
    super(message);
    this.name = "PaymentConflictError";
  }
}

export interface ActiveActorRecord {
  id: string;
  role: UserRole;
  isActive: boolean;
  subscriberIsActive: boolean | null;
}

export interface BillForPayment {
  id: string;
  billingMonth: Date;
  totalAmount: Prisma.Decimal;
  currency: string;
  status: BillStatus;
  subscription: {
    id: string;
    subscriber: {
      id: string;
      routeId: string;
      userId: string | null;
      route: {
        id: string;
        isActive: boolean;
      };
    };
  };
}

export interface PaymentWithContext extends Payment {
  recordedBy: {
    id: string;
    fullName: string;
  };
  bill: {
    id: string;
    billingMonth: Date;
    totalAmount: Prisma.Decimal;
    currency: string;
    status: BillStatus;
    amperageSnapshot: Prisma.Decimal;
    previousReadingSnapshot: Prisma.Decimal;
    currentReadingSnapshot: Prisma.Decimal;
    consumptionKwh: Prisma.Decimal;
    ratePerKwh: Prisma.Decimal;
    energyCharge: Prisma.Decimal;
    fixedFee: Prisma.Decimal;
    subscription: {
      id: string;
      amperage: Prisma.Decimal;
      status: SubscriptionStatus;
      subscriber: {
        id: string;
        fullName: string;
        address: string;
        routeId: string;
        userId: string | null;
        building: { id: string; name: string };
        route: { id: string; name: string };
      };
    };
  };
}

export interface RecordPaymentResult {
  payment: PaymentWithContext;
  receiptNumber: string;
  billStatus: BillStatus;
  paidTotal: Prisma.Decimal;
  remainingBalance: Prisma.Decimal;
  replayed: boolean;
}

export interface CreatePaymentRecordInput {
  billId: string;
  amount: Prisma.Decimal;
  currency: string;
  paymentDate: Date;
  receiptNumber: string;
  idempotencyKey: string;
  recordedByUserId: string;
  notes: string | null;
}

export interface PaymentListCriteria {
  billId?: string;
  subscriberId?: string;
  routeIds?: string[];
  billingMonth?: Date;
  ownerUserId?: string;
}

export interface PaymentAuditInput {
  userId: string;
  action: "PAYMENT_RECORDED";
  entityType: "Payment";
  entityId: string;
  oldValue: Prisma.InputJsonObject;
  newValue: Prisma.InputJsonObject;
  description: string;
}

export interface PaymentRepository {
  findActiveActor(userId: string): Promise<ActiveActorRecord | null>;
  withBillLock<T>(
    billId: string,
    work: (txRepository: PaymentRepository) => Promise<T>,
  ): Promise<T>;
  findBillForPayment(billId: string): Promise<BillForPayment | null>;
  findBillRouteId(billId: string): Promise<string | null>;
  findSubscriberRouteId(subscriberId: string): Promise<string | null>;
  findActiveAssignedRouteIds(userId: string): Promise<string[]>;
  sumPaymentsForBill(billId: string): Promise<Prisma.Decimal>;
  findPaymentByIdempotencyKey(idempotencyKey: string): Promise<PaymentWithContext | null>;
  createPayment(data: CreatePaymentRecordInput): Promise<PaymentWithContext>;
  updateBillStatus(billId: string, expectedStatus: BillStatus, nextStatus: BillStatus): Promise<number>;
  createAuditLog(data: PaymentAuditInput): Promise<void>;
  findPayments(criteria: PaymentListCriteria): Promise<PaymentWithContext[]>;
  findPaymentById(id: string): Promise<PaymentWithContext | null>;
}

const PAYMENT_WITH_CONTEXT_INCLUDE = {
  recordedBy: {
    select: {
      id: true,
      fullName: true,
    },
  },
  bill: {
    select: {
      id: true,
      billingMonth: true,
      totalAmount: true,
      currency: true,
      status: true,
      amperageSnapshot: true,
      previousReadingSnapshot: true,
      currentReadingSnapshot: true,
      consumptionKwh: true,
      ratePerKwh: true,
      energyCharge: true,
      fixedFee: true,
      subscription: {
        select: {
          id: true,
          amperage: true,
          status: true,
          subscriber: {
            select: {
              id: true,
              fullName: true,
              address: true,
              routeId: true,
              userId: true,
              building: { select: { id: true, name: true } },
              route: { select: { id: true, name: true } },
            },
          },
        },
      },
    },
  },
} as const;

function makePrismaPaymentRepository(
  client: PrismaExecutor,
  transactionBound = false,
): PaymentRepository {
  function inTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    if (transactionBound) {
      return work(client as Prisma.TransactionClient);
    }
    return (client as PrismaClient).$transaction(work, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  }

  return {
    async findActiveActor(userId) {
      const user = await client.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          role: true,
          isActive: true,
          subscriberProfile: {
            select: { isActive: true },
          },
        },
      });
      if (!user) {
        return null;
      }
      return {
        id: user.id,
        role: user.role,
        isActive: user.isActive,
        subscriberIsActive: user.subscriberProfile?.isActive ?? null,
      };
    },

    withBillLock(billId, work) {
      return inTransaction(async (tx) => {
        const rows = await tx.$queryRaw<{ id: string }[]>`
          SELECT "id" FROM "Bill" WHERE "id" = ${billId}::uuid FOR UPDATE
        `;
        if (rows.length === 0) {
          throw new PaymentNotFoundError("Bill not found.");
        }
        return work(makePrismaPaymentRepository(tx, true));
      });
    },

    findBillForPayment(billId) {
      return client.bill.findUnique({
        where: { id: billId },
        select: {
          id: true,
          billingMonth: true,
          totalAmount: true,
          currency: true,
          status: true,
          subscription: {
            select: {
              id: true,
              subscriber: {
                select: {
                  id: true,
                  routeId: true,
                  userId: true,
                  route: {
                    select: {
                      id: true,
                      isActive: true,
                    },
                  },
                },
              },
            },
          },
        },
      });
    },

    async findBillRouteId(billId) {
      const bill = await client.bill.findUnique({
        where: { id: billId },
        select: {
          subscription: {
            select: {
              subscriber: {
                select: { routeId: true },
              },
            },
          },
        },
      });
      return bill?.subscription.subscriber.routeId ?? null;
    },

    async findSubscriberRouteId(subscriberId) {
      const subscriber = await client.subscriber.findUnique({
        where: { id: subscriberId },
        select: { routeId: true },
      });
      return subscriber?.routeId ?? null;
    },

    async findActiveAssignedRouteIds(userId) {
      const assignments = await client.userRouteAssignment.findMany({
        where: {
          userId,
          isActive: true,
          route: { isActive: true },
        },
        select: { routeId: true },
      });
      return assignments.map((assignment) => assignment.routeId);
    },

    async sumPaymentsForBill(billId) {
      const result = await client.payment.aggregate({
        where: { billId },
        _sum: { amount: true },
      });
      return result._sum.amount ?? new Prisma.Decimal(0);
    },

    findPaymentByIdempotencyKey(idempotencyKey) {
      return client.payment.findUnique({
        where: { idempotencyKey },
        include: PAYMENT_WITH_CONTEXT_INCLUDE,
      });
    },

    createPayment(data) {
      return client.payment.create({
        data,
        include: PAYMENT_WITH_CONTEXT_INCLUDE,
      });
    },

    async updateBillStatus(billId, expectedStatus, nextStatus) {
      const result = await client.bill.updateMany({
        where: { id: billId, status: expectedStatus },
        data: { status: nextStatus },
      });
      return result.count;
    },

    async createAuditLog(data) {
      await client.auditLog.create({ data });
    },

    findPayments(criteria) {
      const subscriberFilter: Prisma.SubscriberWhereInput = {};
      if (criteria.subscriberId !== undefined) {
        subscriberFilter.id = criteria.subscriberId;
      }
      if (criteria.routeIds !== undefined) {
        subscriberFilter.routeId = { in: criteria.routeIds };
      }
      if (criteria.ownerUserId !== undefined) {
        subscriberFilter.userId = criteria.ownerUserId;
      }

      const billFilter: Prisma.BillWhereInput = {
        ...(criteria.billingMonth !== undefined ? { billingMonth: criteria.billingMonth } : {}),
        ...(Object.keys(subscriberFilter).length > 0
          ? { subscription: { subscriber: subscriberFilter } }
          : {}),
      };

      const where: Prisma.PaymentWhereInput = {
        ...(criteria.billId !== undefined ? { billId: criteria.billId } : {}),
        ...(Object.keys(billFilter).length > 0 ? { bill: billFilter } : {}),
      };

      return client.payment.findMany({
        where,
        include: PAYMENT_WITH_CONTEXT_INCLUDE,
        orderBy: [{ paymentDate: "desc" }, { createdAt: "desc" }],
      });
    },

    findPaymentById(id) {
      return client.payment.findUnique({
        where: { id },
        include: PAYMENT_WITH_CONTEXT_INCLUDE,
      });
    },
  };
}

const prismaPaymentRepository = makePrismaPaymentRepository(prisma);

async function assertActiveActor(
  user: SessionUser,
  repository: PaymentRepository,
): Promise<void> {
  const actor = await repository.findActiveActor(user.id);
  if (
    !actor ||
    !actor.isActive ||
    actor.role !== user.role ||
    (actor.role === "SUBSCRIBER" && actor.subscriberIsActive !== true)
  ) {
    throw new AuthError("UNAUTHENTICATED");
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return true;
  }
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

async function resolveIdempotentReplay(
  txRepo: PaymentRepository,
  existing: PaymentWithContext,
  collectorId: string,
  bill: BillForPayment,
  parsed: ParsedRecordPayment,
): Promise<RecordPaymentResult> {
  const payloadMatches =
    existing.recordedByUserId === collectorId &&
    existing.billId === bill.id &&
    existing.amount.eq(parsed.amount) &&
    (parsed.currency === undefined || parsed.currency === existing.currency) &&
    existing.notes === parsed.notes;

  if (!payloadMatches) {
    throw new PaymentConflictError(
      "This idempotency key has already been used for a different payment request.",
      "IDEMPOTENCY_KEY_CONFLICT",
    );
  }

  const paidTotal = await txRepo.sumPaymentsForBill(bill.id);
  const remainingBalance = bill.totalAmount.minus(paidTotal);
  return {
    payment: existing,
    receiptNumber: existing.receiptNumber,
    billStatus: existing.bill.status,
    paidTotal,
    remainingBalance,
    replayed: true,
  };
}

/**
 * Records a full or partial payment for an unpaid/partially paid bill assigned to
 * the signed-in Payment Collector inside a row-locked atomic transaction.
 */
export async function recordPayment(
  user: User,
  input: unknown,
  deps: {
    repository?: PaymentRepository;
    now?: () => Date;
    generateReceiptNumber?: (billingMonth: Date) => string;
  } = {},
): Promise<RecordPaymentResult> {
  requireRole(user, "payments:record");
  const collector = requireUser(user);
  const parsed = recordPaymentSchema.parse(input);
  const repository = deps.repository ?? prismaPaymentRepository;
  const now = deps.now ?? (() => new Date());
  const nextReceiptNumber = deps.generateReceiptNumber ?? generateReceiptNumber;

  await assertActiveActor(collector, repository);

  for (let attempt = 1; attempt <= MAX_RECEIPT_GENERATION_ATTEMPTS; attempt++) {
    try {
      return await repository.withBillLock(parsed.billId, async (txRepo) => {
        const bill = await txRepo.findBillForPayment(parsed.billId);
        if (!bill) {
          throw new PaymentNotFoundError("Bill not found.");
        }

        const assignedRouteIds = await txRepo.findActiveAssignedRouteIds(collector.id);
        requireRouteAccess(bill.subscription.subscriber.routeId, assignedRouteIds);
        if (!bill.subscription.subscriber.route.isActive) {
          throw new AuthError("FORBIDDEN");
        }

        const existingByKey = await txRepo.findPaymentByIdempotencyKey(parsed.idempotencyKey);
        if (existingByKey) {
          return resolveIdempotentReplay(txRepo, existingByKey, collector.id, bill, parsed);
        }

        if (bill.status === BillStatus.PAID) {
          throw new PaymentConflictError(
            "This bill has already been paid in full.",
            "BILL_ALREADY_PAID",
          );
        }

        if (parsed.currency !== undefined && parsed.currency !== bill.currency) {
          throw new PaymentValidationError(
            `Payment currency (${parsed.currency}) does not match bill currency (${bill.currency}).`,
            "CURRENCY_MISMATCH",
          );
        }

        const existingPaid = await txRepo.sumPaymentsForBill(bill.id);
        const remainingBefore = bill.totalAmount.minus(existingPaid);

        if (remainingBefore.lte(0)) {
          throw new PaymentConflictError(
            "This bill has already been paid in full.",
            "BILL_ALREADY_PAID",
          );
        }

        if (parsed.amount.gt(remainingBefore)) {
          throw new PaymentConflictError(
            `Payment amount (${parsed.amount.toFixed(2)}) exceeds the remaining balance (${remainingBefore.toFixed(2)} ${bill.currency}).`,
            "OVERPAYMENT",
          );
        }

        const paidTotal = existingPaid.plus(parsed.amount);
        const remainingBalance = bill.totalAmount.minus(paidTotal);
        const nextStatus = remainingBalance.eq(0)
          ? BillStatus.PAID
          : BillStatus.PARTIALLY_PAID;
        const paymentDate = now();
        const receiptNumber = nextReceiptNumber(bill.billingMonth);

        const createdPayment = await txRepo.createPayment({
          billId: bill.id,
          amount: parsed.amount,
          currency: bill.currency,
          paymentDate,
          receiptNumber,
          idempotencyKey: parsed.idempotencyKey,
          recordedByUserId: collector.id,
          notes: parsed.notes,
        });

        const updatedCount = await txRepo.updateBillStatus(bill.id, bill.status, nextStatus);
        if (updatedCount !== 1) {
          throw new PaymentConflictError(
            "Bill status changed concurrently while recording payment.",
            "CONCURRENT_UPDATE",
          );
        }

        await txRepo.createAuditLog({
          userId: collector.id,
          action: "PAYMENT_RECORDED",
          entityType: "Payment",
          entityId: createdPayment.id,
          oldValue: {
            billStatus: bill.status,
            paidTotal: existingPaid.toFixed(2),
            remainingBalance: remainingBefore.toFixed(2),
          },
          newValue: {
            paymentId: createdPayment.id,
            billId: bill.id,
            receiptNumber: createdPayment.receiptNumber,
            idempotencyKey: parsed.idempotencyKey,
            amount: parsed.amount.toFixed(2),
            currency: bill.currency,
            paymentDate: paymentDate.toISOString(),
            billStatus: nextStatus,
            paidTotal: paidTotal.toFixed(2),
            remainingBalance: remainingBalance.toFixed(2),
            notes: parsed.notes,
          },
          description: `Recorded ${parsed.amount.toFixed(2)} ${bill.currency} payment (${createdPayment.receiptNumber}).`,
        });

        const paymentWithUpdatedBill: PaymentWithContext = {
          ...createdPayment,
          bill: {
            ...createdPayment.bill,
            status: nextStatus,
          },
        };

        return {
          payment: paymentWithUpdatedBill,
          receiptNumber: createdPayment.receiptNumber,
          billStatus: nextStatus,
          paidTotal,
          remainingBalance,
          replayed: false,
        };
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        const raced = await repository.findPaymentByIdempotencyKey(parsed.idempotencyKey);
        if (raced) {
          return await repository.withBillLock(parsed.billId, async (txRepo) => {
            const bill = await txRepo.findBillForPayment(parsed.billId);
            if (!bill) {
              throw new PaymentNotFoundError("Bill not found.");
            }
            const assignedRouteIds = await txRepo.findActiveAssignedRouteIds(collector.id);
            requireRouteAccess(bill.subscription.subscriber.routeId, assignedRouteIds);
            if (!bill.subscription.subscriber.route.isActive) {
              throw new AuthError("FORBIDDEN");
            }
            return resolveIdempotentReplay(txRepo, raced, collector.id, bill, parsed);
          });
        }
        if (attempt < MAX_RECEIPT_GENERATION_ATTEMPTS) {
          continue;
        }
        throw new PaymentConflictError(
          "Could not generate a unique receipt number. Please try again.",
          "RECEIPT_NUMBER_COLLISION",
        );
      }
      throw error;
    }
  }

  throw new PaymentConflictError(
    "Could not generate a unique receipt number. Please try again.",
    "RECEIPT_NUMBER_COLLISION",
  );
}

/**
 * Lists recorded payments and receipt summaries strictly scoped to the caller's role
 * (`ALL` for Operator, active `ASSIGNED_ROUTES` for Payment Collector, `OWN` for Subscriber).
 */
export async function listPayments(
  user: User,
  filters: unknown = {},
  deps: { repository?: PaymentRepository } = {},
): Promise<PaymentWithContext[]> {
  const scope = requireRole(user, "payments:view");
  const signedIn = requireUser(user);
  const parsed = listPaymentsQuerySchema.parse(filters);
  const repository = deps.repository ?? prismaPaymentRepository;

  await assertActiveActor(signedIn, repository);

  if (scope === "ALL") {
    return repository.findPayments({
      billId: parsed.billId,
      subscriberId: parsed.subscriberId,
      routeIds: parsed.routeId ? [parsed.routeId] : undefined,
      billingMonth: parsed.billingMonth,
    });
  }

  if (scope === "ASSIGNED_ROUTES") {
    const assignedRouteIds = await repository.findActiveAssignedRouteIds(signedIn.id);

    if (parsed.routeId) {
      requireRouteAccess(parsed.routeId, assignedRouteIds);
    }

    if (parsed.billId) {
      const billRouteId = await repository.findBillRouteId(parsed.billId);
      if (billRouteId !== null) {
        requireRouteAccess(billRouteId, assignedRouteIds);
      }
    }

    if (parsed.subscriberId) {
      const subscriberRouteId = await repository.findSubscriberRouteId(parsed.subscriberId);
      if (subscriberRouteId !== null) {
        requireRouteAccess(subscriberRouteId, assignedRouteIds);
      }
    }

    if (assignedRouteIds.length === 0) {
      return [];
    }

    return repository.findPayments({
      billId: parsed.billId,
      subscriberId: parsed.subscriberId,
      routeIds: parsed.routeId ? [parsed.routeId] : assignedRouteIds,
      billingMonth: parsed.billingMonth,
    });
  }

  return repository.findPayments({
    billId: parsed.billId,
    subscriberId: parsed.subscriberId,
    routeIds: parsed.routeId ? [parsed.routeId] : undefined,
    billingMonth: parsed.billingMonth,
    ownerUserId: signedIn.id,
  });
}

/**
 * Retrieves a single recorded payment and receipt if authorized by role, active route
 * assignment, or subscriber ownership (returning 404 NOT_FOUND for foreign subscribers).
 */
export async function getPaymentById(
  user: User,
  id: string,
  deps: { repository?: PaymentRepository } = {},
): Promise<PaymentWithContext> {
  const scope = requireRole(user, "payments:view");
  const signedIn = requireUser(user);
  const parsed = paymentIdParamSchema.parse({ id });
  const repository = deps.repository ?? prismaPaymentRepository;

  await assertActiveActor(signedIn, repository);

  const payment = await repository.findPaymentById(parsed.id);
  if (!payment) {
    throw new PaymentNotFoundError("Payment not found.");
  }

  const assignedRouteIds =
    scope === "ASSIGNED_ROUTES" ? await repository.findActiveAssignedRouteIds(signedIn.id) : [];

  requireRecordAccess(
    scope,
    signedIn,
    {
      routeId: payment.bill.subscription.subscriber.routeId,
      ownerUserId: payment.bill.subscription.subscriber.userId,
    },
    assignedRouteIds,
  );

  return payment;
}
