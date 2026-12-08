/* @vitest-environment jsdom */

import { createElement } from "react";
import type { FormEventHandler } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import CollectorPage from "@/app/collector/page";
import BillSelection from "@/components/features/payments/BillSelection";
import PaymentForm from "@/components/features/payments/PaymentForm";
import PaymentHistory from "@/components/features/payments/PaymentHistory";
import ReceiptDetails from "@/components/features/payments/ReceiptDetails";

import type { CollectorBill } from "@/components/features/payments/BillSelection";
import type { PaymentHistoryRecord } from "@/components/features/payments/PaymentHistory";

vi.mock("@/styles/collector.css", () => ({}));
vi.mock("@/server/auth/actions", () => ({ logoutAction: vi.fn() }));

const formatMoney = (
  amount: string | number,
  currency: string
) => `${currency} ${Number(amount).toFixed(2)}`;

const formatDate = (date: string) => `Formatted: ${date}`;

const sampleBills: CollectorBill[] = [
  {
    id: "bill-1",
    billingMonth: "2026-03",
    subscriberName: "Subscriber One",
    routeName: "Route A",
    totalAmount: "100.00",
    paidAmount: "25.00",
    outstandingAmount: "75.00",
    currency: "USD",
    status: "PARTIALLY_PAID",
  },
  {
    id: "bill-2",
    billingMonth: "2026-02",
    subscriberName: "Subscriber Two",
    routeName: "Route A",
    totalAmount: "150.00",
    paidAmount: "0.00",
    outstandingAmount: "150.00",
    currency: "USD",
    status: "UNPAID",
  },
  {
    id: "bill-3",
    billingMonth: "2026-01",
    subscriberName: "Subscriber Three",
    routeName: "Route B",
    totalAmount: "80.00",
    paidAmount: "80.00",
    outstandingAmount: "0.00",
    currency: "USD",
    status: "PAID",
  },
];

const samplePayment: PaymentHistoryRecord = {
  id: "payment-1",
  billId: "bill-1",
  amount: "25.00",
  currency: "USD",
  paymentDate: "2026-03-15",
  receiptNumber: "RCP-2026-001",
  notes: "March collection",
};

const sampleReceiptPayment = {
  id: "payment-1",
  billId: "bill-1",
  amount: "25.00",
  currency: "USD",
  paymentDate: "2026-03-15",
  receiptNumber: "RCP-2026-001",
  notes: "March collection",
  remainingBalance: "75.00",
  bill: {
    billingMonth: "2026-03",
    totalAmount: "100.00",
    currency: "USD",
    subscription: {
      subscriber: {
        fullName: "Subscriber One",
      },
    },
  },
};

describe("Collector - BillSelection", () => {
  it("renders payable bills with subscriber and route information", () => {
    const html = renderToStaticMarkup(
      createElement(BillSelection, {
        bills: sampleBills,
        selectedBillId: "bill-1",
        onSelect: vi.fn(),
        formatMoney,
      })
    );

    expect(html).toContain("Subscriber One");
    expect(html).toContain("Subscriber Two");
    expect(html).toContain("Route: Route A");
    expect(html).toContain("March 2026");
    expect(html).toContain("February 2026");
  });

  it("renders total, paid, and outstanding amounts", () => {
    const html = renderToStaticMarkup(
      createElement(BillSelection, {
        bills: sampleBills,
        selectedBillId: "bill-1",
        onSelect: vi.fn(),
        formatMoney,
      })
    );

    expect(html).toContain("USD 100.00");
    expect(html).toContain("USD 25.00");
    expect(html).toContain("USD 75.00");
    expect(html).toContain("USD 150.00");
  });

  it("marks the selected bill", () => {
    const html = renderToStaticMarkup(
      createElement(BillSelection, {
        bills: sampleBills,
        selectedBillId: "bill-1",
        onSelect: vi.fn(),
        formatMoney,
      })
    );

    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-pressed="false"');
  });

  it("excludes fully paid bills and bills with zero outstanding balance", () => {
    const html = renderToStaticMarkup(
      createElement(BillSelection, {
        bills: sampleBills,
        selectedBillId: "bill-1",
        onSelect: vi.fn(),
        formatMoney,
      })
    );

    expect(html).not.toContain("Subscriber Three");
    expect(html).not.toContain("bill-3");
  });

  it("shows an empty state when there are no bills", () => {
    const html = renderToStaticMarkup(
      createElement(BillSelection, {
        bills: [],
        selectedBillId: "",
        onSelect: vi.fn(),
        formatMoney,
      })
    );

    expect(html).toContain("No payable bills found");
    expect(html).toContain(
      "No bills are currently available for your assigned routes."
    );
  });

  it("explains when all available bills have been paid", () => {
    const paidBills = sampleBills.filter(
      (bill) => bill.status === "PAID"
    );

    const html = renderToStaticMarkup(
      createElement(BillSelection, {
        bills: paidBills,
        selectedBillId: "",
        onSelect: vi.fn(),
        formatMoney,
      })
    );

    expect(html).toContain("No payable bills found");
    expect(html).toContain("All available bills have been paid.");
  });
});

