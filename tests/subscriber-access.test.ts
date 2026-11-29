import { expect, it, vi } from "vitest";
const { authMock, findUser } = vi.hoisted(() => ({ authMock: vi.fn(), findUser: vi.fn() }));
vi.mock("@/auth", () => ({ auth: authMock }));
vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: findUser } } }));
import { requirePermission } from "@/server/http";
import { requireRecordAccess } from "@/server/auth/guards";
it("rejects an inactive or unlinked subscriber session at the API boundary", async () => {
  authMock.mockResolvedValue({ user: { id: "s" } });
  for (const subscriberProfile of [null, { isActive: false }]) {
    findUser.mockResolvedValue({ id: "s", role: "SUBSCRIBER", isActive: true, subscriberProfile });
    await expect(requirePermission("bills:view")).rejects.toMatchObject({ status: 401 });
  }
});
it("preserves own-record access checks", () => {
  const user = { id: "s", role: "SUBSCRIBER" as const, fullName: "S" };
  expect(() => requireRecordAccess("OWN", user, { routeId: "r", ownerUserId: "other" })).toThrow();
  expect(() => requireRecordAccess("OWN", user, { routeId: "r", ownerUserId: "s" })).not.toThrow();
});
