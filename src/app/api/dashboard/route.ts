import { z } from "zod";
import { connection } from "next/server";
import { AuthError, authErrorResponse } from "@/server/auth/guards";
import { handleApiError, ok, requirePermission } from "@/server/http";
import { getDashboard } from "@/server/services/dashboard.service";

const billingMonthSchema = z.iso.date().refine((value) => value.endsWith("-01") && !value.startsWith("0000-"), "Billing month must be a valid first day of a month (YYYY-MM-01).");

export async function GET(request: Request) {
  await connection();
  try {
    const user = await requirePermission("dashboard:view");
    const params = new URL(request.url).searchParams;
    const values = params.getAll("billingMonth");
    const billingMonth = billingMonthSchema.parse(values.length === 1 ? values[0] : null);
    return ok(await getDashboard(user, new Date(`${billingMonth}T00:00:00.000Z`)));
  } catch (error) {
    if (error instanceof AuthError) return authErrorResponse(error);
    return handleApiError(error);
  }
}
