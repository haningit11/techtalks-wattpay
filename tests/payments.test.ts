import { beforeEach, describe, expect, it, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { BillStatus, SubscriptionStatus, type UserRole } from "@/generated/prisma/enums";
import {
  listPaymentsQuerySchema,
  paymentAmountSchema,
  paymentIdempotencyKeySchema,
  paymentIdParamSchema,
  recordPaymentSchema,
} from "@/lib/validators/payment.schema";
import { AuthError, type SessionUser } from "@/server/auth/guards";
import {
  generateReceiptNumber,
  getPaymentById,
  listPayments,
  MAX_RECEIPT_GENERATION_ATTEMPTS,
  PaymentConflictError,
  PaymentNotFoundError,
  PaymentValidationError,
  recordPayment,
  type ActiveActorRecord,
  type BillForPayment,
  type CreatePaymentRecordInput,
  type PaymentAuditInput,
  type PaymentListCriteria,
  type PaymentRepository,
  type PaymentWithContext,
} from "@/server/services/payment.service";

const { mockAuth, mockPrisma } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockPrisma: {
    $transaction: vi.fn(),
    $queryRaw: vi.fn(),
    user: {
      findUnique: vi.fn(),
    },
    bill: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
    subscriber: {
      findUnique: vi.fn(),
    },
    userRouteAssignment: {
      findMany: vi.fn(),
    },
    payment: {
      aggregate: vi.fn(),
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
    },
    auditLog: {
      create: vi.fn(),
    },
  },
}));

vi.mock("@/auth", () => ({ auth: mockAuth }));
vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));

import * as collectionRouteModule from "@/app/api/payments/route";
import * as itemRouteModule from "@/app/api/payments/[id]/route";

const { GET: getPaymentsHandler, POST: postPaymentHandler } = collectionRouteModule;
const { GET: getPaymentByIdHandler } = itemRouteModule;

const IDS = {
  operator: "00000000-0000-4000-8000-000000000001",
  reader: "00000000-0000-4000-8000-000000000002",
  collectorA: "00000000-0000-4000-8000-000000000003",
  collectorB: "00000000-0000-4000-8000-000000000004",
  subscriber1User: "00000000-0000-4000-8000-000000000005",
  subscriber2User: "00000000-0000-4000-8000-000000000006",
  building: "10000000-0000-4000-8000-000000000001",
  routeA: "20000000-0000-4000-8000-000000000001",
  routeB: "20000000-0000-4000-8000-000000000002",
  subscriber1: "30000000-0000-4000-8000-000000000001",
  subscriber2: "30000000-0000-4000-8000-000000000002",
  subscription1: "40000000-0000-4000-8000-000000000001",
  subscription2: "40000000-0000-4000-8000-000000000002",
  bill1: "50000000-0000-4000-8000-000000000001",
  bill2: "50000000-0000-4000-8000-000000000002",
  bill3: "50000000-0000-4000-8000-000000000003",
  missingId: "50000000-0000-4000-8000-000000000999",
};

const USERS: Record<
  "operator" | "reader" | "collectorA" | "collectorB" | "subscriber1" | "subscriber2",
  SessionUser
> = {
  operator: { id: IDS.operator, role: "OPERATOR", fullName: "Demo Operator" },
  reader: { id: IDS.reader, role: "METER_READER", fullName: "Demo Reader" },
  collectorA: { id: IDS.collectorA, role: "PAYMENT_COLLECTOR", fullName: "Collector Route A" },
  collectorB: { id: IDS.collectorB, role: "PAYMENT_COLLECTOR", fullName: "Collector Route B" },
  subscriber1: { id: IDS.subscriber1User, role: "SUBSCRIBER", fullName: "Subscriber S1" },
  subscriber2: { id: IDS.subscriber2User, role: "SUBSCRIBER", fullName: "Subscriber S2" },
};

interface StoredBill {
  id: string;
  subscriptionId: string;
  billingMonth: Date;
  amperageSnapshot: Prisma.Decimal;
  previousReadingSnapshot: Prisma.Decimal;
  currentReadingSnapshot: Prisma.Decimal;
  consumptionKwh: Prisma.Decimal;
  ratePerKwh: Prisma.Decimal;
  energyCharge: Prisma.Decimal;
  fixedFee: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
  currency: string;
  status: BillStatus;
  subscriberId: string;
  subscriberName: string;
  subscriberAddress: string;
  subscriberUserId: string | null;
  routeId: string;
  routeName: string;
  routeIsActive: boolean;
  buildingId: string;
  buildingName: string;
}

interface StoredPayment {
  id: string;
  billId: string;
  amount: Prisma.Decimal;
  currency: string;
  paymentDate: Date;
  receiptNumber: string;
  idempotencyKey: string | null;
  recordedByUserId: string;
  notes: string | null;
  createdAt: Date;
}

interface StoredState {
  actors: Map<string, ActiveActorRecord>;
  userNames: Map<string, string>;
  routeAssignments: Map<string, string[]>;
  bills: Map<string, StoredBill>;
  payments: StoredPayment[];
  auditLogs: PaymentAuditInput[];
  nextPaymentSeq: number;
}

function makeBill(overrides: Partial<StoredBill> = {}): StoredBill {
  return {
    id: IDS.bill1,
    subscriptionId: IDS.subscription1,
    billingMonth: new Date("2026-11-01T00:00:00.000Z"),
    amperageSnapshot: new Prisma.Decimal("5"),
    previousReadingSnapshot: new Prisma.Decimal("2000.000"),
    currentReadingSnapshot: new Prisma.Decimal("2080.000"),
    consumptionKwh: new Prisma.Decimal("80.000"),
    ratePerKwh: new Prisma.Decimal("0.4500"),
    energyCharge: new Prisma.Decimal("36.00"),
    fixedFee: new Prisma.Decimal("10.00"),
    totalAmount: new Prisma.Decimal("46.00"),
    currency: "USD",
    status: BillStatus.UNPAID,
    subscriberId: IDS.subscriber1,
    subscriberName: "Ahmad Hassan",
    subscriberAddress: "Floor 2",
    subscriberUserId: IDS.subscriber1User,
    routeId: IDS.routeA,
    routeName: "Route A",
    routeIsActive: true,
    buildingId: IDS.building,
    buildingName: "Building Al-Nour",
    ...overrides,
  };
}

function createInitialState(): StoredState {
  const actors = new Map<string, ActiveActorRecord>([
    [IDS.operator, { id: IDS.operator, role: "OPERATOR", isActive: true, subscriberIsActive: null }],
    [IDS.reader, { id: IDS.reader, role: "METER_READER", isActive: true, subscriberIsActive: null }],
    [IDS.collectorA, { id: IDS.collectorA, role: "PAYMENT_COLLECTOR", isActive: true, subscriberIsActive: null }],
    [IDS.collectorB, { id: IDS.collectorB, role: "PAYMENT_COLLECTOR", isActive: true, subscriberIsActive: null }],
    [IDS.subscriber1User, { id: IDS.subscriber1User, role: "SUBSCRIBER", isActive: true, subscriberIsActive: true }],
    [IDS.subscriber2User, { id: IDS.subscriber2User, role: "SUBSCRIBER", isActive: true, subscriberIsActive: true }],
  ]);

  const userNames = new Map<string, string>([
    [IDS.operator, "Demo Operator"],
    [IDS.reader, "Demo Reader"],
    [IDS.collectorA, "Collector Route A"],
    [IDS.collectorB, "Collector Route B"],
    [IDS.subscriber1User, "Subscriber S1"],
    [IDS.subscriber2User, "Subscriber S2"],
  ]);

  const routeAssignments = new Map<string, string[]>([
    [IDS.collectorA, [IDS.routeA]],
    [IDS.collectorB, [IDS.routeB]],
  ]);

  const bills = new Map<string, StoredBill>([
    [IDS.bill1, makeBill()],
    [
      IDS.bill2,
      makeBill({
        id: IDS.bill2,
        subscriptionId: IDS.subscription2,
        totalAmount: new Prisma.Decimal("64.00"),
        energyCharge: new Prisma.Decimal("54.00"),
        consumptionKwh: new Prisma.Decimal("120.000"),
        currentReadingSnapshot: new Prisma.Decimal("2120.000"),
        subscriberId: IDS.subscriber2,
        subscriberName: "Sara Khalil",
        subscriberAddress: "Floor 4",
        subscriberUserId: IDS.subscriber2User,
        routeId: IDS.routeB,
        routeName: "Route B",
      }),
    ],
  ]);

  return {
    actors,
    userNames,
    routeAssignments,
    bills,
    payments: [],
    auditLogs: [],
    nextPaymentSeq: 1,
  };
}

