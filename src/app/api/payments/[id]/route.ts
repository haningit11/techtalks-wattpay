import { ZodError } from "zod";
import { auth } from "@/auth";
import { AuthError, authErrorResponse, requireRole } from "@/server/auth/guards";
import { getPaymentById, PaymentNotFoundError } from "@/server/services/payment.service";

type Context = { params: Promise<{ id: string }> };

function errorResponse(error: unknown): Response {
  if (error instanceof AuthError) {
    return authErrorResponse(error);
  }
  if (error instanceof ZodError) {
    return Response.json(
      {
        success: false,
        error: {
          code: "INVALID_INPUT",
          message: error.issues[0]?.message ?? "Invalid payment ID.",
        },
      },
      { status: 400 },
    );
  }
  if (error instanceof PaymentNotFoundError) {
    return Response.json(
      { success: false, error: { code: "NOT_FOUND", message: error.message } },
      { status: 404 },
    );
  }
  console.error("[api/payments/[id]] unexpected error", error);
  return Response.json(
    { success: false, error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred." } },
    { status: 500 },
  );
}

export async function GET(_request: Request, context: Context): Promise<Response> {
  try {
    const user = (await auth())?.user;
    requireRole(user, "payments:view");

    const { id } = await context.params;
    const payment = await getPaymentById(user, id);
    return Response.json({ success: true, data: payment });
  } catch (error) {
    return errorResponse(error);
  }
}
