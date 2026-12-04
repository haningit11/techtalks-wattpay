import { createElement } from "react";
import { renderToReadableStream, renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import AdminPage from "@/app/admin/page";
import AdminShell from "@/components/layout/AdminShell";
import { DashboardView } from "@/components/features/dashboard/CollectionDashboard";
import { createDashboardController } from "@/components/features/dashboard/dashboard-client";

vi.mock("next/navigation", () => ({ usePathname: () => "/admin" }));
vi.mock("@/server/auth/actions", () => ({ logoutAction: vi.fn() }));
const connectionMock = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("next/server", () => ({ connection: connectionMock }));

const empty = { billingMonth: "2026-12-01", billCounts: { total: 0, UNPAID: 0, PARTIALLY_PAID: 0, PAID: 0 }, billedByCurrency: [], collectedByCurrency: [], outstandingByCurrency: [], unresolvedFlaggedReadings: 0 };
const data = { ...empty, billCounts: { total: 2, UNPAID: 1, PARTIALLY_PAID: 0, PAID: 1 }, billedByCurrency: [{ currency: "USD", amount: "100.00" }], collectedByCurrency: [{ currency: "LBP", amount: "9000000000000000.50" }], outstandingByCurrency: [{ currency: "USD", amount: "60.00" }], unresolvedFlaggedReadings: 1 };
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const success = (value: unknown) => response({ success: true, data: value });
const view = (state: ReturnType<ReturnType<typeof createDashboardController>["getState"]>) => renderToStaticMarkup(createElement(DashboardView, { state, onMonthChange: vi.fn(), onRetry: vi.fn() }));

describe("operator dashboard integration", () => {
  it("renders the collection dashboard without navigation cards", async () => {
    const stream = await renderToReadableStream(createElement(AdminPage));
    await stream.allReady;
    const html = await new Response(stream).text();
    expect(html.match(/<main(?:\s|>)/g)).toHaveLength(1);
    expect(html).not.toContain("Admin dashboard");
    expect(html).toMatch(/<h1\b[^>]*>Collection dashboard<\/h1>/);
    for (const label of ["R1", "R2", "R3", "wp-card-interactive"]) expect(html).not.toContain(label);
    expect(html.match(/Collection dashboard/g)).toHaveLength(1);
    expect(html).toContain('type="month"');
    expect(connectionMock).toHaveBeenCalled();
    const shell = renderToStaticMarkup(createElement(AdminShell, { fullName: "Operator" } as Parameters<typeof AdminShell>[0], createElement("div", null, "Page content")));
    for (const href of ["/admin", "/admin/subscribers", "/admin/routes", "/admin/readings", "/admin/tariffs", "/admin/bills"]) expect(shell).toContain(`href="${href}"`);
  });
  it("selects the UTC month after the request boundary resolves", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-31T23:59:59.000Z"));
      let resolveConnection!: () => void;
      connectionMock.mockImplementationOnce(() => new Promise<void>((resolve) => { resolveConnection = resolve; }));
      const stream = await renderToReadableStream(createElement(AdminPage));
      expect(connectionMock).toHaveBeenCalled();
      vi.setSystemTime(new Date("2027-01-01T00:00:00.000Z"));
      resolveConnection();
      await stream.allReady;
      const html = await new Response(stream).text();
      expect(html).toContain('value="2027-01"');
    } finally {
      vi.useRealTimers();
    }
  });
  it("accepts valid month changes from the selector", () => {
    const change = vi.fn();
    const state = createDashboardController("2026-12").getState();
    const dashboard = DashboardView({ state, onMonthChange: change, onRetry: vi.fn() });
    const selector = dashboard.props.children[0].props.children[1];
    selector.props.onChange({ target: { value: "2027-01" } });
    selector.props.onChange({ target: { value: "2027-13" } });
    expect(change).toHaveBeenCalledOnce();
    expect(change).toHaveBeenCalledWith("2027-01");
  });
  it("requests the selected month and renders actual currency-separated results", async () => {
    const fetcher = vi.fn().mockResolvedValue(success(data));
    const controller = createDashboardController("2026-12", fetcher);
    expect(view(controller.getState())).toContain("Loading collection summary");
    await controller.load("2026-12");
    expect(fetcher).toHaveBeenCalledWith("/api/dashboard?billingMonth=2026-12-01", expect.objectContaining({ signal: expect.any(AbortSignal) }));
    const html = view(controller.getState());
    for (const text of [
      "Total billed",
      "Payments received during this month",
      "Outstanding balance",
      "USD 100.00",
      "USD 60.00",
      "LBP 9000000000000000.50"
    ]) {
      expect(html).toContain(text);
    }
  });
  it("loads new months and retries errors", async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(success(data)).mockResolvedValueOnce(response({}, 503)).mockResolvedValueOnce(success({ ...empty, billingMonth: "2027-01-01" }));
    const controller = createDashboardController("2026-12", fetcher);
    await controller.load("2026-12");
    const pending = controller.load("2027-01");
    expect(view(controller.getState())).toContain("Loading billing statuses");
    await pending;
    expect(view(controller.getState())).toContain("Retry");
    await controller.load(controller.getState().month);
    expect(fetcher).toHaveBeenLastCalledWith("/api/dashboard?billingMonth=2027-01-01", expect.anything());
    const html = view(controller.getState());
    expect(html).toContain("No dashboard activity for this month");
    expect(html).toContain("No bills for this month");
    expect(html).toContain("No unresolved flagged readings");
  });
  it("rejects malformed or mismatched responses", async () => {
    for (const value of [{ success: true, data: { ...empty, billedByCurrency: [{ currency: "USD", amount: 1 }] } }, { success: true, data: { ...empty, billingMonth: "2026-11-01" } }, null]) {
      const controller = createDashboardController("2026-12", vi.fn().mockResolvedValue(response(value)));
      await controller.load("2026-12");
      expect(controller.getState().status).toBe("error");
    }
  });
  it.each([
    ["success", () => success(data)],
    ["error", () => response({}, 503)],
  ])("stops an outstanding request and ignores its late %s response", async (_result, makeResponse) => {
    let resolveRequest!: (response: Response) => void;
    let signal!: AbortSignal;
    const fetcher = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      signal = init!.signal as AbortSignal;
      return new Promise<Response>((resolve) => { resolveRequest = resolve; });
    });
    const controller = createDashboardController("2026-12", fetcher);
    const listener = vi.fn();
    controller.subscribe(listener);
    const pending = controller.load("2026-12");
    expect(signal.aborted).toBe(false);
    expect(listener).toHaveBeenCalledOnce();
    const stateBeforeStop = controller.getState();
    controller.stop();
    expect(signal.aborted).toBe(true);
    resolveRequest(makeResponse());
    await pending;
    expect(controller.getState()).toBe(stateBeforeStop);
    expect(controller.getState()).toEqual({ month: "2026-12", status: "loading" });
    expect(listener).toHaveBeenCalledOnce();
  });
  it("ignores outdated responses even if abort is ignored", async () => {
    let resolveOld!: (response: Response) => void;
    const fetcher = vi.fn().mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveOld = resolve; })).mockResolvedValueOnce(success({ ...empty, billingMonth: "2027-01-01" }));
    const controller = createDashboardController("2026-12", fetcher);
    const old = controller.load("2026-12");
    await controller.load("2027-01");
    resolveOld(success(data));
    await old;
    expect(controller.getState()).toMatchObject({ status: "ready", month: "2027-01", data: { billingMonth: "2027-01-01" } });
    expect(fetcher.mock.calls[0][1].signal.aborted).toBe(true);
  });
});
