import { subscriberIdSchema, updateSubscriberSchema } from "@/lib/validators/subscriber.schema";
import { getSubscriber, updateSubscriber } from "@/server/services/subscriber.service";
import { handleApiError, ok, readJson, requirePermission } from "@/server/http";

type Context = { params: Promise<{ id: string }> };

// GET /api/subscribers/[id] → one subscriber
export async function GET(_request: Request, { params }: Context) {
  try {
    await requirePermission("setup:manage");
    const id = subscriberIdSchema.parse((await params).id);
    return ok(await getSubscriber(id));
  } catch (error) {
    return handleApiError(error);
  }
}

// PATCH /api/subscribers/[id] → update, or { "isActive": false } to deactivate
export async function PATCH(request: Request, { params }: Context) {
  try {
    const operator = await requirePermission("setup:manage");
    const id = subscriberIdSchema.parse((await params).id);
    const input = updateSubscriberSchema.parse(await readJson(request));
    return ok(await updateSubscriber(id, input, operator.id));
  } catch (error) {
    return handleApiError(error);
  }
}