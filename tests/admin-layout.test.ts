import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import AdminLayout from "@/app/admin/layout";
import AdminPage from "@/app/admin/page";
import { RoleLayout } from "@/components/auth/RoleLayout";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { AdminNavigation } from "@/components/layout/AdminSidebar";
import AdminShell from "@/components/layout/AdminShell";

const mocks = vi.hoisted(() => ({ auth: vi.fn(), redirect: vi.fn((path: string) => { throw new Error(`redirect:${path}`); }) }));
vi.mock("next/server", () => ({ connection: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => "/admin", redirect: mocks.redirect }));
vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/server/auth/actions", () => ({ logoutAction: vi.fn() }));

const routes = ["/admin", "/admin/subscribers", "/admin/routes", "/admin/readings", "/admin/tariffs", "/admin/bills"];

describe("admin shell", () => {
  it("links to each implemented admin page and highlights the current route", () => {
    for (const route of routes) {
      const html = renderToStaticMarkup(createElement(AdminNavigation, { pathname: route }));
      for (const href of routes) expect(html).toContain(`href="${href}"`);
      expect(html).toMatch(new RegExp(`href="${route}"[^>]*aria-current="page"|aria-current="page"[^>]*href="${route}"`));
      expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    }
    expect(renderToStaticMarkup(createElement(AdminNavigation, { pathname: "/admin/tariffs/123" }))).toContain('aria-current="page"');
  });

  it("removes the old navigation cards from the landing page", () => {
    const html = renderToStaticMarkup(createElement(AdminPage));
    expect(html).toContain("Loading collection dashboard");
    for (const label of ["R1", "R2", "R3", "wp-card-interactive"]) expect(html).not.toContain(label);
  });

  it("retains the operator role boundary around the shell and its children", () => {
    const layout = AdminLayout({ children: "page content" });
    expect(layout.type).toBe(RoleLayout);
    expect(layout.props.role).toBe("OPERATOR");
    expect(layout.props.children).toBe("page content");
    expect(layout.props.renderAuthorized({ fullName: "Test Operator" }, "page content").type).toBe(AdminShell);
  });

  it("protects the admin shell and displays the signed-in operator once", async () => {
    const layout = AdminLayout({ children: "page content" });
    const area = RoleLayout(layout.props).props.children;
    mocks.auth.mockResolvedValueOnce(null);
    await expect(area.type(area.props)).rejects.toThrow("redirect:/login");
    mocks.auth.mockResolvedValueOnce({ user: { role: "METER_READER", fullName: "Reader" } });
    await expect(area.type(area.props)).rejects.toThrow("redirect:/reader");
    mocks.auth.mockResolvedValueOnce({ user: { role: "OPERATOR", fullName: "Nadia Haddad" } });
    const authorized = await area.type(area.props);
    const html = renderToStaticMarkup(authorized);
    expect(html).toContain("Nadia Haddad");
    expect(html).toContain("Operator");
    expect(html).not.toContain("Signed in as");
    expect(html.match(/Log out/g)).toHaveLength(1);
    expect(html).toContain("page content");
  });
  it("keeps the existing logout control available", () => {
    expect(renderToStaticMarkup(createElement(LogoutButton))).toContain("Log out");
  });

  it("provides a collapsible mobile menu and closes it after selection", () => {
    const html = renderToStaticMarkup(AdminShell({ children: "page content", fullName: "Nadia Haddad" }));
    expect(html).toContain("Admin menu");
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-controls="admin-sidebar-content"');
    expect(html).toContain("Nadia Haddad");
    expect(html.match(/Log out/g)).toHaveLength(1);
    const close = vi.fn();
    const nav = AdminNavigation({ pathname: "/admin", onNavigate: close });
    const links = nav.props.children as ReactElement<{ onClick: () => void }>[];
    links[0].props.onClick();
    expect(close).toHaveBeenCalledOnce();
  });
});
