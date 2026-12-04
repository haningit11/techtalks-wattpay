import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { getScope, type Role } from "@/server/auth/permissions";
import { getActiveRouteIdsForUser } from "@/server/services/route.service";
import type { BillFilter } from "@/lib/validators/bill.schema";
import { ServiceError } from "./service-error";

type Actor = { id: string; role: string };
type Tx = Prisma.TransactionClient;
type BillWhere = NonNullable<NonNullable<Parameters<typeof prisma.bill.findMany>[0]>["where"]>;

// "2026-11-01" → a date the database understands
function toMonthDate(month: string) {
  return new Date(`${month}T00:00:00.000Z`);
}

// "2026-11-01" → the last day of that month (2026-11-30)
function lastDayOfMonth(month: string) {
  const start = toMonthDate(month);
  return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
}

// Prisma error codes: P2002 = duplicate blocked, P2034 = conflict with another transaction
function errorCode(error: unknown) {
  return typeof error === "object" && error !== null ? (error as { code?: unknown }).code : undefined;
}

/* ================= 1. Bill generation ================= */

type SkipReason =
  | "NO_READING"
  | "WRONG_MONTH"
  | "OUTSIDE_SERVICE_PERIOD"
  | "READING_FLAGGED"
  | "NOT_BILLABLE"
  | "INVALID_VALUES"
  | "NO_TARIFF"
  | "CONCURRENT_UPDATE";

type OneResult =
  | { kind: "created"; billId: string }
  | { kind: "alreadyBilled" }
  | { kind: "skipped"; reason: SkipReason };

export type GenerationSummary = {
  billingMonth: string;
  created: { billId: string; subscriptionId: string }[];
  alreadyBilled: { subscriptionId: string }[];
  skipped: { subscriptionId: string; reason: SkipReason }[];
};

// Bills ONE reading. Everything is read again INSIDE the transaction,
// so the bill always copies the latest reading and tariff values.
async function billOneReading(tx: Tx, readingId: string, month: string, actorId: string): Promise<OneResult> {
  const billingMonth = toMonthDate(month);

  const reading = await tx.meterReading.findUnique({
    where: { id: readingId },
    include: { subscription: true },
  });
  if (!reading) return { kind: "skipped", reason: "NOT_BILLABLE" };
  // The reading must belong to the requested billing month
  if (reading.billingMonth.getTime() !== billingMonth.getTime()) {
    return { kind: "skipped", reason: "WRONG_MONTH" };
  }

  // The subscription must have been running during this month:
  // started on or before its last day, and not ended before its first day
  const { startDate, endDate } = reading.subscription;
  if (startDate > lastDayOfMonth(month) || (endDate !== null && endDate < billingMonth)) {
    return { kind: "skipped", reason: "OUTSIDE_SERVICE_PERIOD" };
  }

  // 1. Never bill twice
  const existing = await tx.bill.findFirst({
    where: { subscriptionId: reading.subscriptionId, billingMonth },
    select: { id: true },
  });
  if (existing) return { kind: "alreadyBilled" };

  // 2. Only ACCEPTED and RESOLVED readings can be billed
  if (reading.status === "FLAGGED") return { kind: "skipped", reason: "READING_FLAGGED" };
  if (reading.status !== "ACCEPTED" && reading.status !== "RESOLVED") {
    return { kind: "skipped", reason: "NOT_BILLABLE" }; // e.g. BASELINE
  }

  // 3. ACCEPTED uses submittedValue, RESOLVED uses approvedValue
  const current = reading.status === "ACCEPTED" ? reading.submittedValue : reading.approvedValue;
  const previous = reading.previousReadingValue;
  if (current === null || previous === null) return { kind: "skipped", reason: "INVALID_VALUES" };
  const consumption = current.minus(previous);
  if (consumption.isNegative()) return { kind: "skipped", reason: "INVALID_VALUES" };

  // 4. The tariff for this month and this subscription's amperage
  const tariff = await tx.tariff.findFirst({
    where: { billingMonth, amperage: reading.subscription.amperage, isActive: true },
  });
  if (!tariff) return { kind: "skipped", reason: "NO_TARIFF" };

  // 5. Money maths with exact decimals (rounded to 2 places, half-up)
  const energyCharge = consumption.mul(tariff.ratePerKwh).toDecimalPlaces(2);
  const totalAmount = energyCharge.plus(tariff.fixedFee);

  // 6. Save the bill + its audit entry together
  const bill = await tx.bill.create({
    data: {
      subscriptionId: reading.subscriptionId,
      meterReadingId: reading.id,
      tariffId: tariff.id,
      billingMonth,
      amperageSnapshot: reading.subscription.amperage,
      previousReadingSnapshot: previous,
      currentReadingSnapshot: current,
      consumptionKwh: consumption,
      ratePerKwh: tariff.ratePerKwh,
      energyCharge,
      fixedFee: tariff.fixedFee,
      totalAmount,
      currency: tariff.currency,
      status: "UNPAID",
      generatedByUserId: actorId,
    },
  });
  await tx.auditLog.create({
    data: {
      userId: actorId,
      action: "BILL_GENERATED",
      entityType: "Bill",
      entityId: bill.id,
      newValue: {
        subscriptionId: reading.subscriptionId,
        billingMonth: month,
        totalAmount: totalAmount.toFixed(2),
        currency: tariff.currency,
      },
    },
  });
  return { kind: "created", billId: bill.id };
}