describe("Collector - PaymentForm", () => {
  const defaultProps = {
    selectedBill: {
      id: "bill-1",
      billingMonth: "2026-03",
      totalAmount: "100.00",
      paidAmount: "25.00",
      currency: "USD",
    },
    selectedBillBalance: "75.00",
    paymentAmount: "25",
    notes: "March collection",
    paymentIsValid: true,
    isSubmitting: false,
    message: "",
    messageType: "" as const,
    onAmountChange: vi.fn(),
    onNotesChange: vi.fn(),
    onSubmit: vi.fn() as FormEventHandler<HTMLFormElement>,
    formatMoney,
  };

  it("renders the selected bill payment summary", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentForm, defaultProps)
    );

    expect(html).toContain("Record Payment");
    expect(html).toContain("March 2026");
    expect(html).toContain("Bill total");
    expect(html).toContain("Already paid");
    expect(html).toContain("Remaining balance");
    expect(html).toContain("USD 100.00");
    expect(html).toContain("USD 25.00");
    expect(html).toContain("USD 75.00");
  });

  it("renders the payment amount and notes fields", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentForm, defaultProps)
    );

    expect(html).toContain('id="payment-amount"');
    expect(html).toContain('value="25"');
    expect(html).toContain('id="payment-notes"');
    expect(html).toContain("March collection");
    expect(html).toContain("Add payment notes...");
  });

  it("disables payment submission when the amount is invalid", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentForm, {
        ...defaultProps,
        paymentIsValid: false,
      })
    );

    expect(html).toContain('disabled=""');
    expect(html).toContain("Record Payment");
  });

  it("disables submission and shows a loading label while submitting", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentForm, {
        ...defaultProps,
        isSubmitting: true,
      })
    );

    expect(html).toContain("Recording Payment...");
    expect(html).toContain('disabled=""');
    expect(html).toContain('id="payment-notes"');
  });

  it("renders an error message as an alert", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentForm, {
        ...defaultProps,
        message: "Payment could not be recorded.",
        messageType: "error",
      })
    );

    expect(html).toContain('role="alert"');
    expect(html).toContain("Payment could not be recorded.");
  });

  it("renders successful payment confirmation and receipt number", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentForm, {
        ...defaultProps,
        message: "Payment recorded successfully.",
        messageType: "success",
        receiptNumber: "RCP-2026-001",
      })
    );

    expect(html).toContain('role="status"');
    expect(html).toContain("Payment recorded successfully.");
    expect(html).toContain("Receipt number: RCP-2026-001");
  });

  it("shows an empty state when no bill is selected", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentForm, {
        ...defaultProps,
        selectedBill: null,
      })
    );

    expect(html).toContain("No bill selected");
    expect(html).toContain("Select a bill to record a payment.");
  });

  it("shows the fully paid state when the remaining balance is zero", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentForm, {
        ...defaultProps,
        selectedBillBalance: "0",
      })
    );

    expect(html).toContain("This bill is fully paid");
    expect(html).toContain(
      "There is no remaining balance to collect."
    );
    expect(html).not.toContain("payment-amount");
  });
});

