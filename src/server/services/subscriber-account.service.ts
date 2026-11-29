import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { loginSchema } from "@/server/auth/credentials";
import { ServiceError } from "./service-error";

export const subscriberAccountSchema = z.strictObject(loginSchema.shape);

export async function createSubscriberAccount(id: string, input: unknown, actorId: string) {
  const { email, password } = subscriberAccountSchema.parse(input);
  const passwordHash = await bcrypt.hash(password, 12);
  return prisma.$transaction(async (tx) => {
    const subscriber = await tx.subscriber.findUnique({ where: { id }, select: { fullName: true, isActive: true, userId: true } });
    if (!subscriber) throw new ServiceError("NOT_FOUND", "Subscriber not found.");
    if (!subscriber.isActive) throw new ServiceError("INVALID", "Subscriber must be active.");
    if (subscriber.userId) throw new ServiceError("CONFLICT", "Subscriber already has an account.");
    if (await tx.user.findFirst({ where: { email: { equals: email, mode: "insensitive" } }, select: { id: true } })) throw new ServiceError("CONFLICT", "This email is already in use.");
    const user = await tx.user.create({ data: { fullName: subscriber.fullName, email, passwordHash, role: "SUBSCRIBER" }, select: { id: true, email: true, fullName: true, role: true } });
    const linked = await tx.subscriber.updateMany({ where: { id, userId: null, isActive: true }, data: { userId: user.id } });
    if (linked.count !== 1) throw new ServiceError("CONFLICT", "Subscriber is inactive or already has an account.");
    await tx.auditLog.create({ data: { userId: actorId, action: "SUBSCRIBER_ACCOUNT_CREATED", entityType: "Subscriber", entityId: id, newValue: { userId: user.id, email: user.email } } });
    return user;
  });
}