export async function generateMonthlyBills(month: string, actorId: string): Promise<GenerationSummary> {
  const billingMonth = toMonthDate(month);
  const summary: GenerationSummary = { billingMonth: month, created: [], alreadyBilled: [], skipped: [] };

  // The readings of this month (only their IDs: the values are read again in each transaction)
  const readings = await prisma.meterReading.findMany({
    where: { billingMonth },
    select: { id: true, subscriptionId: true },
  });

  // Active subscriptions with NO reading this month are reported too
  const withReading = new Set(readings.map((reading) => reading.subscriptionId));
// Subscriptions that were running DURING this month: started on or before its last day,
  // and not ended before its first day. ENDED ones still count for months they were active
  // (historical billing); INACTIVE (suspended) ones are not expected to have a reading.
  const activeSubscriptions = await prisma.subscription.findMany({
    where: {
      status: { in: ["ACTIVE", "ENDED"] },
      startDate: { lte: lastDayOfMonth(month) },
      OR: [{ endDate: null }, { endDate: { gte: billingMonth } }],
    },
    select: { id: true },
  });

  for (const subscription of activeSubscriptions) {
    if (!withReading.has(subscription.id)) {
      summary.skipped.push({ subscriptionId: subscription.id, reason: "NO_READING" });
    }
  }

  for (const reading of readings) {
    let result: OneResult;
    try {
      // Serializable = the strictest mode: if someone changes this reading or tariff
      // at the same moment, the database stops one of the two instead of mixing values
      result = await prisma.$transaction(
        (tx) => billOneReading(tx, reading.id, month, actorId),
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      const code = errorCode(error);
      if (code === "P2002") {
        result = { kind: "alreadyBilled" }; // same bill created at the same moment
      } else if (code === "P2034") {
        result = { kind: "skipped", reason: "CONCURRENT_UPDATE" }; // data changed meanwhile: run again
      } else {
        throw error;
      }
    }

    if (result.kind === "created") {
      summary.created.push({ billId: result.billId, subscriptionId: reading.subscriptionId });
    } else if (result.kind === "alreadyBilled") {
      summary.alreadyBilled.push({ subscriptionId: reading.subscriptionId });
    } else {
      summary.skipped.push({ subscriptionId: reading.subscriptionId, reason: result.reason });
    }
  }

  return summary;
}

/* ================= 2. Bill listing (role-scoped) ================= */

// Which bills this user is allowed to see (Sprint 1 permission matrix)
async function scopeWhere(actor: Actor): Promise<BillWhere> {
  const scope = getScope(actor.role as Role, "bills:view");
  if (scope === "ALL") return {};
  if (scope === "ASSIGNED_ROUTES") {
    const routeIds = await getActiveRouteIdsForUser(actor.id);
    return { subscription: { subscriber: { routeId: { in: routeIds } } } };
  }
  if (scope === "OWN") return { subscription: { subscriber: { userId: actor.id } } };
  throw new ServiceError("NOT_FOUND", "Bill not found.");
}

const billInclude = {
  subscription: {
    select: {
      id: true,
      subscriber: {
        select: { id: true, fullName: true, address: true, route: { select: { id: true, name: true } } },
      },
    },
  },
  payments: { select: { amount: true } },
} as const;

// Loads bills and shapes them exactly like the contract sent to Aleen
async function loadBills(where: BillWhere) {
  const bills = await prisma.bill.findMany({
    where,
    include: billInclude,
    orderBy: [{ billingMonth: "desc" }, { generatedAt: "desc" }],
  });

  return bills.map((bill) => {
    const zero = bill.totalAmount.minus(bill.totalAmount);
    const paid = bill.payments.reduce((sum, payment) => sum.plus(payment.amount), zero);
    const subscriber = bill.subscription.subscriber;
    return {
      id: bill.id,
      billingMonth: bill.billingMonth.toISOString().slice(0, 10),
      status: bill.status,
      subscriber: { id: subscriber.id, fullName: subscriber.fullName, address: subscriber.address },
      route: subscriber.route,
      amperageSnapshot: bill.amperageSnapshot.toFixed(2),
      previousReadingSnapshot: bill.previousReadingSnapshot.toFixed(3),
      currentReadingSnapshot: bill.currentReadingSnapshot.toFixed(3),
      consumptionKwh: bill.consumptionKwh.toFixed(3),
      ratePerKwh: bill.ratePerKwh.toFixed(4),
      energyCharge: bill.energyCharge.toFixed(2),
      fixedFee: bill.fixedFee.toFixed(2),
      totalAmount: bill.totalAmount.toFixed(2),
      paidAmount: paid.toFixed(2),
      outstandingAmount: bill.totalAmount.minus(paid).toFixed(2),
      currency: bill.currency,
    };
  });
}

export async function listBills(filter: BillFilter, actor: Actor) {
  const filterWhere: BillWhere = {
    billingMonth: filter.billingMonth ? toMonthDate(filter.billingMonth) : undefined,
    status: filter.status,
    subscriptionId: filter.subscriptionId,
    ...(filter.routeId ? { subscription: { subscriber: { routeId: filter.routeId } } } : {}),
  };
  // AND keeps the user's scope AND the filters, so a filter can never widen access
  return loadBills({ AND: [await scopeWhere(actor), filterWhere] });
}

// Another user's bill gives NOT_FOUND (404), so it doesn't even reveal it exists
export async function getBill(id: string, actor: Actor) {
  const [bill] = await loadBills({ AND: [await scopeWhere(actor), { id }] });
  if (!bill) throw new ServiceError("NOT_FOUND", "Bill not found.");
  return bill;
}