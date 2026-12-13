// @vitest-environment jsdom

import { createElement } from "react";
import { renderToReadableStream } from "react-dom/server";
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import {
  cleanup,
  render,
  screen,
} from "@testing-library/react";

import Home from "@/app/page";
import SubscriberBillHistory from "@/components/features/bills/SubscriberBillHistory";
import SubscriberPaymentHistory from "@/components/features/payments/SubscriberPaymentHistory";

const homePageMocks = vi.hoisted(() => ({
  auth: vi.fn(),
  connection: vi.fn(async () => {}),
}));

vi.mock("@/auth", () => ({
  auth: homePageMocks.auth,
}));

vi.mock("next/server", () => ({
  connection: homePageMocks.connection,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  homePageMocks.auth.mockReset();
  homePageMocks.connection.mockClear();
});

function mockFetch(data: unknown, ok = true, status = ok ? 200 : 500) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok,
    status,
    json: vi.fn().mockResolvedValue(data),
  });

  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function createBill(overrides = {}) {
  return {
    id: "bill-1",
    billingMonth: "2026-11-01",
    status: "PARTIALLY_PAID" as const,
    subscriber: {
      id: "subscriber-1",
      fullName: "Jane Doe",
      address: "Main Street",
    },
    route: {
      id: "route-1",
      name: "Route A",
    },
    amperageSnapshot: "15.00",
    previousReadingSnapshot: "100",
    currentReadingSnapshot: "250",
    consumptionKwh: "150",
    ratePerKwh: "0.25",
    energyCharge: "37.50",
    fixedFee: "10.00",
    totalAmount: "47.50",
    paidAmount: "20.00",
    outstandingAmount: "27.50",
    currency: "USD",
    ...overrides,
  };
}

function createPayment() {
  return {
    id: "payment-1",
    paymentDate: "2026-11-15T12:00:00.000Z",
    receiptNumber: "RCP-2026-001",
    amount: "20.00",
    currency: "USD",
  };
}

