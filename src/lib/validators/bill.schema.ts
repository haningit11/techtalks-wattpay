import { z } from "zod";

export const BILL_STATUSES = ["UNPAID", "PARTIALLY_PAID", "PAID"] as const;

// A billing month is always the 1st of a month, written as YYYY-MM-01 (e.g. 2026-11-01)
const billingMonth = z
  .string({ error: "Billing month is required." })
  .regex(/^\d{4}-(0[1-9]|1[0-2])-01$/, "Billing month must look like 2026-11-01.");

// POST /api/bills → generate the bills for one month.
// Only the month is accepted: totals, prices and snapshots are always
// calculated on the server, never trusted from the browser.
export const generateBillsSchema = z.strictObject({
  billingMonth,
});

// GET /api/bills → optional filters
export const billFilterSchema = z.object({
  billingMonth: billingMonth.optional(),
  status: z.enum(BILL_STATUSES, { error: "Invalid bill status." }).optional(),
  routeId: z.uuid("Invalid route ID.").optional(),
  subscriptionId: z.uuid("Invalid subscription ID.").optional(),
});

export const billIdSchema = z.uuid("Invalid bill ID.");

export type GenerateBillsInput = z.infer<typeof generateBillsSchema>;
export type BillFilter = z.infer<typeof billFilterSchema>;