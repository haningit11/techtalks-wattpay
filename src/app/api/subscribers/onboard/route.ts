import { ZodError } from "zod";
import { AuthError, authErrorResponse } from "@/server/auth/guards";
import { handleApiError, ok, readJson, requirePermission } from "@/server/http";
import { ServiceError } from "@/server/services/service-error";
import { onboardSubscriber } from "@/server/services/subscriber-onboarding.service";
import { SubscriptionConflictError, SubscriptionNotFoundError, SubscriptionValidationError } from "@/server/services/subscription.service";

export async function POST(request: Request) {
  let operator: Awaited<ReturnType<typeof requirePermission>>;
  let input: unknown;
  try {
    operator = await requirePermission("setup:manage");
    input = await readJson(request);
  } catch (error) {
    return handleApiError(error);
  }
  try {
    const result = await onboardSubscriber({ id: operator.id, role: operator.role, fullName: "" }, input);
    return ok(result, 201);
  } catch (error) {
    if (error instanceof SubscriptionConflictError) return Response.json({ success: false, error: { code: "SUBSCRIPTION_CONFLICT", message: error.message, reason: error.reason } }, { status: 409 });
    if (error instanceof SubscriptionValidationError) return Response.json({ success: false, error: { code: "VALIDATION_ERROR", message: error.message } }, { status: 400 });
    if (error instanceof SubscriptionNotFoundError) return Response.json({ success: false, error: { code: "NOT_FOUND", message: error.message } }, { status: 404 });
    if (error instanceof AuthError) return authErrorResponse(error);
    // Do not log unexpected database errors, which may contain query parameters.
    if (error instanceof ZodError || error instanceof ServiceError || (typeof error === "object" && error !== null && "code" in error && error.code === "P2002")) return handleApiError(error);
    return Response.json({ success: false, error: { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." } }, { status: 500 });
  }
}