function toPaymentWithContext(state: StoredState, payment: StoredPayment): PaymentWithContext {
  const bill = state.bills.get(payment.billId);
  if (!bill) {
    throw new Error(`Missing bill ${payment.billId} in test store`);
  }

  return {
    ...payment,
    recordedBy: {
      id: payment.recordedByUserId,
      fullName: state.userNames.get(payment.recordedByUserId) ?? "Unknown User",
    },
    bill: {
      id: bill.id,
      billingMonth: bill.billingMonth,
      totalAmount: bill.totalAmount,
      currency: bill.currency,
      status: bill.status,
      amperageSnapshot: bill.amperageSnapshot,
      previousReadingSnapshot: bill.previousReadingSnapshot,
      currentReadingSnapshot: bill.currentReadingSnapshot,
      consumptionKwh: bill.consumptionKwh,
      ratePerKwh: bill.ratePerKwh,
      energyCharge: bill.energyCharge,
      fixedFee: bill.fixedFee,
      subscription: {
        id: bill.subscriptionId,
        amperage: bill.amperageSnapshot,
        status: SubscriptionStatus.ACTIVE,
        subscriber: {
          id: bill.subscriberId,
          fullName: bill.subscriberName,
          address: bill.subscriberAddress,
          routeId: bill.routeId,
          userId: bill.subscriberUserId,
          building: { id: bill.buildingId, name: bill.buildingName },
          route: { id: bill.routeId, name: bill.routeName },
        },
      },
    },
  };
}

function toBillForPayment(bill: StoredBill): BillForPayment {
  return {
    id: bill.id,
    billingMonth: bill.billingMonth,
    totalAmount: bill.totalAmount,
    currency: bill.currency,
    status: bill.status,
    subscription: {
      id: bill.subscriptionId,
      subscriber: {
        id: bill.subscriberId,
        routeId: bill.routeId,
        userId: bill.subscriberUserId,
        route: {
          id: bill.routeId,
          isActive: bill.routeIsActive,
        },
      },
    },
  };
}

function filterStoredPayments(state: StoredState, criteria: PaymentListCriteria): PaymentWithContext[] {
  return state.payments
    .filter((payment) => {
      const bill = state.bills.get(payment.billId);
      if (!bill) {
        return false;
      }
      if (criteria.billId !== undefined && payment.billId !== criteria.billId) {
        return false;
      }
      if (criteria.subscriberId !== undefined && bill.subscriberId !== criteria.subscriberId) {
        return false;
      }
      if (
        criteria.billingMonth !== undefined &&
        bill.billingMonth.getTime() !== criteria.billingMonth.getTime()
      ) {
        return false;
      }
      if (criteria.routeIds !== undefined && !criteria.routeIds.includes(bill.routeId)) {
        return false;
      }
      if (criteria.ownerUserId !== undefined && bill.subscriberUserId !== criteria.ownerUserId) {
        return false;
      }
      return true;
    })
    .map((payment) => toPaymentWithContext(state, payment))
    .sort((a, b) => b.paymentDate.getTime() - a.paymentDate.getTime());
}

function snapshotState(state: StoredState) {
  return {
    bills: new Map(
      Array.from(state.bills.entries()).map(([id, bill]) => [id, { ...bill }]),
    ),
    payments: state.payments.map((payment) => ({ ...payment })),
    auditLogs: state.auditLogs.map((log) => ({ ...log })),
    nextPaymentSeq: state.nextPaymentSeq,
  };
}

function restoreState(state: StoredState, snap: ReturnType<typeof snapshotState>) {
  state.bills.clear();
  for (const [id, bill] of snap.bills.entries()) {
    state.bills.set(id, bill);
  }
  state.payments.splice(0, state.payments.length, ...snap.payments);
  state.auditLogs.splice(0, state.auditLogs.length, ...snap.auditLogs);
  state.nextPaymentSeq = snap.nextPaymentSeq;
}

interface RepositoryHooks {
  onUpdateBillStatus?: () => void;
  onCreateAuditLog?: () => void;
  yieldInsideLock?: () => Promise<void>;
}

function createStatefulRepository(
  state: StoredState,
  hooks: RepositoryHooks = {},
): PaymentRepository {
  const billLocks = new Map<string, Promise<void>>();

  async function acquireBillLock(billId: string): Promise<() => void> {
    const previous = billLocks.get(billId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => current);
    billLocks.set(billId, tail);
    await previous;
    return () => {
      release();
      if (billLocks.get(billId) === tail) {
        billLocks.delete(billId);
      }
    };
  }

  const repository: PaymentRepository = {
    async findActiveActor(userId) {
      return state.actors.get(userId) ?? null;
    },

    async withBillLock(billId, work) {
      const release = await acquireBillLock(billId);
      const snap = snapshotState(state);
      try {
        if (!state.bills.has(billId)) {
          throw new PaymentNotFoundError("Bill not found.");
        }
        return await work(repository);
      } catch (error) {
        restoreState(state, snap);
        throw error;
      } finally {
        release();
      }
    },

    async findBillForPayment(billId) {
      if (hooks.yieldInsideLock) {
        await hooks.yieldInsideLock();
      }
      const bill = state.bills.get(billId);
      return bill ? toBillForPayment(bill) : null;
    },

    async findBillRouteId(billId) {
      return state.bills.get(billId)?.routeId ?? null;
    },

    async findSubscriberRouteId(subscriberId) {
      for (const bill of state.bills.values()) {
        if (bill.subscriberId === subscriberId) {
          return bill.routeId;
        }
      }
      return null;
    },

    async findActiveAssignedRouteIds(userId) {
      return state.routeAssignments.get(userId) ?? [];
    },

    async sumPaymentsForBill(billId) {
      return state.payments
        .filter((payment) => payment.billId === billId)
        .reduce((acc, payment) => acc.plus(payment.amount), new Prisma.Decimal(0));
    },

    async findPaymentByIdempotencyKey(idempotencyKey) {
      const payment = state.payments.find((entry) => entry.idempotencyKey === idempotencyKey);
      return payment ? toPaymentWithContext(state, payment) : null;
    },

    async createPayment(data: CreatePaymentRecordInput) {
      if (state.payments.some((payment) => payment.receiptNumber === data.receiptNumber)) {
        throw Object.assign(new Error("Unique constraint failed on receiptNumber"), { code: "P2002" });
      }
      if (state.payments.some((payment) => payment.idempotencyKey === data.idempotencyKey)) {
        throw Object.assign(new Error("Unique constraint failed on idempotencyKey"), { code: "P2002" });
      }
      const id = `60000000-0000-4000-8000-${String(state.nextPaymentSeq++).padStart(12, "0")}`;
      const record: StoredPayment = {
        id,
        billId: data.billId,
        amount: data.amount,
        currency: data.currency,
        paymentDate: data.paymentDate,
        receiptNumber: data.receiptNumber,
        idempotencyKey: data.idempotencyKey,
        recordedByUserId: data.recordedByUserId,
        notes: data.notes,
        createdAt: data.paymentDate,
      };
      state.payments.push(record);
      return toPaymentWithContext(state, record);
    },

    async updateBillStatus(billId, expectedStatus, nextStatus) {
      hooks.onUpdateBillStatus?.();
      const bill = state.bills.get(billId);
      if (!bill || bill.status !== expectedStatus) {
        return 0;
      }
      bill.status = nextStatus;
      return 1;
    },

    async createAuditLog(data) {
      hooks.onCreateAuditLog?.();
      state.auditLogs.push(data);
    },

    async findPayments(criteria) {
      return filterStoredPayments(state, criteria);
    },

    async findPaymentById(id) {
      const payment = state.payments.find((entry) => entry.id === id);
      return payment ? toPaymentWithContext(state, payment) : null;
    },
  };

  return repository;
}

