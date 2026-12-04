import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import CollectionSummary from "@/components/features/dashboard/CollectionSummary";
import BillingStatusChart from "@/components/features/dashboard/BillingStatusChart";
import OutstandingBalances from "@/components/features/dashboard/OutstandingBalances";
import FlaggedReadingSummary from "@/components/features/dashboard/FlaggedReadingSummary";

const summaries = [
  { currency: "USD", totalBilled: "100.00", totalCollected: "40.00", outstandingBalance: "60.00" },
  { currency: "LBP", totalBilled: "9000000000000000.50", totalCollected: "0.00", outstandingBalance: "9000000000000000.50" },
];

describe("collection dashboard presentation", () => {
  it("shows each financial metric separately for each currency without converting decimal strings", () => {
    const html = renderToStaticMarkup(createElement(CollectionSummary, { data: summaries }));
    for (const text of ["Total billed", "Payments received during this month", "Outstanding balance", "USD 100.00", "USD 40.00", "USD 60.00", "LBP 9000000000000000.50"]) expect(html).toContain(text);
    expect(html.match(/Total billed/g)).toHaveLength(2);
  });

  it("renders all bill statuses, counts and proportional accessible bars", () => {
    const html = renderToStaticMarkup(createElement(BillingStatusChart, { counts: { UNPAID: 1, PARTIALLY_PAID: 1, PAID: 2 } }));
    for (const text of ["Unpaid: 1 of 4 bills", "Partially paid: 1 of 4 bills", "Paid: 2 of 4 bills", "width:25%", "width:50%", 'role="progressbar"']) expect(html).toContain(text);
  });

  it("shows a zero bill state and zero-width bars without invalid values", () => {
    const html = renderToStaticMarkup(createElement(BillingStatusChart, { counts: { UNPAID: 0, PARTIALLY_PAID: 0, PAID: 0 } }));
    expect(html).toContain("No bills for this month");
    expect(html.match(/width:0%/g)).toHaveLength(3);
    expect(html).not.toMatch(/NaN|Infinity/);
  });

  it("renders outstanding balances independently and preserves precise amounts", () => {
    const html = renderToStaticMarkup(createElement(OutstandingBalances, { balances: [{ currency: "USD", amount: "60.00" }, { currency: "LBP", amount: "9000000000000000.50" }] }));
    expect(html).toContain("USD 60.00");
    expect(html).toContain("LBP 9000000000000000.50");
  });

  it("distinguishes unresolved readings from a neutral zero state and offers an optional link", () => {
    const warning = renderToStaticMarkup(createElement(FlaggedReadingSummary, { count: 2, showReadingsLink: true }));
    expect(warning).toContain("2 unresolved flagged readings");
    expect(warning).toContain('role="alert"');
    expect(warning).toContain('href="/admin/readings"');
    const zero = renderToStaticMarkup(createElement(FlaggedReadingSummary, { count: 0 }));
    expect(zero).toContain("No unresolved flagged readings");
    expect(zero).not.toContain('role="alert"');
    expect(zero).not.toContain('href="/admin/readings"');
  });

  it("renders loading and empty states without stale financial data", () => {
    expect(renderToStaticMarkup(createElement(CollectionSummary, { data: [], loading: false }))).toContain("No collection summary");
    expect(renderToStaticMarkup(createElement(OutstandingBalances, { balances: [] }))).toContain("No outstanding balances");
    const cases = [
      renderToStaticMarkup(createElement(CollectionSummary, { data: summaries, loading: true })),
      renderToStaticMarkup(createElement(BillingStatusChart, { counts: { UNPAID: 1, PARTIALLY_PAID: 0, PAID: 0 }, loading: true })),
      renderToStaticMarkup(createElement(OutstandingBalances, { balances: [{ currency: "USD", amount: "60.00" }], loading: true })),
      renderToStaticMarkup(createElement(FlaggedReadingSummary, { count: 2, loading: true })),
    ];
    for (const html of cases) { expect(html).toContain('role="status"'); expect(html).toContain("Loading"); }
    expect(cases[0]).not.toContain("100.00");
    expect(cases[2]).not.toContain("60.00");
    expect(cases[3]).not.toContain("2 unresolved");
  });
});

