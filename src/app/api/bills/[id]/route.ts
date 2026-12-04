import { billIdSchema } from "@/lib/validators/bill.schema";
import { getBill } from "@/server/services/billing.service";
import { handleApiError, ok, requirePermission } from "@/server/http";

type Context = { params: Promise<{ id: string }> };

// GET /api/bills/[id] → one bill (another subscriber's bill returns 404)
export async function GET(_request: Request, { params }: Context) {
  try {
    const user = await requirePermission("bills:view");
    const id = billIdSchema.parse((await params).id);
    return ok(await getBill(id, user));
  } catch (error) {
    return handleApiError(error);
  }
}