let sharedStore: StoredState;

function seedMockPrisma(state: StoredState) {
  mockPrisma.$transaction.mockImplementation(
    async (work: (tx: typeof mockPrisma) => Promise<unknown>) => {
      const snap = snapshotState(state);
      try {
        return await work(mockPrisma);
      } catch (error) {
        restoreState(state, snap);
        throw error;
      }
    },
  );

  mockPrisma.$queryRaw.mockImplementation(
    async (_strings: TemplateStringsArray, ...values: unknown[]) => {
      const billId = String(values[0] ?? "");
      return state.bills.has(billId) ? [{ id: billId }] : [];
    },
  );

  mockPrisma.user.findUnique.mockImplementation(async ({ where }: { where: { id: string } }) => {
    const actor = state.actors.get(where.id);
    if (!actor) {
      return null;
    }
    return {
      id: actor.id,
      role: actor.role as UserRole,
      isActive: actor.isActive,
      subscriberProfile:
        actor.subscriberIsActive === null ? null : { isActive: actor.subscriberIsActive },
    };
  });

  mockPrisma.bill.findUnique.mockImplementation(
    async ({ where, select }: { where: { id: string }; select?: Record<string, unknown> }) => {
      const bill = state.bills.get(where.id);
      if (!bill) {
        return null;
      }
      if (select && "billingMonth" in select) {
        return toBillForPayment(bill);
      }
      return {
        subscription: {
          subscriber: {
            routeId: bill.routeId,
          },
        },
      };
    },
  );

  mockPrisma.subscriber.findUnique.mockImplementation(
    async ({ where }: { where: { id: string } }) => {
      for (const bill of state.bills.values()) {
        if (bill.subscriberId === where.id) {
          return { routeId: bill.routeId };
        }
      }
      return null;
    },
  );

  mockPrisma.userRouteAssignment.findMany.mockImplementation(
    async ({ where }: { where: { userId: string } }) => {
      const routeIds = state.routeAssignments.get(where.userId) ?? [];
      return routeIds.map((routeId) => ({ routeId }));
    },
  );

  mockPrisma.payment.aggregate.mockImplementation(
    async ({ where }: { where: { billId: string } }) => {
      const sum = state.payments
        .filter((payment) => payment.billId === where.billId)
        .reduce((acc, payment) => acc.plus(payment.amount), new Prisma.Decimal(0));
      return { _sum: { amount: state.payments.some((p) => p.billId === where.billId) ? sum : null } };
    },
  );

  mockPrisma.payment.create.mockImplementation(
    async ({ data }: { data: CreatePaymentRecordInput }) => {
      if (state.payments.some((payment) => payment.receiptNumber === data.receiptNumber)) {
        throw Object.assign(new Error("Unique constraint failed on receiptNumber"), { code: "P2002" });
      }
      if (state.payments.some((payment) => payment.idempotencyKey === data.idempotencyKey)) {
        throw Object.assign(new Error("Unique constraint failed on idempotencyKey"), { code: "P2002" });
      }
      const id = `60000000-0000-4000-8000-${String(state.nextPaymentSeq++).padStart(12, "0")}`;
      const record: StoredPayment = {
        id,
        billId: data.billId,
        amount: data.amount,
        currency: data.currency,
        paymentDate: data.paymentDate,
        receiptNumber: data.receiptNumber,
        idempotencyKey: data.idempotencyKey,
        recordedByUserId: data.recordedByUserId,
        notes: data.notes,
        createdAt: data.paymentDate,
      };
      state.payments.push(record);
      return toPaymentWithContext(state, record);
    },
  );

  mockPrisma.bill.updateMany.mockImplementation(
    async ({
      where,
      data,
    }: {
      where: { id: string; status: BillStatus };
      data: { status: BillStatus };
    }) => {
      const bill = state.bills.get(where.id);
      if (!bill || bill.status !== where.status) {
        return { count: 0 };
      }
      bill.status = data.status;
      return { count: 1 };
    },
  );

  mockPrisma.auditLog.create.mockImplementation(async ({ data }: { data: PaymentAuditInput }) => {
    state.auditLogs.push(data);
    return data;
  });

  mockPrisma.payment.findMany.mockImplementation(
    async ({ where }: { where?: Prisma.PaymentWhereInput }) => {
      const billWhere = where?.bill as Prisma.BillWhereInput | undefined;
      const subscriberWhere = (
        billWhere?.subscription as { subscriber?: Prisma.SubscriberWhereInput } | undefined
      )?.subscriber;
      const routeIn = (subscriberWhere?.routeId as { in?: string[] } | undefined)?.in;

      return filterStoredPayments(state, {
        billId: typeof where?.billId === "string" ? where.billId : undefined,
        billingMonth:
          billWhere?.billingMonth instanceof Date ? billWhere.billingMonth : undefined,
        subscriberId:
          typeof subscriberWhere?.id === "string" ? subscriberWhere.id : undefined,
        routeIds: routeIn,
        ownerUserId:
          typeof subscriberWhere?.userId === "string" ? subscriberWhere.userId : undefined,
      });
    },
  );

  mockPrisma.payment.findUnique.mockImplementation(
    async ({ where }: { where: { id?: string; idempotencyKey?: string } }) => {
      const payment = where.id
        ? state.payments.find((entry) => entry.id === where.id)
        : where.idempotencyKey
          ? state.payments.find((entry) => entry.idempotencyKey === where.idempotencyKey)
          : undefined;
      return payment ? toPaymentWithContext(state, payment) : null;
    },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  sharedStore = createInitialState();
  seedMockPrisma(sharedStore);
});

