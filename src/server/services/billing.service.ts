import { prisma } from "@/lib/prisma";
import { getScope, type Role } from "@/server/auth/permissions";
import { getActiveRouteIdsForUser } from "@/server/services/route.service";
import type { BillFilter } from "@/lib/validators/bill.schema";
import { ServiceError } from "./service-error";

type Actor = { id: string; role: string };
type BillWhere = NonNullable<NonNullable<Parameters<typeof prisma.bill.findMany>[0]>["where"]>;

// "2026-11-01" → a date the database understands
function toMonthDate(month: string) {
  return new Date(`${month}T00:00:00.000Z`);
}

// Prisma error P2002 = the database's unique rule blocked a duplicate
function isUniqueConstraintError(error: unknown) {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "P2002";
}

/* ================= 1. Bill generation ================= */

type SkipReason = "READING_FLAGGED" | "NOT_BILLABLE" | "INVALID_VALUES" | "NO_TARIFF";

export type GenerationSummary = {
  billingMonth: string;
  created: { billId: string; subscriptionId: string }[];
  alreadyBilled: { subscriptionId: string }[];
  skipped: { subscriptionId: string; reason: SkipReason }[];
};

export async function generateMonthlyBills(month: string, actorId: string): Promise<GenerationSummary> {
  const billingMonth = toMonthDate(month);
  const summary: GenerationSummary = { billingMonth: month, created: [], alreadyBilled: [], skipped: [] };

  // Every reading of this month, with its subscription (for the amperage)
  const readings = await prisma.meterReading.findMany({
    where: { billingMonth },
    include: { subscription: true },
  });

  // Subscriptions that already have a bill this month
  const existing = await prisma.bill.findMany({ where: { billingMonth }, select: { subscriptionId: true } });
  const billed = new Set(existing.map((bill) => bill.subscriptionId));

  for (const reading of readings) {
    const subscriptionId = reading.subscriptionId;

    // 1. Never bill twice
    if (billed.has(subscriptionId)) {
      summary.alreadyBilled.push({ subscriptionId });
      continue;
    }

    // 2. Only ACCEPTED and RESOLVED readings can be billed
    if (reading.status === "FLAGGED") {
      summary.skipped.push({ subscriptionId, reason: "READING_FLAGGED" });
      continue;
    }
    if (reading.status !== "ACCEPTED" && reading.status !== "RESOLVED") {
      summary.skipped.push({ subscriptionId, reason: "NOT_BILLABLE" }); // e.g. BASELINE
      continue;
    }

    // 3. ACCEPTED uses submittedValue, RESOLVED uses approvedValue
    const current = reading.status === "ACCEPTED" ? reading.submittedValue : reading.approvedValue;
    const previous = reading.previousReadingValue;
    if (current === null || previous === null) {
      summary.skipped.push({ subscriptionId, reason: "INVALID_VALUES" });
      continue;
    }
    const consumption = current.minus(previous);
    if (consumption.isNegative()) {
      summary.skipped.push({ subscriptionId, reason: "INVALID_VALUES" });
      continue;
    }

    // 4. The tariff for this month and this subscription's amperage
    const tariff = await prisma.tariff.findFirst({
      where: { billingMonth, amperage: reading.subscription.amperage, isActive: true },
    });
    if (!tariff) {
      summary.skipped.push({ subscriptionId, reason: "NO_TARIFF" });
      continue;
    }

    // 5. Money maths with exact decimals (rounded to 2 places, half-up)
    const energyCharge = consumption.mul(tariff.ratePerKwh).toDecimalPlaces(2);
    const totalAmount = energyCharge.plus(tariff.fixedFee);

    // 6. Save the bill + its audit entry together
    try {
      const bill = await prisma.$transaction(async (tx) => {
        const created = await tx.bill.create({
          data: {
            subscriptionId,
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
            entityId: created.id,
            newValue: { subscriptionId, billingMonth: month, totalAmount: totalAmount.toFixed(2), currency: tariff.currency },
          },
        });
        return created;
      });
      summary.created.push({ billId: bill.id, subscriptionId });
      billed.add(subscriptionId);
    } catch (error) {
      // Someone generated the same bill at the same moment → not an error, just "already billed"
      if (isUniqueConstraintError(error)) {
        summary.alreadyBilled.push({ subscriptionId });
        continue;
      }
      throw error;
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