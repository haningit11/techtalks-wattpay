import { describe, expect, it, vi } from "vitest";
import CollectorLayout from "@/app/collector/layout";
import { RoleLayout } from "@/components/auth/RoleLayout";
import { CollectorIdentityProvider } from "@/components/features/payments/CollectorIdentity";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }) }));
vi.mock("next/server", () => ({ connection: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/server/auth/actions", () => ({ logoutAction: vi.fn() }));

describe("Collector layout", () => {
  it("keeps the collector role checks and supplies the authorized identity", async () => {
    const layout = CollectorLayout({ children: "workspace" });
    expect(layout.type).toBe(RoleLayout);
    expect(layout.props.role).toBe("PAYMENT_COLLECTOR");
    const area = RoleLayout(layout.props).props.children;
    mocks.auth.mockResolvedValueOnce(null);
    await expect(area.type(area.props)).rejects.toThrow("redirect:/login");
    mocks.auth.mockResolvedValueOnce({ user: { role: "METER_READER", fullName: "Reader" } });
    await expect(area.type(area.props)).rejects.toThrow("redirect:/reader");
    mocks.auth.mockResolvedValueOnce({ user: { role: "PAYMENT_COLLECTOR", fullName: "Nadia Haddad" } });
    const authorized = await area.type(area.props);
    expect(authorized.type).toBe(CollectorIdentityProvider);
    expect(authorized.props.name).toBe("Nadia Haddad");
    expect(authorized.props.children).toBe("workspace");
  });
});
