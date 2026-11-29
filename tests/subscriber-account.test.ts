import { beforeEach, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";
const { db } = vi.hoisted(() => {
  const db = { subscriber: { findUnique: vi.fn(), updateMany: vi.fn(), create: vi.fn() }, user: { findFirst: vi.fn(), create: vi.fn() }, subscription: { create: vi.fn() }, auditLog: { create: vi.fn() }, $transaction: vi.fn() };
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  return { db };
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
import { createSubscriberAccount } from "@/server/services/subscriber-account.service";
const input = { email: " TEST@Example.com ", password: "secret" };
beforeEach(() => {
  vi.clearAllMocks();
  db.subscriber.findUnique.mockResolvedValue({ fullName: "Jane", isActive: true, userId: null });
  db.user.findFirst.mockResolvedValue(null);
  db.user.create.mockResolvedValue({ id: "user", email: "test@example.com", fullName: "Jane", role: "SUBSCRIBER" });
  db.subscriber.updateMany.mockResolvedValue({ count: 1 });
});
it("creates and links a hashed subscriber account without creating historical records", async () => {
  const result = await createSubscriberAccount("subscriber", input, "operator");
  const data = db.user.create.mock.calls[0][0].data;
  expect(data).toMatchObject({ email: "test@example.com", fullName: "Jane", role: "SUBSCRIBER" });
  expect(bcrypt.getRounds(data.passwordHash)).toBe(12);
  expect(await bcrypt.compare(input.password, data.passwordHash)).toBe(true);
  expect(result).not.toHaveProperty("passwordHash");
  expect(db.subscriber.updateMany).toHaveBeenCalledOnce();
  expect(db.auditLog.create).toHaveBeenCalledOnce();
  expect(db.subscriber.create).not.toHaveBeenCalled(); expect(db.subscription.create).not.toHaveBeenCalled();
});
it("rejects duplicate, linked and inactive accounts", async () => {
  db.user.findFirst.mockResolvedValueOnce({ id: "existing" });
  await expect(createSubscriberAccount("s", input, "o")).rejects.toMatchObject({ code: "CONFLICT" });
  db.subscriber.findUnique.mockResolvedValueOnce({ isActive: true, userId: "existing" });
  await expect(createSubscriberAccount("s", input, "o")).rejects.toMatchObject({ code: "CONFLICT" });
  db.subscriber.findUnique.mockResolvedValueOnce({ isActive: false, userId: null });
  await expect(createSubscriberAccount("s", input, "o")).rejects.toMatchObject({ code: "INVALID" });
  expect(db.user.create).not.toHaveBeenCalled();
});
it("propagates transaction failures and rejects client-owned fields", async () => {
  db.auditLog.create.mockRejectedValueOnce(new Error("audit failed"));
  await expect(createSubscriberAccount("s", input, "o")).rejects.toThrow("audit failed");
  await expect(createSubscriberAccount("s", { ...input, role: "OPERATOR" }, "o")).rejects.toThrow();
});