describe("Subscriber bill history", () => {
  it("shows loading state", () => {
    mockFetch({ success: true, data: [] });

    render(createElement(SubscriberBillHistory));

    expect(screen.getByText("Loading bill history...")).toBeTruthy();
    expect(screen.getByLabelText("Bill history").getAttribute("aria-busy")).toBe("true");
  });

  it("loads and displays bills and balances", async () => {
    const fetchMock = mockFetch({
      success: true,
      data: [createBill()],
    });

    render(createElement(SubscriberBillHistory));

    expect(await screen.findByText("November 2026")).toBeTruthy();
    expect(screen.getByText("Route A")).toBeTruthy();
    expect(screen.getByText("15.00A subscription")).toBeTruthy();
    expect(screen.getByText("USD 47.50")).toBeTruthy();
    expect(screen.getByText("USD 20.00")).toBeTruthy();
    expect(screen.getByText("USD 27.50")).toBeTruthy();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/bills",
      expect.objectContaining({
        method: "GET",
        cache: "no-store",
      })
    );
  });

  it("handles unavailable routes", async () => {
    mockFetch({
      success: true,
      data: [createBill({ route: null })],
    });

    render(createElement(SubscriberBillHistory));

    expect(await screen.findByText("Route unavailable")).toBeTruthy();
  });

  it("shows empty state", async () => {
    mockFetch({ success: true, data: [] });

    render(createElement(SubscriberBillHistory));

    expect(await screen.findByText("No bills yet")).toBeTruthy();
  });

  it("displays API errors", async () => {
    mockFetch(
      {
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "Unable to access bills.",
        },
      },
      false
    );

    render(createElement(SubscriberBillHistory));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Unable to access bills.")).toBeTruthy();
  });

  it("shows an expired-session message and sign-in link for 401", async () => {
    mockFetch(
      {
        success: false,
        error: {
          code: "UNAUTHORIZED",
          message: "Unauthorized",
        },
      },
      false,
      401
    );

    render(createElement(SubscriberBillHistory));

    expect(
      await screen.findByText(
        "Your session has expired. Please sign in again."
      )
    ).toBeTruthy();

    expect(
      screen.getByRole("link", { name: "Sign in again" }).getAttribute("href")
    ).toBe("/login");

    expect(
      screen.queryByRole("button", { name: "Try again" })
    ).toBeNull();
  });

  it("shows a forbidden message without a retry button for 403", async () => {
    mockFetch(
      {
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "Forbidden",
        },
      },
      false,
      403
    );

    render(createElement(SubscriberBillHistory));

    expect(
      await screen.findByText(
        "You don't have permission to view these bills."
      )
    ).toBeTruthy();

    expect(
      screen.queryByRole("button", { name: "Try again" })
    ).toBeNull();
  });

  it("handles invalid responses", async () => {
    mockFetch({ success: true, data: null });

    render(createElement(SubscriberBillHistory));

    expect(
      await screen.findByText(
        "The server returned an invalid bills response."
      )
    ).toBeTruthy();
  });

  it("has no edit or delete actions", async () => {
    mockFetch({ success: true, data: [createBill()] });

    render(createElement(SubscriberBillHistory));

    await screen.findByText("November 2026");

    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("Subscriber payment history", () => {
  it("shows loading state", () => {
    mockFetch({ success: true, data: [] });

    render(createElement(SubscriberPaymentHistory));

    expect(screen.getByText("Loading payment history...")).toBeTruthy();
    expect(screen.getByLabelText("Payment history").getAttribute("aria-busy")).toBe("true");
  });

  it("loads and displays payments", async () => {
    const fetchMock = mockFetch({
      success: true,
      data: [createPayment()],
    });

    render(createElement(SubscriberPaymentHistory));

    expect(await screen.findByText(/Receipt:\s*RCP-2026-001/)).toBeTruthy();
    expect(screen.getByText("USD 20.00")).toBeTruthy();
    expect(screen.getByText(/November 15, 2026/)).toBeTruthy();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/payments",
      expect.objectContaining({
        method: "GET",
        cache: "no-store",
      })
    );
  });

  it("shows empty state", async () => {
    mockFetch({ success: true, data: [] });

    render(createElement(SubscriberPaymentHistory));

    expect(await screen.findByText("No payments yet")).toBeTruthy();
  });

  it("displays API errors", async () => {
    mockFetch(
      {
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "Unable to access payments.",
        },
      },
      false
    );

    render(createElement(SubscriberPaymentHistory));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Unable to access payments.")).toBeTruthy();
  });

  it("shows an expired-session message and sign-in link for 401", async () => {
    mockFetch(
      {
        success: false,
        error: {
          code: "UNAUTHORIZED",
          message: "Unauthorized",
        },
      },
      false,
      401
    );

    render(createElement(SubscriberPaymentHistory));

    expect(
      await screen.findByText(
        "Your session has expired. Please sign in again."
      )
    ).toBeTruthy();

    expect(
      screen.getByRole("link", { name: "Sign in again" }).getAttribute("href")
    ).toBe("/login");

    expect(
      screen.queryByRole("button", { name: "Try again" })
    ).toBeNull();
  });

  it("shows a forbidden message without a retry button for 403", async () => {
    mockFetch(
      {
        success: false,
        error: {
          code: "FORBIDDEN",
          message: "Forbidden",
        },
      },
      false,
      403
    );

    render(createElement(SubscriberPaymentHistory));

    expect(
      await screen.findByText(
        "You don't have permission to view these payments."
      )
    ).toBeTruthy();

    expect(
      screen.queryByRole("button", { name: "Try again" })
    ).toBeNull();
  });

  it("handles invalid responses", async () => {
    mockFetch({ success: true, data: null });

    render(createElement(SubscriberPaymentHistory));

    expect(
      await screen.findByText(
        "The server returned an invalid payments response."
      )
    ).toBeTruthy();
  });

  it("shows fallback for missing receipt numbers", async () => {
    mockFetch({
      success: true,
      data: [{ ...createPayment(), receiptNumber: "" }],
    });

    render(createElement(SubscriberPaymentHistory));

    expect(await screen.findByText(/Receipt:\s*Not available/)).toBeTruthy();
  });

  it("has no edit or delete actions", async () => {
    mockFetch({ success: true, data: [createPayment()] });

    render(createElement(SubscriberPaymentHistory));

    await screen.findByText(/Receipt:\s*RCP-2026-001/);

    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("Home page", () => {
  it("shows the Sign in button to signed-out visitors", async () => {
    homePageMocks.auth.mockResolvedValueOnce(null);

    const stream = await renderToReadableStream(
      createElement(Home)
    );

    await stream.allReady;

    const html = await new Response(stream).text();

    expect(homePageMocks.connection).toHaveBeenCalledOnce();
    expect(homePageMocks.auth).toHaveBeenCalledOnce();

    expect(html).toMatch(
      /<a\b[^>]*href="\/login"[^>]*>[\s\S]*?Sign in[\s\S]*?<\/a>/
    );
  });
});