describe("Payment request validation (SCRUM-104)", () => {
  it("rejects missing, zero, negative, non-numeric, and out-of-precision payment amounts", () => {
    const missingInputs: unknown[] = [undefined, null, "", "   "];
    for (const amount of missingInputs) {
      const res = paymentAmountSchema.safeParse(amount);
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues[0]?.message).toBe("Payment amount is required.");
      }
    }

    const zeroOrNegative: Array<string | number> = [0, "0", "0.00", "-0", "-0.00", -1, "-25.50", "-.5"];
    for (const amount of zeroOrNegative) {
      const res = paymentAmountSchema.safeParse(amount);
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues[0]?.message).toBe("Payment amount must be greater than zero.");
      }
    }

    expect(paymentAmountSchema.safeParse(Number.NaN).success).toBe(false);
    expect(paymentAmountSchema.safeParse(Number.POSITIVE_INFINITY).success).toBe(false);
    expect(paymentAmountSchema.safeParse(true).success).toBe(false);
    expect(paymentAmountSchema.safeParse("abc").success).toBe(false);
    expect(paymentAmountSchema.safeParse("12.345").success).toBe(false);
    expect(paymentAmountSchema.safeParse("10000000000").success).toBe(false);
    expect(paymentAmountSchema.safeParse("1e5").success).toBe(false);
  });

  it("rejects invalid UUIDs, missing/invalid idempotency keys, notes over 500 chars, invalid currency codes, and server-owned/unknown fields", () => {
    for (const badKey of [undefined, null, "", "   "]) {
      const res = paymentIdempotencyKeySchema.safeParse(badKey);
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.error.issues[0]?.message).toBe("Idempotency key is required.");
      }
    }
    expect(paymentIdempotencyKeySchema.safeParse(123).success).toBe(false);
    expect(paymentIdempotencyKeySchema.safeParse("k".repeat(101)).success).toBe(false);
    expect(paymentIdempotencyKeySchema.parse("  idem-key-1  ")).toBe("idem-key-1");

    expect(
      recordPaymentSchema.safeParse({ billId: IDS.bill1, amount: "20.00" }).success,
    ).toBe(false);
    expect(
      recordPaymentSchema.safeParse({
        billId: "not-a-uuid",
        amount: "20.00",
        idempotencyKey: "k-bad-uuid",
      }).success,
    ).toBe(false);
    expect(
      recordPaymentSchema.safeParse({
        billId: IDS.bill1,
        amount: "20.00",
        idempotencyKey: "k-bad-curr",
        currency: "US",
      }).success,
    ).toBe(false);
    expect(
      recordPaymentSchema.safeParse({
        billId: IDS.bill1,
        amount: "20.00",
        idempotencyKey: "k-bad-notes",
        notes: 123,
      }).success,
    ).toBe(false);
    expect(
      recordPaymentSchema.safeParse({
        billId: IDS.bill1,
        amount: "20.00",
        idempotencyKey: "k-long-notes",
        notes: "a".repeat(501),
      }).success,
    ).toBe(false);

    const extraFields = [
      { recordedByUserId: IDS.collectorA },
      { receiptNumber: "RCP-202611-FAKE0001" },
      { paymentDate: "2026-11-30T10:00:00.000Z" },
      { status: BillStatus.PAID },
      { id: "60000000-0000-4000-8000-000000000001" },
      { paymentMethod: "CASH" },
    ];
    for (const extra of extraFields) {
      expect(
        recordPaymentSchema.safeParse({
          billId: IDS.bill1,
          amount: "20.00",
          idempotencyKey: "k-extra-field",
          ...extra,
        }).success,
      ).toBe(false);
    }
  });

  it("parses valid payment bodies, normalizes notes/currency/key, and validates query/id params", () => {
    const parsed = recordPaymentSchema.parse({
      billId: IDS.bill1,
      amount: "20.00",
      idempotencyKey: "  idem-req-001  ",
      currency: " usd ",
      notes: "  Collected at door  ",
    });
    expect(parsed.amount.toFixed(2)).toBe("20.00");
    expect(parsed.idempotencyKey).toBe("idem-req-001");
    expect(parsed.currency).toBe("USD");
    expect(parsed.notes).toBe("Collected at door");

    const minimal = recordPaymentSchema.parse({
      billId: IDS.bill1,
      amount: 26,
      idempotencyKey: "idem-req-002",
      notes: "   ",
    });
    expect(minimal.amount.toFixed(2)).toBe("26.00");
    expect(minimal.idempotencyKey).toBe("idem-req-002");
    expect(minimal.currency).toBeUndefined();
    expect(minimal.notes).toBeNull();

    const query = listPaymentsQuerySchema.parse({
      billId: IDS.bill1,
      routeId: IDS.routeA,
      billingMonth: "2026-11-28",
    });
    expect(query.billingMonth?.toISOString()).toBe("2026-11-01T00:00:00.000Z");

    expect(paymentIdParamSchema.safeParse({ id: IDS.bill1 }).success).toBe(true);
    expect(paymentIdParamSchema.safeParse({ id: "bad-id" }).success).toBe(false);
  });
});

