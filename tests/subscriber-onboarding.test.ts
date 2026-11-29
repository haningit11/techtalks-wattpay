import { beforeEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcryptjs";

const { db, tx, authMock, state } = vi.hoisted(() => {
  const state = { committed: [] as string[], pending: [] as string[] };
  const tx = {
    building: { findUnique: vi.fn() }, collectionRoute: { findUnique: vi.fn() },
    user: { findFirst: vi.fn(), create: vi.fn() },
    subscriber: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
    subscription: { findFirst: vi.fn(), create: vi.fn() }, tariff: { findFirst: vi.fn() },
    auditLog: { create: vi.fn() }, $queryRaw: vi.fn(),
  };
  const db = { user: { findUnique: vi.fn() }, $transaction: vi.fn() };
  return { db, tx, authMock: vi.fn(), state };
});
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/auth", () => ({ auth: authMock }));

import { POST } from "@/app/api/subscribers/onboard/route";
import { onboardSubscriber } from "@/server/services/subscriber-onboarding.service";
import { subscriberOnboardingSchema } from "@/lib/validators/subscriber-onboarding.schema";

const id = "55555555-5555-4555-8555-555555555555";
const userId = "66666666-6666-4666-8666-666666666666";
const actor = { id: "11111111-1111-4111-8111-111111111111", role: "OPERATOR" as const, fullName: "Operator" };
const input = { fullName: " Jane ", phoneNumber: "123", address: "Main", buildingId: "33333333-3333-4333-8333-333333333333", routeId: "44444444-4444-4444-8444-444444444444", amperage: "15.00", startDate: "2026-01-15", email: " Jane@Example.COM ", password: "initial-password" };
const subscriber = { id, fullName: "Jane", phoneNumber: "123", address: "Main", buildingId: input.buildingId, routeId: input.routeId, userId: null, isActive: true };
const request = (data: unknown = input) => new Request("http://localhost/api/subscribers/onboard", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });

beforeEach(() => {
  vi.resetAllMocks(); state.committed = []; state.pending = [];
  db.$transaction.mockImplementation(async (fn) => { state.pending = []; const result = await fn(tx); state.committed = [...state.pending]; return result; });
  tx.building.findUnique.mockResolvedValue({ id: input.buildingId });
  tx.collectionRoute.findUnique.mockResolvedValue({ id: input.routeId, isActive: true });
  tx.user.findFirst.mockResolvedValue(null);
  tx.subscriber.create.mockImplementation(async () => { state.pending.push("subscriber"); return subscriber; });
  tx.user.create.mockImplementation(async () => { state.pending.push("user"); return { id: userId, email: "jane@example.com", role: "SUBSCRIBER" }; });
  tx.subscriber.update.mockImplementation(async () => { state.pending.push("link"); return { ...subscriber, userId }; });
  tx.$queryRaw.mockResolvedValue([{ id }]);
  tx.subscriber.findUnique.mockResolvedValue({ id, isActive: true });
  tx.subscription.findFirst.mockResolvedValue(null);
  tx.tariff.findFirst.mockResolvedValue({ id: "tariff" });
  tx.subscription.create.mockImplementation(async ({ data }) => { state.pending.push("subscription"); return { id: "subscription", ...data }; });
  tx.auditLog.create.mockImplementation(async () => { state.pending.push("audit"); return {}; });
  authMock.mockResolvedValue({ user: actor });
  db.user.findUnique.mockResolvedValue({ id: actor.id, role: actor.role, isActive: true });
});