// Database fixtures implement the queried filters so month and status boundaries are exercised.
import { beforeEach, vi } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { getDashboard } from "@/server/services/dashboard.service";
import { GET } from "@/app/api/dashboard/route";

const db = vi.hoisted(() => ({ bill: { findMany: vi.fn() }, payment: { groupBy: vi.fn() }, meterReading: { count: vi.fn() }, user: { findUnique: vi.fn() } }));
const authMock = vi.hoisted(() => vi.fn());
const connectionMock = vi.hoisted(() => vi.fn());
vi.mock("next/server", async (importOriginal) => ({ ...await importOriginal<typeof import("next/server")>(), connection: connectionMock }));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/auth", () => ({ auth: authMock }));
const operator = { id: "operator", role: "OPERATOR" as const };
const decimal = (value: string) => new Prisma.Decimal(value);
const start = new Date("2026-12-01T00:00:00.000Z");
const end = new Date("2027-01-01T00:00:00.000Z");
const request = (query: string) => new Request(`http://localhost/api/dashboard${query}`);

beforeEach(() => {
  vi.resetAllMocks();
  authMock.mockResolvedValue({ user: operator });
  db.user.findUnique.mockResolvedValue({ ...operator, isActive: true, subscriberProfile: null });
  db.bill.findMany.mockResolvedValue([]);
  db.payment.groupBy.mockResolvedValue([]);
  db.meterReading.count.mockResolvedValue(0);
});

