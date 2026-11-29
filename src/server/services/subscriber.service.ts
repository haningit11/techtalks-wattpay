import { prisma } from "@/lib/prisma";
import type {
  CreateSubscriberInput,
  SubscriberFilter,
  UpdateSubscriberInput,
} from "@/lib/validators/subscriber.schema";
import { ServiceError } from "./service-error";

// Building and route names come along, so the UI can show them
const withPlace = {
  building: { select: { id: true, name: true } },
  route: { select: { id: true, name: true, isActive: true } },
} as const;

export function listSubscribers(filter: SubscriberFilter = {}) {
  return prisma.subscriber.findMany({
    where: { buildingId: filter.buildingId, routeId: filter.routeId },
    include: withPlace,
    orderBy: { fullName: "asc" },
  });
}

export async function getSubscriber(id: string) {
  const subscriber = await prisma.subscriber.findUnique({ where: { id }, include: withPlace });
  if (!subscriber) throw new ServiceError("NOT_FOUND", "Subscriber not found.");
  return subscriber;
}

// The building must exist, and the route must exist AND be active
async function checkPlace(buildingId?: string, routeId?: string) {
  if (buildingId) {
    const building = await prisma.building.findUnique({ where: { id: buildingId } });
    if (!building) throw new ServiceError("INVALID", "The selected building does not exist.");
  }
  if (routeId) {
    const route = await prisma.collectionRoute.findUnique({ where: { id: routeId } });
    if (!route) throw new ServiceError("INVALID", "The selected route does not exist.");
    if (!route.isActive) throw new ServiceError("INVALID", "Subscribers cannot be added to an inactive route.");
  }
}

export async function createSubscriber(data: CreateSubscriberInput, actorId: string) {
  await checkPlace(data.buildingId, data.routeId);
  return prisma.$transaction(async (tx) => {
    const subscriber = await tx.subscriber.create({ data });
    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: "SUBSCRIBER_CREATED",
        entityType: "Subscriber",
        entityId: subscriber.id,
        newValue: { fullName: subscriber.fullName, isActive: subscriber.isActive },
      },
    });
    return subscriber;
  });
}

// Also used to deactivate: { isActive: false }. Records are never deleted.
export async function updateSubscriber(id: string, data: UpdateSubscriberInput, actorId: string) {
  const existing = await getSubscriber(id); // NOT_FOUND if it doesn't exist
  await checkPlace(data.buildingId ?? (data.isActive === true ? existing.buildingId : undefined), data.routeId ?? (data.isActive === true ? existing.routeId : undefined));
  return prisma.$transaction(async (tx) => {
    const subscriber = await tx.subscriber.update({ where: { id }, data });
    await tx.auditLog.create({
      data: {
        userId: actorId,
        action: data.isActive === true && !existing.isActive ? "SUBSCRIBER_REACTIVATED" : data.isActive === false && existing.isActive ? "SUBSCRIBER_DEACTIVATED" : "SUBSCRIBER_UPDATED",
        entityType: "Subscriber",
        entityId: id,
        newValue: data,
      },
    });
    return subscriber;
  });
}