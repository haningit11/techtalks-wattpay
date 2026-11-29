import bcrypt from "bcryptjs";
import { Prisma } from "@/generated/prisma/client";
import { UserRole } from "@/generated/prisma/enums";
import { prisma } from "@/lib/prisma";
import { subscriberOnboardingSchema } from "@/lib/validators/subscriber-onboarding.schema";
import { requireRole, type SessionUser } from "@/server/auth/guards";
import { ServiceError } from "./service-error";
import { createSubscriptionInTransaction } from "./subscription.service";

export async function onboardSubscriber(actor: SessionUser, input: unknown) {
  requireRole(actor, "setup:manage");
  const { fullName, phoneNumber, address, buildingId, routeId, amperage, startDate, email, password } = subscriberOnboardingSchema.parse(input);
  const passwordHash = await bcrypt.hash(password, 12);

  return prisma.$transaction(async (tx) => {
    const building = await tx.building.findUnique({ where: { id: buildingId }, select: { id: true } });
    if (!building) throw new ServiceError("INVALID", "The selected building does not exist.");
    const route = await tx.collectionRoute.findUnique({ where: { id: routeId }, select: { id: true, isActive: true } });
    if (!route) throw new ServiceError("INVALID", "The selected route does not exist.");
    if (!route.isActive) throw new ServiceError("INVALID", "Subscribers cannot be added to an inactive route.");
    const existing = await tx.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } });
    if (existing) throw new ServiceError("CONFLICT", "This email is already in use.");

    const subscriber = await tx.subscriber.create({ data: { fullName, phoneNumber, address, buildingId, routeId } });
    const user = await tx.user.create({
      data: { fullName, email, passwordHash, role: UserRole.SUBSCRIBER },
      select: { id: true, email: true, role: true },
    });
    const linkedSubscriber = await tx.subscriber.update({ where: { id: subscriber.id }, data: { userId: user.id } });
    const subscription = await createSubscriptionInTransaction(actor, {
      subscriberId: subscriber.id,
      amperage: amperage.toString(),
      startDate: startDate.toISOString().slice(0, 10),
    }, tx);
    await tx.auditLog.create({ data: {
      userId: actor.id,
      action: "SUBSCRIBER_CREATED",
      entityType: "Subscriber",
      entityId: subscriber.id,
      newValue: { fullName: subscriber.fullName, isActive: subscriber.isActive },
    } });
    return { subscriber: linkedSubscriber, subscription, user };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
}