describe("dashboard service", () => {
  it("calculates separate totals and clamps each bill before summing, using all its payments", async () => {
    db.bill.findMany.mockResolvedValue([
      { status: "UNPAID", currency: "USD", totalAmount: decimal("100.10"), payments: [{ currency: "USD", amount: decimal("0.03") }, { currency: "USD", amount: decimal("0.02") }] },
      { status: "PARTIALLY_PAID", currency: "USD", totalAmount: decimal("10.00"), payments: [{ currency: "USD", amount: decimal("15.00") }] },
      { status: "PAID", currency: "LBP", totalAmount: decimal("9999999999.99"), payments: [{ currency: "LBP", amount: decimal("9999999999.99") }] },
    ]);
    db.payment.groupBy.mockResolvedValue([{ currency: "USD", _sum: { amount: decimal("0.10").plus("0.20") } }, { currency: "LBP", _sum: { amount: decimal("30.00") } }]);
    db.meterReading.count.mockResolvedValue(2);
    const result = await getDashboard(operator, start);
    expect(result).toEqual({ billingMonth: "2026-12-01", billCounts: { total: 3, UNPAID: 1, PARTIALLY_PAID: 1, PAID: 1 }, billedByCurrency: [{ currency: "LBP", amount: "9999999999.99" }, { currency: "USD", amount: "110.10" }], collectedByCurrency: [{ currency: "LBP", amount: "30.00" }, { currency: "USD", amount: "0.30" }], outstandingByCurrency: [{ currency: "LBP", amount: "0.00" }, { currency: "USD", amount: "100.05" }], unresolvedFlaggedReadings: 2 });
    expect(db.bill.findMany).toHaveBeenCalledWith({ where: { billingMonth: { gte: start, lt: end } }, select: { status: true, currency: true, totalAmount: true, payments: { select: { amount: true, currency: true } } } });
    expect(db.payment.groupBy).toHaveBeenCalledWith({ by: ["currency"], where: { paymentDate: { gte: start, lt: end } }, _sum: { amount: true } });
    expect(db.meterReading.count).toHaveBeenCalledWith({ where: { billingMonth: { gte: start, lt: end }, status: "FLAGGED" } });
  });

  it("returns zero counts and empty arrays for an empty month", async () => {
    expect(await getDashboard(operator, start)).toEqual({ billingMonth: "2026-12-01", billCounts: { total: 0, UNPAID: 0, PARTIALLY_PAID: 0, PAID: 0 }, billedByCurrency: [], collectedByCurrency: [], outstandingByCurrency: [], unresolvedFlaggedReadings: 0 });
  });

  it("refuses to subtract a payment in a different currency", async () => {
    db.bill.findMany.mockResolvedValue([{ status: "UNPAID", currency: "USD", totalAmount: decimal("1.00"), payments: [{ currency: "LBP", amount: decimal("1.00") }] }]);
    await expect(getDashboard(operator, start)).rejects.toThrow("Payment currency");
  });

  it("enforces service authorization before accessing metrics", async () => {
    await expect(getDashboard(null, start)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    await expect(getDashboard({ id: "reader", role: "METER_READER" }, start)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(db.bill.findMany).not.toHaveBeenCalled();
  });
});

describe("dashboard API", () => {
  it("waits for a request before authenticating", async () => {
    let resolveConnection!: () => void;
    connectionMock.mockImplementationOnce(() => new Promise<void>((resolve) => { resolveConnection = resolve; }));
    const pending = GET(request("?billingMonth=2026-12-01"));
    expect(authMock).not.toHaveBeenCalled();
    resolveConnection();
    expect((await pending).status).toBe(200);
    expect(authMock).toHaveBeenCalledOnce();
  });
  it("returns the standard success response for a valid month", async () => {
    const response = await GET(request("?billingMonth=2026-12-01"));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true, data: { billingMonth: "2026-12-01", billCounts: { total: 0 } } });
  });
  it.each(["", "?billingMonth=2026-02-30", "?billingMonth=2026-02-02", "?billingMonth=2026-13-01", "?billingMonth=2026-2-01", "?billingMonth=0000-01-01", "?billingMonth=2026-01-01&billingMonth=2026-02-01"])("rejects invalid month %s", async (query) => {
    const response = await GET(request(query));
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe("VALIDATION_ERROR");
    expect(db.bill.findMany).not.toHaveBeenCalled();
  });
  it.each(["METER_READER", "PAYMENT_COLLECTOR", "SUBSCRIBER"])("rejects %s", async (role) => {
    db.user.findUnique.mockResolvedValue({ id: "other", role, isActive: true, subscriberProfile: { isActive: true } });
    expect((await GET(request("?billingMonth=2026-12-01"))).status).toBe(403);
    expect(db.bill.findMany).not.toHaveBeenCalled();
  });
  it("rejects unauthenticated requests", async () => {
    authMock.mockResolvedValue(null);
    expect((await GET(request("?billingMonth=2026-12-01"))).status).toBe(401);
    expect(db.bill.findMany).not.toHaveBeenCalled();
  });
  it("hides database failures", async () => {
    db.bill.findMany.mockRejectedValue(new Error("private database details"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await GET(request("?billingMonth=2026-12-01"));
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ success: false, error: { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." } });
    } finally { log.mockRestore(); }
  });
});

describe("dashboard month boundaries", () => {
  it("filters payments by payment date and counts only flagged readings within the UTC month", async () => {
    const payments = [
      { date: new Date("2026-11-30T23:59:59.999Z"), currency: "USD", amount: decimal("80.00") },
      { date: new Date("2026-12-01T00:00:00.000Z"), currency: "USD", amount: decimal("0.10") },
      { date: new Date("2026-12-31T23:59:59.999Z"), currency: "USD", amount: decimal("0.20") },
      { date: new Date("2027-01-01T00:00:00.000Z"), currency: "USD", amount: decimal("90.00") },
    ];
    const readings = [{ date: start, status: "FLAGGED" }, { date: start, status: "RESOLVED" }, { date: end, status: "FLAGGED" }];
    db.payment.groupBy.mockImplementation(async ({ where }) => {
      const selected = payments.filter((p) => p.date >= where.paymentDate.gte && p.date < where.paymentDate.lt);
      return [{ currency: "USD", _sum: { amount: selected.reduce((sum, p) => sum.plus(p.amount), decimal("0")) } }];
    });
    db.meterReading.count.mockImplementation(async ({ where }) => readings.filter((r) => r.date >= where.billingMonth.gte && r.date < where.billingMonth.lt && r.status === where.status).length);
    const result = await getDashboard(operator, start);
    expect(result.collectedByCurrency).toEqual([{ currency: "USD", amount: "0.30" }]);
    expect(result.unresolvedFlaggedReadings).toBe(1);
  });
});
