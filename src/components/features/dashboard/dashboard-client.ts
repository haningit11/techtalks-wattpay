import { z } from "zod";
import type { DashboardResponse } from "@/server/services/dashboard.service";
import type { CollectionCurrencySummary } from "./CollectionSummary";

const count = z.number().int().nonnegative().safe();
const amountList = z.array(z.object({ currency: z.string().regex(/^[A-Z]{3}$/), amount: z.string().regex(/^\d+\.\d{2}$/) }))
  .refine((items) => new Set(items.map((item) => item.currency)).size === items.length);
const dashboardSchema = z.object({
  billingMonth: z.string(),
  billCounts: z.object({ total: count, UNPAID: count, PARTIALLY_PAID: count, PAID: count }),
  billedByCurrency: amountList,
  collectedByCurrency: amountList,
  outstandingByCurrency: amountList,
  unresolvedFlaggedReadings: count,
}).refine(({ billCounts }) => billCounts.total === billCounts.UNPAID + billCounts.PARTIALLY_PAID + billCounts.PAID);

export function summaryByCurrency(data: DashboardResponse): CollectionCurrencySummary[] {
  const summaries = new Map<string, CollectionCurrencySummary>();
  for (const [field, amounts] of [["totalBilled", data.billedByCurrency], ["totalCollected", data.collectedByCurrency], ["outstandingBalance", data.outstandingByCurrency]] as const) {
    for (const { currency, amount } of amounts) {
      const row = summaries.get(currency) ?? { currency, totalBilled: "0.00", totalCollected: "0.00", outstandingBalance: "0.00" };
      row[field] = amount;
      summaries.set(currency, row);
    }
  }
  return [...summaries.values()].sort((a, b) => a.currency.localeCompare(b.currency));
}

export type DashboardState = { month: string } & (
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; data: DashboardResponse }
);

export function createDashboardController(initialMonth: string, fetcher: typeof fetch = fetch) {
  let state: DashboardState = { month: initialMonth, status: "loading" };
  let sequence = 0;
  let pending: AbortController | undefined;
  const listeners = new Set<() => void>();
  const publish = (next: DashboardState) => { state = next; listeners.forEach((listener) => listener()); };
  async function load(month: string) {
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    const current = ++sequence;
    publish({ month, status: "loading" });
    try {
      const response = await fetcher(`/api/dashboard?billingMonth=${encodeURIComponent(`${month}-01`)}`, { signal: controller.signal });
      if (!response.ok) throw new Error("Dashboard request failed");
      const envelope: unknown = await response.json();
      const parsed = z.object({ success: z.literal(true), data: dashboardSchema }).parse(envelope);
      if (parsed.data.billingMonth !== `${month}-01`) throw new Error("Dashboard month mismatch");
      if (current === sequence && !controller.signal.aborted) publish({ month, status: "ready", data: parsed.data });
    } catch {
      if (current === sequence && !controller.signal.aborted) publish({ month, status: "error" });
    }
  }
  return {
    getState: () => state,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    load,
    stop: () => { sequence++; pending?.abort(); },
  };
}