describe("Collector - PaymentHistory", () => {
  it("renders payment records and their count", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentHistory, {
        payments: [samplePayment],
        formatMoney,
        formatDate,
        onViewReceipt: vi.fn(),
      })
    );

    expect(html).toContain("Payment History");
    expect(html).toContain("1 records");
    expect(html).toContain("USD 25.00");
    expect(html).toContain("RCP-2026-001");
    expect(html).toContain("Formatted: 2026-03-15");
  });

  it("renders a receipt action for each payment", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentHistory, {
        payments: [samplePayment],
        formatMoney,
        formatDate,
        onViewReceipt: vi.fn(),
      })
    );

    expect(html).toContain("View receipt");
    expect(html).toContain('aria-label="View receipt RCP-2026-001"');
  });

  it("shows a fallback when the receipt number is missing", () => {
    const paymentWithoutReceipt = {
      ...samplePayment,
      receiptNumber: "",
    };

    const html = renderToStaticMarkup(
      createElement(PaymentHistory, {
        payments: [paymentWithoutReceipt],
        formatMoney,
        formatDate,
        onViewReceipt: vi.fn(),
      })
    );

    expect(html).toContain("Not available");
    expect(html).toContain('aria-label="View receipt for payment"');
  });

  it("shows an empty state when there are no payments", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentHistory, {
        payments: [],
        formatMoney,
        formatDate,
        onViewReceipt: vi.fn(),
      })
    );

    expect(html).toContain("No payment history");
    expect(html).toContain(
      "No payments have been recorded for this subscriber."
    );
    expect(html).toContain("0 records");
  });

  it("does not expose payment edit or delete actions", () => {
    const html = renderToStaticMarkup(
      createElement(PaymentHistory, {
        payments: [samplePayment],
        formatMoney,
        formatDate,
        onViewReceipt: vi.fn(),
      })
    );

    expect(html).not.toContain("Edit payment");
    expect(html).not.toContain("Delete payment");
  });
});

