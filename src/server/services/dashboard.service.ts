import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { AuthError } from "@/server/auth/guards";
import { can, type Role } from "@/server/auth/permissions";

export interface DashboardAmount { currency: string; amount: string }
export interface DashboardResponse {
  billingMonth: string;
  billCounts: { total: number; UNPAID: number; PARTIALLY_PAID: number; PAID: number };
  billedByCurrency: DashboardAmount[];
  collectedByCurrency: DashboardAmount[];
  outstandingByCurrency: DashboardAmount[];
  unresolvedFlaggedReadings: number;
}

function addAmount(totals: Map<string, Prisma.Decimal>, currency: string, amount: Prisma.Decimal) {
  totals.set(currency, (totals.get(currency) ?? new Prisma.Decimal(0)).plus(amount));
}

function serializeAmounts(totals: Map<string, Prisma.Decimal>): DashboardAmount[] {
  return Array.from(totals, ([currency, amount]) => ({ currency, amount: amount.toFixed(2, Prisma.Decimal.ROUND_HALF_UP) }))
    .sort((a, b) => a.currency.localeCompare(b.currency));
}

/** The caller must supply a validated first-of-month UTC date. */
export async function getDashboard(user: { id: string; role: Role } | null, monthStart: Date): Promise<DashboardResponse> {
  if (!user) throw new AuthError("UNAUTHENTICATED");
  if (!can(user.role, "dashboard:view")) throw new AuthError("FORBIDDEN");
  const nextMonth = new Date(monthStart);
  nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
  const monthRange = { gte: monthStart, lt: nextMonth };

  const [bills, collections, unresolvedFlaggedReadings] = await Promise.all([
    prisma.bill.findMany({
      where: { billingMonth: monthRange },
      select: { status: true, currency: true, totalAmount: true, payments: { select: { amount: true, currency: true } } },
    }),
    prisma.payment.groupBy({ by: ["currency"], where: { paymentDate: monthRange }, _sum: { amount: true } }),
    prisma.meterReading.count({ where: { billingMonth: monthRange, status: "FLAGGED" } }),
  ]);

  const billCounts: DashboardResponse["billCounts"] = { total: bills.length, UNPAID: 0, PARTIALLY_PAID: 0, PAID: 0 };
  const billed = new Map<string, Prisma.Decimal>();
  const outstanding = new Map<string, Prisma.Decimal>();
  for (const bill of bills) {
    billCounts[bill.status]++;
    addAmount(billed, bill.currency, bill.totalAmount);
    let paid = new Prisma.Decimal(0);
    for (const payment of bill.payments) {
      if (payment.currency !== bill.currency) throw new Error("Payment currency does not match bill currency.");
      paid = paid.plus(payment.amount);
    }
    addAmount(outstanding, bill.currency, Prisma.Decimal.max(bill.totalAmount.minus(paid), 0));
  }
  const collected = new Map<string, Prisma.Decimal>();
  for (const group of collections) {
    if (group._sum.amount !== null) addAmount(collected, group.currency, group._sum.amount);
  }
  return {
    billingMonth: monthStart.toISOString().slice(0, 10), billCounts,
    billedByCurrency: serializeAmounts(billed), collectedByCurrency: serializeAmounts(collected),
    outstandingByCurrency: serializeAmounts(outstanding), unresolvedFlaggedReadings,
  };
}