describe("transactional subscriber onboarding", () => {
  it("creates and links all records with a cost-12 bcrypt hash and an audit in one transaction", async () => {
    const result = await onboardSubscriber(actor, input);
    expect(db.$transaction).toHaveBeenCalledTimes(1);
    expect(state.committed).toEqual(["subscriber", "user", "link", "subscription", "audit"]);
    const call = tx.user.create.mock.calls[0][0];
    expect(call.data).toMatchObject({ fullName: "Jane", email: "jane@example.com", role: "SUBSCRIBER" });
    expect(call.select).toEqual({ id: true, email: true, role: true });
    expect(call.data.passwordHash).toMatch(/^\$2[aby]\$12\$/);
    expect(await bcrypt.compare(input.password, call.data.passwordHash)).toBe(true);
    expect(JSON.stringify(result)).not.toContain(input.password);
    expect(JSON.stringify(result)).not.toContain(call.data.passwordHash);
    expect(tx.subscriber.update).toHaveBeenCalledWith({ where: { id }, data: { userId } });
    expect(tx.$queryRaw).toHaveBeenCalledTimes(1);
    expect(tx.subscription.findFirst).toHaveBeenCalled(); expect(tx.tariff.findFirst).toHaveBeenCalled();
    expect(tx.subscription.create.mock.calls[0][0].data).toMatchObject({ subscriberId: id, status: "ACTIVE" });
    expect(tx.auditLog.create.mock.calls[0][0].data).toMatchObject({ userId: actor.id, action: "SUBSCRIBER_CREATED", entityId: id });
    expect(JSON.stringify(tx.auditLog.create.mock.calls)).not.toContain(input.password);
    expect(tx).not.toHaveProperty("$transaction");
  });
  it("returns a safe 201 response", async () => {
    const response = await POST(request()); const body = await response.json();
    expect(response.status).toBe(201); expect(body.data.user).toEqual({ id: userId, email: "jane@example.com", role: "SUBSCRIBER" });
    expect(JSON.stringify(body)).not.toContain("password");
  });
  it("returns conflict for duplicate email and unique-race errors", async () => {
    tx.user.findFirst.mockResolvedValue({ id: userId });
    expect((await POST(request())).status).toBe(409); expect(state.committed).toEqual([]); expect(tx.subscriber.create).not.toHaveBeenCalled();
    tx.user.findFirst.mockResolvedValue(null); tx.user.create.mockRejectedValue({ code: "P2002" });
    expect((await POST(request())).status).toBe(409); expect(state.committed).toEqual([]);
  });
  it.each([["building", "missing building"], ["route", "missing route"], ["inactive", "inactive route"], ["tariff", "missing tariff"], ["conflict", "active subscription"]])("rejects %s and rolls back mock writes", async (failure) => {
    if (failure === "building") tx.building.findUnique.mockResolvedValue(null);
    if (failure === "route") tx.collectionRoute.findUnique.mockResolvedValue(null);
    if (failure === "inactive") tx.collectionRoute.findUnique.mockResolvedValue({ isActive: false });
    if (failure === "tariff") tx.tariff.findFirst.mockResolvedValue(null);
    if (failure === "conflict") tx.subscription.findFirst.mockResolvedValue({ id: "existing" });
    const response = await POST(request());
    expect(response.status).toBe(failure === "conflict" ? 409 : 400);
    expect(state.committed).toEqual([]); expect(tx.auditLog.create).not.toHaveBeenCalled();
  });
  it("rolls back mocked writes when subscription creation fails and hides database errors", async () => {
    tx.subscription.create.mockRejectedValue(new Error("secret database detail"));
    const response = await POST(request());
    expect(response.status).toBe(500); expect(JSON.stringify(await response.json())).not.toContain("secret database detail");
    expect(state.pending).toEqual(["subscriber", "user", "link"]); expect(state.committed).toEqual([]);
  });
  it("rejects unauthorized requests before opening a transaction", async () => {
    authMock.mockResolvedValueOnce(null);
    expect((await POST(request())).status).toBe(401);
    db.user.findUnique.mockResolvedValueOnce({ id: actor.id, role: "METER_READER", isActive: true });
    expect((await POST(request())).status).toBe(403);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it.each([{ confirmPassword: "initial-password" }, { role: "OPERATOR" }, { userId }, { passwordHash: "hash" }, { extra: true }])("rejects extra fields %j", async (extra) => {
    expect((await POST(request({ ...input, ...extra }))).status).toBe(400);
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it("reuses customer, subscription and login validation", () => {
    for (const invalid of [{ fullName: " " }, { phoneNumber: "1".repeat(31) }, { amperage: "0" }, { startDate: "2026-02-30" }, { email: "invalid" }, { password: "" }, { password: "x".repeat(129) }]) expect(subscriberOnboardingSchema.safeParse({ ...input, ...invalid }).success).toBe(false);
  });
});