describe("Collector - ReceiptDetails", () => {
  it("does not render a dialog when no payment is selected", () => {
    const html = renderToStaticMarkup(
      createElement(ReceiptDetails, {
        payment: null,
        formatMoney,
        formatDate,
        onClose: vi.fn(),
      })
    );

    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain("Payment Receipt");
  });

  it("renders the receipt dialog and payment details", () => {
    const html = renderToStaticMarkup(
      createElement(ReceiptDetails, {
        payment: sampleReceiptPayment,
        formatMoney,
        formatDate,
        onClose: vi.fn(),
      })
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain("Payment Receipt");
    expect(html).toContain("Payment recorded successfully.");
    expect(html).toContain("USD 25.00");
    expect(html).toContain("RCP-2026-001");
    expect(html).toContain("Subscriber One");
    expect(html).toContain("bill-1");
    expect(html).toContain("March 2026");
    expect(html).toContain("USD 100.00");
    expect(html).toContain("Formatted: 2026-03-15");
  });

  it("renders optional notes and remaining balance", () => {
    const html = renderToStaticMarkup(
      createElement(ReceiptDetails, {
        payment: sampleReceiptPayment,
        formatMoney,
        formatDate,
        onClose: vi.fn(),
      })
    );

    expect(html).toContain("Notes");
    expect(html).toContain("March collection");
    expect(html).toContain("Remaining balance");
    expect(html).toContain("USD 75.00");
  });

  it("renders close and print receipt controls", () => {
    const html = renderToStaticMarkup(
      createElement(ReceiptDetails, {
        payment: sampleReceiptPayment,
        formatMoney,
        formatDate,
        onClose: vi.fn(),
      })
    );

    expect(html).toContain("Close Receipt");
    expect(html).toContain("Print Receipt");
    expect(html).toContain('aria-label="Close dialog"');
  });

  it("uses fallback text when the receipt number is missing", () => {
    const paymentWithoutReceipt = {
      ...sampleReceiptPayment,
      receiptNumber: "",
    };

    const html = renderToStaticMarkup(
      createElement(ReceiptDetails, {
        payment: paymentWithoutReceipt,
        formatMoney,
        formatDate,
        onClose: vi.fn(),
      })
    );

    expect(html).toContain("Not available");
  });
});

const workspaceBill = {
  id: "workspace-bill-1",
  billingMonth: "2026-03",
  status: "UNPAID",
  subscriber: { id: "workspace-subscriber-1", fullName: "Assigned Subscriber", address: "Assigned Address" },
  route: { id: "assigned-route", name: "Assigned Route" },
  amperageSnapshot: "5",
  previousReadingSnapshot: "100",
  currentReadingSnapshot: "200",
  consumptionKwh: "100",
  ratePerKwh: "0.45",
  energyCharge: "45.00",
  fixedFee: "10.00",
  totalAmount: "55.00",
  paidAmount: "0.00",
  outstandingAmount: "55.00",
  currency: "USD",
};

const pendingStorageKey = "wattpay:collector:pending-payment";

function response(data: unknown, status = 200): Response {
  return { ok: status >= 200 && status < 300, status, json: async () => data } as Response;
}

describe("Collector workspace interactions", () => {
  afterEach(() => {
    cleanup();
    sessionStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows loading until assigned bills and payment history finish loading", async () => {
    let resolveBills!: (value: Response) => void;
    let resolvePayments!: (value: Response) => void;
    vi.stubGlobal("fetch", vi.fn((url: string) => new Promise<Response>((resolve) => {
      if (url === "/api/bills") resolveBills = resolve;
      else if (url === "/api/payments") resolvePayments = resolve;
    })));

    render(createElement(CollectorPage));
    expect(screen.getByText("Loading your assigned bills and payment history...")).toBeTruthy();
    resolveBills(response({ success: true, data: [workspaceBill] }));
    await screen.findAllByText("Assigned Subscriber");
    expect(screen.getByText("Loading payment history...")).toBeTruthy();
    resolvePayments(response({ success: true, data: [] }));
    await screen.findByText("No payment history");
    expect(screen.queryByText("Loading your assigned bills and payment history...")).toBeNull();
  });

  it("shows the empty workspace when no assigned-route bills are returned", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => response({ success: true, data: [] })));
    render(createElement(CollectorPage));
    expect(await screen.findByText("No bills are currently available for your assigned routes.")).toBeTruthy();
    expect(screen.queryByText("Subscriber Account")).toBeNull();
  });

  it.each([
    ["/api/bills", 500, "Bills could not be loaded."],
    ["/api/bills", 401, "Please sign in."],
    ["/api/bills", 403, "You do not have permission."],
    ["/api/payments", 500, "Payment history could not be loaded."],
    ["/api/payments", 401, "Please sign in."],
    ["/api/payments", 403, "You do not have permission."],
  ])("displays the %s error response %i", async (failedUrl, status, message) => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url === failedUrl
      ? response({ success: false, error: { code: "ERROR", message } }, status)
      : response({ success: true, data: url === "/api/bills" ? [workspaceBill] : [] })));
    render(createElement(CollectorPage));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(message);
    if (failedUrl === "/api/bills") expect(screen.queryByText("Subscriber Account")).toBeNull();
  });

  it("displays the API's assigned-route bills for the selected route", async () => {
    const secondBill = {
      ...workspaceBill,
      id: "workspace-bill-2",
      subscriber: { id: "workspace-subscriber-2", fullName: "Second Subscriber", address: "Second Address" },
      route: { id: "second-route", name: "Second Route" },
    };
    const fetchMock = vi.fn(async (url: string) => response({
      success: true,
      data: url === "/api/bills" ? [workspaceBill, secondBill] : [],
    }));
    vi.stubGlobal("fetch", fetchMock);
    render(createElement(CollectorPage));
    expect((await screen.findAllByText("Assigned Route")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Assigned Subscriber").length).toBeGreaterThan(0);
    expect(screen.queryByText("Second Subscriber")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Second Route/ }));
    expect(screen.getAllByText("Second Subscriber").length).toBeGreaterThan(0);
    expect(screen.queryByText("Assigned Subscriber")).toBeNull();
    expect(fetchMock).toHaveBeenCalledWith("/api/bills", expect.objectContaining({ method: "GET" }));
  });

  it.each([
    [409, "OVERPAYMENT", "Payment exceeds the remaining balance."],
    [409, "BILL_ALREADY_PAID", "This bill has already been paid in full."],
    [403, "FORBIDDEN", "You do not have permission to perform this action."],
  ])("retains the original payment after API error %s %s", async (status, code, message) => {
    const posts: unknown[] = [];
    vi.spyOn(crypto, "randomUUID").mockReturnValue("workspace-payment-key");
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/bills") return response({ success: true, data: [workspaceBill] });
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        return response({ success: false, error: { code, message } }, status);
      }
      return response({ success: true, data: [] });
    }));
    render(createElement(CollectorPage));
    await screen.findAllByText("Assigned Subscriber");
    const amount = screen.getByLabelText(/payment amount/i) as HTMLInputElement;
    fireEvent.change(amount, { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText(/notes/i), { target: { value: "Test note" } });
    fireEvent.click(screen.getByRole("button", { name: /record payment/i }));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(amount.value).toBe("10");
    expect(amount.readOnly).toBe(true);
    const saved = JSON.parse(sessionStorage.getItem(pendingStorageKey)!);
    expect(saved).toMatchObject({ billId: workspaceBill.id, amount: "10.00", notes: "Test note", idempotencyKey: "workspace-payment-key" });
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject(saved);
    expect((screen.getByLabelText("Search subscribers in selected route") as HTMLInputElement).disabled).toBe(true);
  });

  it.each(["forbidden", "server error", "malformed response"])("keeps an uncertain request after a retry receives %s", async (outcome) => {
    const posts: unknown[] = [];
    vi.spyOn(crypto, "randomUUID").mockReturnValue("workspace-payment-key");
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/bills") return response({ success: true, data: [workspaceBill] });
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        if (posts.length === 1) throw new TypeError("Response lost");
        if (outcome === "malformed response") {
          const malformed = response(null, 502);
          malformed.json = async () => { throw new SyntaxError("Invalid JSON"); };
          return malformed;
        }
        return outcome === "forbidden"
          ? response({ success: false, error: { code: "FORBIDDEN", message: "Access denied." } }, 403)
          : response({ success: false, error: { code: "INTERNAL_ERROR", message: "Server error." } }, 500);
      }
      return response({ success: true, data: [] });
    }));
    render(createElement(CollectorPage));
    await screen.findAllByText("Assigned Subscriber");
    const amount = screen.getByLabelText(/payment amount/i) as HTMLInputElement;
    fireEvent.change(amount, { target: { value: "10" } });
    fireEvent.click(screen.getByRole("button", { name: /record payment/i }));
    await screen.findByText("A network error occurred. Please retry the same payment.");
    const saved = sessionStorage.getItem(pendingStorageKey);
    expect(amount.value).toBe("10");
    fireEvent.click(screen.getByRole("button", { name: /record payment/i }));
    await waitFor(() => expect(posts).toHaveLength(2));
    await screen.findByText(outcome === "forbidden" ? "Access denied." : outcome === "server error" ? "Server error." : "A network error occurred. Please retry the same payment.");
    await waitFor(() => expect(screen.getByRole("button", { name: /record payment/i }).hasAttribute("disabled")).toBe(false));
    expect(posts[1]).toEqual(posts[0]);
    expect(sessionStorage.getItem(pendingStorageKey)).toBe(saved);
    expect(amount.value).toBe("10");
    expect(amount.readOnly).toBe(true);
    expect(crypto.randomUUID).toHaveBeenCalledOnce();
  });

  it("clears recovery and unlocks the form after a successful same-key retry", async () => {
    const posts: unknown[] = [];
    vi.spyOn(crypto, "randomUUID").mockReturnValue("workspace-payment-key");
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/bills") return response({ success: true, data: [workspaceBill] });
      if (init?.method === "POST") {
        posts.push(JSON.parse(String(init.body)));
        if (posts.length === 1) throw new TypeError("Response lost");
        return response({
          success: true,
          data: {
            payment: {
              id: "payment-retry-1",
              billId: workspaceBill.id,
              amount: "10.00",
              currency: "USD",
              paymentDate: "2026-03-15T10:00:00.000Z",
              notes: "Retry note",
              bill: {
                billingMonth: workspaceBill.billingMonth,
                totalAmount: workspaceBill.totalAmount,
                currency: workspaceBill.currency,
                subscription: { subscriber: { id: workspaceBill.subscriber.id, fullName: workspaceBill.subscriber.fullName } },
              },
            },
            receiptNumber: "RCP-RETRY-001",
            billStatus: "PARTIALLY_PAID",
            paidTotal: "10.00",
            remainingBalance: "45.00",
          },
        });
      }
      return response({ success: true, data: [] });
    }));

    render(createElement(CollectorPage));
    await screen.findAllByText("Assigned Subscriber");
    const amount = screen.getByLabelText(/payment amount/i) as HTMLInputElement;
    const notes = screen.getByLabelText(/notes/i) as HTMLTextAreaElement;
    const search = screen.getByLabelText("Search subscribers in selected route") as HTMLInputElement;
    fireEvent.change(amount, { target: { value: "10" } });
    fireEvent.change(notes, { target: { value: "Retry note" } });
    fireEvent.click(screen.getByRole("button", { name: /record payment/i }));

    await screen.findByText("A network error occurred. Please retry the same payment.");
    const saved = JSON.parse(sessionStorage.getItem(pendingStorageKey)!);
    expect(saved).toEqual({ billId: workspaceBill.id, amount: "10.00", notes: "Retry note", idempotencyKey: "workspace-payment-key" });
    expect(posts).toEqual([saved]);
    expect(amount.readOnly).toBe(true);
    expect(notes.readOnly).toBe(true);
    expect(search.disabled).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: /record payment/i }));
    await screen.findByRole("dialog", { name: "Payment Receipt" });
    expect(posts).toEqual([saved, saved]);
    expect(crypto.randomUUID).toHaveBeenCalledOnce();
    expect(sessionStorage.getItem(pendingStorageKey)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Close Receipt" }));
    expect(search.disabled).toBe(false);
    expect(amount.readOnly).toBe(false);
    expect(notes.readOnly).toBe(false);
    expect(amount.value).toBe("");
    expect(notes.value).toBe("");
    fireEvent.change(amount, { target: { value: "5" } });
    fireEvent.change(notes, { target: { value: "New note" } });
    expect(amount.value).toBe("5");
    expect(notes.value).toBe("New note");
    expect((screen.getByRole("button", { name: /record payment/i }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("calls print and keeps controls outside the receipt content", () => {
    const print = vi.spyOn(window, "print").mockImplementation(() => {});
    const { container } = render(createElement(ReceiptDetails, {
      payment: sampleReceiptPayment, formatMoney, formatDate, onClose: vi.fn(),
    }));
    const printable = container.querySelector(".collector-receipt-print");
    expect(printable).not.toBeNull();
    expect(within(printable as HTMLElement).getByText("RCP-2026-001")).toBeTruthy();
    expect(within(printable as HTMLElement).queryByRole("button")).toBeNull();
    expect(within(printable as HTMLElement).queryByRole("navigation")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Print Receipt" }));
    expect(print).toHaveBeenCalledOnce();
  });
});
