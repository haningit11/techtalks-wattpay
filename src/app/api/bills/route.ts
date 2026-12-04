import { billFilterSchema, generateBillsSchema } from "@/lib/validators/bill.schema";
import { generateMonthlyBills, listBills } from "@/server/services/billing.service";
import { handleApiError, ok, readJson, requirePermission } from "@/server/http";
import { ServiceError } from "@/server/services/service-error";

// GET /api/bills (optional ?billingMonth=2026-11-01&status=UNPAID&routeId=…&subscriptionId=…)
// Operator sees all, Collector their routes, Subscriber only their own
export async function GET(request: Request) {
  try {
    const user = await requirePermission("bills:view");
    const params = new URL(request.url).searchParams;
    // Reject repeated parameters like ?status=PAID&status=UNPAID instead of silently taking the first
    for (const key of new Set(params.keys())) {
      if (params.getAll(key).length > 1) {
        throw new ServiceError("INVALID", `Duplicate query parameter: ${key}.`);
      }
    }
    const filter = billFilterSchema.parse({
      billingMonth: params.get("billingMonth") ?? undefined,
      status: params.get("status") ?? undefined,
      routeId: params.get("routeId") ?? undefined,
      subscriptionId: params.get("subscriptionId") ?? undefined,
    });
    return ok(await listBills(filter, user));
  } catch (error) {
    return handleApiError(error);
  }
}

// POST /api/bills { "billingMonth": "2026-11-01" } → generate that month's bills (Operator only)
export async function POST(request: Request) {
  try {
    const operator = await requirePermission("bills:generate");
    const input = generateBillsSchema.parse(await readJson(request));
    const summary = await generateMonthlyBills(input.billingMonth, operator.id);
    // 201 if at least one new bill was created, 200 if nothing new (e.g. run a second time)
    return ok(summary, summary.created.length > 0 ? 201 : 200);
  } catch (error) {
    return handleApiError(error);
  }
}