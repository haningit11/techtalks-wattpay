import { createSubscriberSchema, subscriberFilterSchema } from "@/lib/validators/subscriber.schema";
import { createSubscriber, listSubscribers } from "@/server/services/subscriber.service";
import { handleApiError, ok, readJson, requirePermission } from "@/server/http";

// GET /api/subscribers (optional ?buildingId=…&routeId=…)
export async function GET(request: Request) {
  try {
    await requirePermission("setup:manage");
    const params = new URL(request.url).searchParams;
    const filter = subscriberFilterSchema.parse({
      buildingId: params.get("buildingId") ?? undefined,
      routeId: params.get("routeId") ?? undefined,
    });
    return ok(await listSubscribers(filter));
  } catch (error) {
    return handleApiError(error);
  }
}

// POST /api/subscribers → register a subscriber
export async function POST(request: Request) {
  try {
    const operator = await requirePermission("setup:manage");
    const input = createSubscriberSchema.parse(await readJson(request));
    return ok(await createSubscriber(input, operator.id), 201);
  } catch (error) {
    return handleApiError(error);
  }
}