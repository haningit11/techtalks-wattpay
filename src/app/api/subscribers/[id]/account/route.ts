import { subscriberIdSchema } from "@/lib/validators/subscriber.schema";
import { createSubscriberAccount } from "@/server/services/subscriber-account.service";
import { handleApiError, ok, readJson, requirePermission } from "@/server/http";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const operator = await requirePermission("setup:manage");
    const id = subscriberIdSchema.parse((await params).id);
    return ok(await createSubscriberAccount(id, await readJson(request), operator.id), 201);
  } catch (error) { return handleApiError(error); }
}