describe("Payment and receipt service (SCRUM-105 / T-04, T-20, T-23)", () => {
  it("T-04: records partial then remaining payment, updates status atomically, emits distinct receipts & audit logs, and blocks overpayment after PAID", async () => {
    const repository = createStatefulRepository(sharedStore);

    const first = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill1, amount: "20.00", idempotencyKey: "t04-p1", notes: "First partial payment" },
      { repository, now: () => new Date("2026-12-02T10:00:00.000Z") },
    );

    expect(first.replayed).toBe(false);
    expect(first.billStatus).toBe(BillStatus.PARTIALLY_PAID);
    expect(first.payment.bill.status).toBe(BillStatus.PARTIALLY_PAID);
    expect(first.paidTotal.toFixed(2)).toBe("20.00");
    expect(first.remainingBalance.toFixed(2)).toBe("26.00");
    expect(first.receiptNumber).toMatch(/^RCP-202611-[0-9A-F]{8}$/);
    expect(sharedStore.bills.get(IDS.bill1)?.status).toBe(BillStatus.PARTIALLY_PAID);
    expect(sharedStore.auditLogs).toHaveLength(1);
    expect(sharedStore.auditLogs[0]?.action).toBe("PAYMENT_RECORDED");

    const second = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill1, amount: 26, idempotencyKey: "t04-p2", currency: "usd" },
      { repository, now: () => new Date("2026-12-02T10:05:00.000Z") },
    );

    expect(second.replayed).toBe(false);
    expect(second.billStatus).toBe(BillStatus.PAID);
    expect(second.payment.bill.status).toBe(BillStatus.PAID);
    expect(second.paidTotal.toFixed(2)).toBe("46.00");
    expect(second.remainingBalance.toFixed(2)).toBe("0.00");
    expect(second.receiptNumber).not.toBe(first.receiptNumber);
    expect(sharedStore.bills.get(IDS.bill1)?.status).toBe(BillStatus.PAID);
    expect(sharedStore.payments).toHaveLength(2);
    expect(sharedStore.auditLogs).toHaveLength(2);

    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill1, amount: "1.00", idempotencyKey: "t04-over-paid" },
        { repository },
      ),
    ).rejects.toMatchObject({
      name: "PaymentConflictError",
      reason: "BILL_ALREADY_PAID",
    });
  });

  it("handles full single payment and three-part decimal payments without floating-point drift", async () => {
    sharedStore.bills.set(
      IDS.bill3,
      makeBill({ id: IDS.bill3, totalAmount: new Prisma.Decimal("0.60"), routeId: IDS.routeA }),
    );
    const repository = createStatefulRepository(sharedStore);

    const p1 = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill3, amount: "0.10", idempotencyKey: "dec-1" },
      { repository },
    );
    expect(p1.remainingBalance.toFixed(2)).toBe("0.50");
    expect(p1.billStatus).toBe(BillStatus.PARTIALLY_PAID);

    const p2 = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill3, amount: "0.20", idempotencyKey: "dec-2" },
      { repository },
    );
    expect(p2.paidTotal.toFixed(2)).toBe("0.30");
    expect(p2.remainingBalance.toFixed(2)).toBe("0.30");

    const p3 = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill3, amount: "0.30", idempotencyKey: "dec-3" },
      { repository },
    );
    expect(p3.billStatus).toBe(BillStatus.PAID);
    expect(p3.remainingBalance.toFixed(2)).toBe("0.00");
  });

  it("rejects OVERPAYMENT, CURRENCY_MISMATCH, and non-existent bills without creating records", async () => {
    const repository = createStatefulRepository(sharedStore);

    await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill1, amount: "20.00", idempotencyKey: "rej-init" },
      { repository },
    );

    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill1, amount: "26.01", idempotencyKey: "rej-over" },
        { repository },
      ),
    ).rejects.toSatisfy(
      (err) => err instanceof PaymentConflictError && err.reason === "OVERPAYMENT",
    );

    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill1, amount: "10.00", idempotencyKey: "rej-curr", currency: "EUR" },
        { repository },
      ),
    ).rejects.toSatisfy(
      (err) => err instanceof PaymentValidationError && err.reason === "CURRENCY_MISMATCH",
    );

    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.missingId, amount: "10.00", idempotencyKey: "rej-missing" },
        { repository },
      ),
    ).rejects.toBeInstanceOf(PaymentNotFoundError);

    expect(sharedStore.payments).toHaveLength(1);
    expect(sharedStore.auditLogs).toHaveLength(1);
  });

  it("retries receipt number generation outside the transaction on P2002 collision and throws after max attempts", async () => {
    const repository = createStatefulRepository(sharedStore);

    await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill1, amount: "10.00", idempotencyKey: "rcp-seed" },
      {
        repository,
        generateReceiptNumber: () => "RCP-202611-COLLIDE1",
      },
    );

    const sequence = ["RCP-202611-COLLIDE1", "RCP-202611-COLLIDE1", "RCP-202611-UNIQUE03"];
    let idx = 0;
    const retried = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill1, amount: "10.00", idempotencyKey: "rcp-retry" },
      {
        repository,
        generateReceiptNumber: () => sequence[idx++] ?? "RCP-202611-FALLBACK",
      },
    );
    expect(retried.receiptNumber).toBe("RCP-202611-UNIQUE03");
    expect(idx).toBe(3);

    const receiptGenerator = vi.fn(() => "RCP-202611-COLLIDE1");
    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill1, amount: "5.00", idempotencyKey: "rcp-exhaust" },
        { repository, generateReceiptNumber: receiptGenerator },
      ),
    ).rejects.toSatisfy(
      (err) =>
        err instanceof PaymentConflictError && err.reason === "RECEIPT_NUMBER_COLLISION",
    );
    expect(receiptGenerator).toHaveBeenCalledTimes(MAX_RECEIPT_GENERATION_ATTEMPTS);
    expect(sharedStore.payments).toHaveLength(2);
  });

  it("T-21: replays identical retries cleanly (even after PAID) and rejects reused keys with mismatched payloads", async () => {
    const repository = createStatefulRepository(sharedStore, {
      yieldInsideLock: () => new Promise((resolve) => setTimeout(resolve, 10)),
    });

    // Partial payment replay
    const first = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill1, amount: "20.00", idempotencyKey: "t21-partial", notes: "Door cash" },
      { repository },
    );
    const replayPartial = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill1, amount: 20, idempotencyKey: "t21-partial", currency: "usd", notes: "  Door cash  " },
      { repository },
    );

    expect(first.replayed).toBe(false);
    expect(replayPartial.replayed).toBe(true);
    expect(replayPartial.payment.id).toBe(first.payment.id);
    expect(replayPartial.receiptNumber).toBe(first.receiptNumber);
    expect(replayPartial.paidTotal.toFixed(2)).toBe("20.00");
    expect(replayPartial.remainingBalance.toFixed(2)).toBe("26.00");
    expect(sharedStore.payments).toHaveLength(1);
    expect(sharedStore.auditLogs).toHaveLength(1);

    // Mismatched amount, notes, currency, billId, or collector triggers IDEMPOTENCY_KEY_CONFLICT
    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill1, amount: "21.00", idempotencyKey: "t21-partial", notes: "Door cash" },
        { repository },
      ),
    ).rejects.toSatisfy(
      (err) => err instanceof PaymentConflictError && err.reason === "IDEMPOTENCY_KEY_CONFLICT",
    );

    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill1, amount: "20.00", idempotencyKey: "t21-partial", notes: "Changed" },
        { repository },
      ),
    ).rejects.toSatisfy(
      (err) => err instanceof PaymentConflictError && err.reason === "IDEMPOTENCY_KEY_CONFLICT",
    );

    sharedStore.bills.set(
      IDS.bill3,
      makeBill({ id: IDS.bill3, totalAmount: new Prisma.Decimal("50.00"), routeId: IDS.routeA }),
    );
    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill3, amount: "20.00", idempotencyKey: "t21-partial", notes: "Door cash" },
        { repository },
      ),
    ).rejects.toSatisfy(
      (err) => err instanceof PaymentConflictError && err.reason === "IDEMPOTENCY_KEY_CONFLICT",
    );

    // Replaying a full payment after the bill is already PAID still returns the original receipt
    const full = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill1, amount: "26.00", idempotencyKey: "t21-settle" },
      { repository },
    );
    expect(full.billStatus).toBe(BillStatus.PAID);

    const replayAfterPaid = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill1, amount: "26.00", idempotencyKey: "t21-settle" },
      { repository },
    );
    expect(replayAfterPaid.replayed).toBe(true);
    expect(replayAfterPaid.payment.id).toBe(full.payment.id);
    expect(replayAfterPaid.receiptNumber).toBe(full.receiptNumber);
    expect(replayAfterPaid.billStatus).toBe(BillStatus.PAID);
    expect(sharedStore.payments).toHaveLength(2);
    expect(sharedStore.auditLogs).toHaveLength(2);

    // Concurrent duplicate retries with the same idempotencyKey produce exactly one payment
    const concurrentSameKey = await Promise.all([
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill3, amount: "15.00", idempotencyKey: "t21-concurrent-same" },
        { repository },
      ),
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill3, amount: "15.00", idempotencyKey: "t21-concurrent-same" },
        { repository },
      ),
    ]);
    expect(concurrentSameKey.filter((r) => !r.replayed)).toHaveLength(1);
    expect(concurrentSameKey.filter((r) => r.replayed)).toHaveLength(1);
    expect(concurrentSameKey[0].payment.id).toBe(concurrentSameKey[1].payment.id);
    expect(concurrentSameKey[0].receiptNumber).toBe(concurrentSameKey[1].receiptNumber);

    // Concurrent requests using the same key across two DIFFERENT bills resolve via P2002 to IDEMPOTENCY_KEY_CONFLICT
    const crossBillResults = await Promise.allSettled([
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill3, amount: "10.00", idempotencyKey: "t21-cross-bill" },
        { repository },
      ),
      recordPayment(
        USERS.collectorB,
        { billId: IDS.bill2, amount: "10.00", idempotencyKey: "t21-cross-bill" },
        { repository },
      ),
    ]);
    expect(crossBillResults.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const crossRejected = crossBillResults.filter((r) => r.status === "rejected");
    expect(crossRejected).toHaveLength(1);
    if (crossRejected[0]?.status === "rejected") {
      expect(crossRejected[0].reason).toBeInstanceOf(PaymentConflictError);
      expect((crossRejected[0].reason as PaymentConflictError).reason).toBe(
        "IDEMPOTENCY_KEY_CONFLICT",
      );
    }
  });

  it("T-20: serializes concurrent payments with different keys on the same bill lock so one succeeds and the second fails with OVERPAYMENT", async () => {
    sharedStore.bills.set(
      IDS.bill3,
      makeBill({ id: IDS.bill3, totalAmount: new Prisma.Decimal("50.00"), routeId: IDS.routeA }),
    );
    const repository = createStatefulRepository(sharedStore, {
      yieldInsideLock: () => new Promise((resolve) => setTimeout(resolve, 10)),
    });

    const results = await Promise.allSettled([
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill3, amount: "35.00", idempotencyKey: "t20-c1" },
        { repository },
      ),
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill3, amount: "35.00", idempotencyKey: "t20-c2" },
        { repository },
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === "fulfilled");
    const rejected = results.filter((r) => r.status === "rejected");

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    if (rejected[0]?.status === "rejected") {
      expect(rejected[0].reason).toBeInstanceOf(PaymentConflictError);
      expect((rejected[0].reason as PaymentConflictError).reason).toBe("OVERPAYMENT");
    }
    expect(sharedStore.payments).toHaveLength(1);
    expect(sharedStore.bills.get(IDS.bill3)?.status).toBe(BillStatus.PARTIALLY_PAID);
    expect(sharedStore.auditLogs).toHaveLength(1);
  });

  it("T-23: rolls back payment and bill status completely when status update or audit write fails", async () => {
    let failStatusUpdate = true;
    const statusFailureRepo = createStatefulRepository(sharedStore, {
      onUpdateBillStatus: () => {
        if (failStatusUpdate) {
          throw new Error("Simulated DB failure before bill status update");
        }
      },
    });

    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill1, amount: "20.00", idempotencyKey: "t23-retry-1" },
        { repository: statusFailureRepo },
      ),
    ).rejects.toThrow("Simulated DB failure before bill status update");

    expect(sharedStore.payments).toHaveLength(0);
    expect(sharedStore.bills.get(IDS.bill1)?.status).toBe(BillStatus.UNPAID);
    expect(sharedStore.auditLogs).toHaveLength(0);

    failStatusUpdate = false;
    let failAudit = true;
    const auditFailureRepo = createStatefulRepository(sharedStore, {
      onCreateAuditLog: () => {
        if (failAudit) {
          throw new Error("Simulated audit log write failure");
        }
      },
    });

    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill1, amount: "20.00", idempotencyKey: "t23-retry-1" },
        { repository: auditFailureRepo },
      ),
    ).rejects.toThrow("Simulated audit log write failure");

    expect(sharedStore.payments).toHaveLength(0);
    expect(sharedStore.bills.get(IDS.bill1)?.status).toBe(BillStatus.UNPAID);
    expect(sharedStore.auditLogs).toHaveLength(0);

    failAudit = false;
    const recovery = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill1, amount: "20.00", idempotencyKey: "t23-retry-1" },
      { repository: auditFailureRepo },
    );
    expect(recovery.billStatus).toBe(BillStatus.PARTIALLY_PAID);
    expect(sharedStore.payments).toHaveLength(1);
    expect(sharedStore.auditLogs).toHaveLength(1);
  });

  it("enforces role, active-user, active-route, and assigned-route guards on recordPayment", async () => {
    const repository = createStatefulRepository(sharedStore);

    await expect(
      recordPayment(
        null,
        { billId: IDS.bill1, amount: "10.00", idempotencyKey: "rbac-1" },
        { repository },
      ),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED", status: 401 });

    await expect(
      recordPayment(
        USERS.operator,
        { billId: IDS.bill1, amount: "10.00", idempotencyKey: "rbac-2" },
        { repository },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    await expect(
      recordPayment(
        USERS.reader,
        { billId: IDS.bill1, amount: "10.00", idempotencyKey: "rbac-3" },
        { repository },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    await expect(
      recordPayment(
        USERS.subscriber1,
        { billId: IDS.bill1, amount: "10.00", idempotencyKey: "rbac-4" },
        { repository },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Collector A is not assigned to Route B (bill2)
    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill2, amount: "10.00", idempotencyKey: "rbac-5" },
        { repository },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Deactivated collector loses access immediately even with an active cookie
    sharedStore.actors.set(IDS.collectorA, {
      id: IDS.collectorA,
      role: "PAYMENT_COLLECTOR",
      isActive: false,
      subscriberIsActive: null,
    });
    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill1, amount: "10.00", idempotencyKey: "rbac-6" },
        { repository },
      ),
    ).rejects.toBeInstanceOf(AuthError);

    // Inactive collection route is rejected
    sharedStore.actors.set(IDS.collectorA, {
      id: IDS.collectorA,
      role: "PAYMENT_COLLECTOR",
      isActive: true,
      subscriberIsActive: null,
    });
    const bill1 = sharedStore.bills.get(IDS.bill1)!;
    bill1.routeIsActive = false;
    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill1, amount: "10.00", idempotencyKey: "rbac-7" },
        { repository },
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });
  });

  it("scopes listPayments and getPaymentById strictly by role and omits sensitive PII fields", async () => {
    const repository = createStatefulRepository(sharedStore);

    const pRouteA = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill1, amount: "20.00", idempotencyKey: "scope-a" },
      { repository },
    );
    const pRouteB = await recordPayment(
      USERS.collectorB,
      { billId: IDS.bill2, amount: "30.00", idempotencyKey: "scope-b" },
      { repository },
    );

    const operatorList = await listPayments(USERS.operator, {}, { repository });
    expect(operatorList).toHaveLength(2);

    const collectorAList = await listPayments(USERS.collectorA, {}, { repository });
    expect(collectorAList.map((p) => p.id)).toEqual([pRouteA.payment.id]);

    await expect(
      listPayments(USERS.collectorA, { routeId: IDS.routeB }, { repository }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    await expect(
      listPayments(USERS.collectorA, { billId: IDS.bill2 }, { repository }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    await expect(
      listPayments(USERS.collectorA, { subscriberId: IDS.subscriber2 }, { repository }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    sharedStore.routeAssignments.set(IDS.collectorA, []);
    expect(await listPayments(USERS.collectorA, {}, { repository })).toEqual([]);
    sharedStore.routeAssignments.set(IDS.collectorA, [IDS.routeA]);

    // Subscriber S1 sees only S1's payments even when passing S2's billId/subscriberId
    const s1OwnList = await listPayments(USERS.subscriber1, {}, { repository });
    expect(s1OwnList.map((p) => p.id)).toEqual([pRouteA.payment.id]);
    expect(
      await listPayments(
        USERS.subscriber1,
        { billId: IDS.bill2, subscriberId: IDS.subscriber2 },
        { repository },
      ),
    ).toEqual([]);

    // T-15: Foreign subscriber payment lookup returns 404 NOT_FOUND
    await expect(
      getPaymentById(USERS.subscriber1, pRouteB.payment.id, { repository }),
    ).rejects.toMatchObject({ code: "NOT_FOUND", status: 404 });

    // Unassigned collector lookup returns 403 FORBIDDEN
    await expect(
      getPaymentById(USERS.collectorA, pRouteB.payment.id, { repository }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    // Meter reader is completely denied
    await expect(listPayments(USERS.reader, {}, { repository })).rejects.toMatchObject({
      code: "FORBIDDEN",
      status: 403,
    });

    // Deactivated subscriber profile rejected immediately
    sharedStore.actors.set(IDS.subscriber1User, {
      id: IDS.subscriber1User,
      role: "SUBSCRIBER",
      isActive: true,
      subscriberIsActive: false,
    });
    await expect(
      listPayments(USERS.subscriber1, {}, { repository }),
    ).rejects.toMatchObject({ code: "UNAUTHENTICATED", status: 401 });

    // Privacy check (TDD §6.3): no phoneNumber, email, or passwordHash exposed
    const serialized = JSON.stringify(operatorList);
    expect(serialized).not.toContain("phoneNumber");
    expect(serialized).not.toContain("email");
    expect(serialized).not.toContain("passwordHash");
  });

  it("formats collision-safe receipt numbers from the bill billingMonth UTC date", () => {
    const receipt = generateReceiptNumber(new Date("2026-11-01T00:00:00.000Z"));
    expect(receipt).toMatch(/^RCP-202611-[0-9A-F]{8}$/);
  });
});

describe("Payment API route handlers (SCRUM-106)", () => {
  it("exposes strictly append-only HTTP methods (zero PUT/PATCH/DELETE handlers)", () => {
    const collectionExports = collectionRouteModule as Record<string, unknown>;
    const itemExports = itemRouteModule as Record<string, unknown>;

    expect(typeof collectionExports.GET).toBe("function");
    expect(typeof collectionExports.POST).toBe("function");
    expect(collectionExports.PUT).toBeUndefined();
    expect(collectionExports.PATCH).toBeUndefined();
    expect(collectionExports.DELETE).toBeUndefined();

    expect(typeof itemExports.GET).toBe("function");
    expect(itemExports.POST).toBeUndefined();
    expect(itemExports.PUT).toBeUndefined();
    expect(itemExports.PATCH).toBeUndefined();
    expect(itemExports.DELETE).toBeUndefined();
  });

  it("POST /api/payments creates a payment, handles idempotent retries (200) & conflicts (409), and maps validation/auth errors", async () => {
    mockAuth.mockResolvedValueOnce(null);
    const unauthRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ billId: IDS.bill1, amount: "20.00", idempotencyKey: "api-unauth" }),
      }),
    );
    expect(unauthRes.status).toBe(401);

    mockAuth.mockResolvedValue({ user: USERS.operator });
    const forbiddenRoleRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ billId: IDS.bill1, amount: "20.00", idempotencyKey: "api-forb" }),
      }),
    );
    expect(forbiddenRoleRes.status).toBe(403);

    mockAuth.mockResolvedValue({ user: USERS.collectorA });

    const invalidJsonRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{bad-json",
      }),
    );
    expect(invalidJsonRes.status).toBe(400);
    expect((await invalidJsonRes.json()).error.code).toBe("INVALID_INPUT");

    const missingKeyRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ billId: IDS.bill1, amount: "20.00" }),
      }),
    );
    expect(missingKeyRes.status).toBe(400);
    expect((await missingKeyRes.json()).error.code).toBe("INVALID_INPUT");

    const unsupportedMethodFieldRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          billId: IDS.bill1,
          amount: "20.00",
          idempotencyKey: "api-bad-field",
          paymentMethod: "CASH",
        }),
      }),
    );
    expect(unsupportedMethodFieldRes.status).toBe(400);

    const zeroRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ billId: IDS.bill1, amount: "0", idempotencyKey: "api-zero" }),
      }),
    );
    expect(zeroRes.status).toBe(400);
    expect((await zeroRes.json()).error.code).toBe("INVALID_INPUT");

    const currencyMismatchRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          billId: IDS.bill1,
          amount: "10.00",
          idempotencyKey: "api-curr",
          currency: "EUR",
        }),
      }),
    );
    expect(currencyMismatchRes.status).toBe(400);
    const currencyBody = await currencyMismatchRes.json();
    expect(currencyBody.error.code).toBe("VALIDATION_ERROR");
    expect(currencyBody.error.reason).toBe("CURRENCY_MISMATCH");

    const missingBillRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          billId: IDS.missingId,
          amount: "10.00",
          idempotencyKey: "api-missing",
        }),
      }),
    );
    expect(missingBillRes.status).toBe(404);

    const createdRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          billId: IDS.bill1,
          amount: "20.00",
          idempotencyKey: "api-p1",
          notes: "Door cash",
        }),
      }),
    );
    expect(createdRes.status).toBe(201);
    const createdJson = await createdRes.json();
    expect(createdJson.success).toBe(true);
    expect(createdJson.data.billStatus).toBe(BillStatus.PARTIALLY_PAID);
    expect(createdJson.data.paidTotal).toBe("20.00");
    expect(createdJson.data.remainingBalance).toBe("26.00");
    expect(createdJson.data.receiptNumber).toMatch(/^RCP-202611-[0-9A-F]{8}$/);

    // Identical retry returns 200 OK with the exact same payment & receipt
    const replayRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          billId: IDS.bill1,
          amount: "20.00",
          idempotencyKey: "api-p1",
          notes: "Door cash",
        }),
      }),
    );
    expect(replayRes.status).toBe(200);
    const replayJson = await replayRes.json();
    expect(replayJson.data.payment.id).toBe(createdJson.data.payment.id);
    expect(replayJson.data.receiptNumber).toBe(createdJson.data.receiptNumber);
    expect(replayJson.data.paidTotal).toBe("20.00");
    expect(replayJson.data.remainingBalance).toBe("26.00");

    // Reusing the same idempotencyKey with a different amount returns 409 IDEMPOTENCY_KEY_CONFLICT
    const keyConflictRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          billId: IDS.bill1,
          amount: "15.00",
          idempotencyKey: "api-p1",
          notes: "Door cash",
        }),
      }),
    );
    expect(keyConflictRes.status).toBe(409);
    expect((await keyConflictRes.json()).error.code).toBe("IDEMPOTENCY_KEY_CONFLICT");

    const overpaymentRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          billId: IDS.bill1,
          amount: "30.00",
          idempotencyKey: "api-overpay",
        }),
      }),
    );
    expect(overpaymentRes.status).toBe(409);
    expect((await overpaymentRes.json()).error.code).toBe("OVERPAYMENT");

    // Settle remaining balance then test BILL_ALREADY_PAID
    const settleRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          billId: IDS.bill1,
          amount: "26.00",
          idempotencyKey: "api-settle",
        }),
      }),
    );
    expect(settleRes.status).toBe(201);
    expect((await settleRes.json()).data.billStatus).toBe(BillStatus.PAID);

    const alreadyPaidRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          billId: IDS.bill1,
          amount: "5.00",
          idempotencyKey: "api-after-paid",
        }),
      }),
    );
    expect(alreadyPaidRes.status).toBe(409);
    expect((await alreadyPaidRes.json()).error.code).toBe("BILL_ALREADY_PAID");

    // Unexpected DB error returns safe 500 without leaking raw message
    const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockPrisma.$transaction.mockRejectedValueOnce(new Error("ECONNREFUSED sensitive-host:5432"));
    const internalRes = await postPaymentHandler(
      new Request("http://localhost/api/payments", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          billId: IDS.bill1,
          amount: "5.00",
          idempotencyKey: "api-internal-err",
        }),
      }),
    );
    consoleErrorSpy.mockRestore();

    expect(internalRes.status).toBe(500);
    const internalJson = await internalRes.json();
    expect(internalJson.error.code).toBe("INTERNAL_ERROR");
    expect(internalJson.error.message).not.toContain("sensitive-host");
  });

  it("GET /api/payments and GET /api/payments/[id] enforce query validation, role scope, and 404 ownership rules", async () => {
    mockAuth.mockResolvedValue({ user: USERS.collectorA });
    const created = await (
      await postPaymentHandler(
        new Request("http://localhost/api/payments", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            billId: IDS.bill1,
            amount: "20.00",
            idempotencyKey: "api-get-a",
          }),
        }),
      )
    ).json();
    const paymentAId = created.data.payment.id as string;

    mockAuth.mockResolvedValue({ user: USERS.collectorB });
    const createdB = await (
      await postPaymentHandler(
        new Request("http://localhost/api/payments", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            billId: IDS.bill2,
            amount: "30.00",
            idempotencyKey: "api-get-b",
          }),
        }),
      )
    ).json();
    const paymentBId = createdB.data.payment.id as string;

    // Duplicate and unknown query params fail with 400 INVALID_INPUT
    mockAuth.mockResolvedValue({ user: USERS.operator });
    const dupParamRes = await getPaymentsHandler(
      new Request(`http://localhost/api/payments?billId=${IDS.bill1}&billId=${IDS.bill2}`),
    );
    expect(dupParamRes.status).toBe(400);
    expect((await dupParamRes.json()).error.code).toBe("INVALID_INPUT");

    const unknownParamRes = await getPaymentsHandler(
      new Request("http://localhost/api/payments?unexpected=1"),
    );
    expect(unknownParamRes.status).toBe(400);

    const operatorListRes = await getPaymentsHandler(
      new Request("http://localhost/api/payments?billingMonth=2026-11"),
    );
    expect(operatorListRes.status).toBe(200);
    expect((await operatorListRes.json()).data).toHaveLength(2);

    // Subscriber S1 gets own payment, and gets 404 NOT_FOUND on Subscriber S2's payment
    mockAuth.mockResolvedValue({ user: USERS.subscriber1 });
    const ownListRes = await getPaymentsHandler(new Request("http://localhost/api/payments"));
    expect(ownListRes.status).toBe(200);
    expect((await ownListRes.json()).data).toHaveLength(1);

    const ownDetailRes = await getPaymentByIdHandler(
      new Request(`http://localhost/api/payments/${paymentAId}`),
      { params: Promise.resolve({ id: paymentAId }) },
    );
    expect(ownDetailRes.status).toBe(200);
    expect((await ownDetailRes.json()).data.receiptNumber).toBe(created.data.receiptNumber);

    const foreignDetailRes = await getPaymentByIdHandler(
      new Request(`http://localhost/api/payments/${paymentBId}`),
      { params: Promise.resolve({ id: paymentBId }) },
    );
    expect(foreignDetailRes.status).toBe(404);
    expect((await foreignDetailRes.json()).error.code).toBe("NOT_FOUND");

    // Unassigned collector gets 403 FORBIDDEN on Route B payment
    mockAuth.mockResolvedValue({ user: USERS.collectorA });
    const unassignedDetailRes = await getPaymentByIdHandler(
      new Request(`http://localhost/api/payments/${paymentBId}`),
      { params: Promise.resolve({ id: paymentBId }) },
    );
    expect(unassignedDetailRes.status).toBe(403);

    // Malformed UUID -> 400
    const badIdRes = await getPaymentByIdHandler(
      new Request("http://localhost/api/payments/not-a-uuid"),
      { params: Promise.resolve({ id: "not-a-uuid" }) },
    );
    expect(badIdRes.status).toBe(400);

    // Meter reader -> 403
    mockAuth.mockResolvedValue({ user: USERS.reader });
    const readerListRes = await getPaymentsHandler(new Request("http://localhost/api/payments"));
    expect(readerListRes.status).toBe(403);
  });
});

describe("Payment balance transitions and boundaries (SCRUM-153)", () => {
  it("settles an UNPAID bill in one exact full payment and blocks subsequent payments", async () => {
    const repository = createStatefulRepository(sharedStore);

    const full = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill1, amount: "46.00", idempotencyKey: "scrum153-exact-full" },
      { repository, now: () => new Date("2026-12-03T09:00:00.000Z") },
    );

    expect(full.replayed).toBe(false);
    expect(full.billStatus).toBe(BillStatus.PAID);
    expect(full.payment.bill.status).toBe(BillStatus.PAID);
    expect(full.paidTotal.toFixed(2)).toBe("46.00");
    expect(full.remainingBalance.toFixed(2)).toBe("0.00");
    expect(sharedStore.bills.get(IDS.bill1)?.status).toBe(BillStatus.PAID);
    expect(sharedStore.payments).toHaveLength(1);
    expect(sharedStore.auditLogs).toHaveLength(1);

    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill1, amount: "0.01", idempotencyKey: "scrum153-after-full" },
        { repository },
      ),
    ).rejects.toSatisfy(
      (err) => err instanceof PaymentConflictError && err.reason === "BILL_ALREADY_PAID",
    );
    expect(sharedStore.payments).toHaveLength(1);
    expect(sharedStore.auditLogs).toHaveLength(1);
  });

  it("rejects an initial payment above an UNPAID bill balance while keeping the bill untouched", async () => {
    const repository = createStatefulRepository(sharedStore);

    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill1, amount: "46.01", idempotencyKey: "scrum153-unpaid-over" },
        { repository },
      ),
    ).rejects.toSatisfy(
      (err) => err instanceof PaymentConflictError && err.reason === "OVERPAYMENT",
    );

    expect(sharedStore.bills.get(IDS.bill1)?.status).toBe(BillStatus.UNPAID);
    expect(sharedStore.payments).toHaveLength(0);
    expect(sharedStore.auditLogs).toHaveLength(0);

    const exact = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill1, amount: "46.00", idempotencyKey: "scrum153-unpaid-exact-after" },
      { repository },
    );

    expect(exact.billStatus).toBe(BillStatus.PAID);
    expect(exact.remainingBalance.toFixed(2)).toBe("0.00");
    expect(sharedStore.payments).toHaveLength(1);
    expect(sharedStore.auditLogs).toHaveLength(1);
  });

  it("tracks running balance across multiple partial payments, rejects over-balance mid-cycle, and settles on exact final amount", async () => {
    sharedStore.bills.set(
      IDS.bill3,
      makeBill({ id: IDS.bill3, totalAmount: new Prisma.Decimal("100.00"), routeId: IDS.routeA }),
    );
    const repository = createStatefulRepository(sharedStore);

    const p1 = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill3, amount: "25.50", idempotencyKey: "scrum153-svc-p1" },
      { repository },
    );
    expect(p1.billStatus).toBe(BillStatus.PARTIALLY_PAID);
    expect(p1.paidTotal.toFixed(2)).toBe("25.50");
    expect(p1.remainingBalance.toFixed(2)).toBe("74.50");

    const p2 = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill3, amount: "24.50", idempotencyKey: "scrum153-svc-p2" },
      { repository },
    );
    expect(p2.billStatus).toBe(BillStatus.PARTIALLY_PAID);
    expect(p2.paidTotal.toFixed(2)).toBe("50.00");
    expect(p2.remainingBalance.toFixed(2)).toBe("50.00");

    const p3 = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill3, amount: "30.25", idempotencyKey: "scrum153-svc-p3" },
      { repository },
    );
    expect(p3.billStatus).toBe(BillStatus.PARTIALLY_PAID);
    expect(p3.paidTotal.toFixed(2)).toBe("80.25");
    expect(p3.remainingBalance.toFixed(2)).toBe("19.75");

    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill3, amount: "19.76", idempotencyKey: "scrum153-svc-over" },
        { repository },
      ),
    ).rejects.toSatisfy(
      (err) => err instanceof PaymentConflictError && err.reason === "OVERPAYMENT",
    );
    expect(sharedStore.bills.get(IDS.bill3)?.status).toBe(BillStatus.PARTIALLY_PAID);
    expect(sharedStore.payments).toHaveLength(3);
    expect(sharedStore.auditLogs).toHaveLength(3);

    const p4 = await recordPayment(
      USERS.collectorA,
      { billId: IDS.bill3, amount: "19.75", idempotencyKey: "scrum153-svc-final" },
      { repository },
    );
    expect(p4.billStatus).toBe(BillStatus.PAID);
    expect(p4.paidTotal.toFixed(2)).toBe("100.00");
    expect(p4.remainingBalance.toFixed(2)).toBe("0.00");
    expect(sharedStore.bills.get(IDS.bill3)?.status).toBe(BillStatus.PAID);
    expect(sharedStore.payments).toHaveLength(4);
    expect(sharedStore.auditLogs).toHaveLength(4);
    expect(new Set(sharedStore.payments.map((payment) => payment.receiptNumber)).size).toBe(4);

    await expect(
      recordPayment(
        USERS.collectorA,
        { billId: IDS.bill3, amount: "0.01", idempotencyKey: "scrum153-svc-after-paid" },
        { repository },
      ),
    ).rejects.toSatisfy(
      (err) => err instanceof PaymentConflictError && err.reason === "BILL_ALREADY_PAID",
    );
  });

  it("enforces partial totals, over-balance rejection, and exact final settlement via POST /api/payments", async () => {
    mockAuth.mockResolvedValue({ user: USERS.collectorA });

    const postPayment = (amount: string, idempotencyKey: string) =>
      postPaymentHandler(
        new Request("http://localhost/api/payments", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ billId: IDS.bill1, amount, idempotencyKey }),
        }),
      );

    const p1Res = await postPayment("15.00", "scrum153-api-p1");
    expect(p1Res.status).toBe(201);
    const p1Json = await p1Res.json();
    expect(p1Json.data.billStatus).toBe(BillStatus.PARTIALLY_PAID);
    expect(p1Json.data.paidTotal).toBe("15.00");
    expect(p1Json.data.remainingBalance).toBe("31.00");

    const p2Res = await postPayment("15.00", "scrum153-api-p2");
    expect(p2Res.status).toBe(201);
    const p2Json = await p2Res.json();
    expect(p2Json.data.billStatus).toBe(BillStatus.PARTIALLY_PAID);
    expect(p2Json.data.paidTotal).toBe("30.00");
    expect(p2Json.data.remainingBalance).toBe("16.00");

    const overRes = await postPayment("16.01", "scrum153-api-over");
    expect(overRes.status).toBe(409);
    expect((await overRes.json()).error.code).toBe("OVERPAYMENT");
    expect(sharedStore.bills.get(IDS.bill1)?.status).toBe(BillStatus.PARTIALLY_PAID);
    expect(sharedStore.payments).toHaveLength(2);

    const finalRes = await postPayment("16.00", "scrum153-api-final");
    expect(finalRes.status).toBe(201);
    const finalJson = await finalRes.json();
    expect(finalJson.data.billStatus).toBe(BillStatus.PAID);
    expect(finalJson.data.paidTotal).toBe("46.00");
    expect(finalJson.data.remainingBalance).toBe("0.00");
    expect(
      new Set([
        p1Json.data.receiptNumber as string,
        p2Json.data.receiptNumber as string,
        finalJson.data.receiptNumber as string,
      ]).size,
    ).toBe(3);

    const afterPaidRes = await postPayment("0.01", "scrum153-api-after-paid");
    expect(afterPaidRes.status).toBe(409);
    expect((await afterPaidRes.json()).error.code).toBe("BILL_ALREADY_PAID");
  });
});
