import { createElement } from "react";
import type { FormEventHandler } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import BillSelection from "@/components/features/payments/BillSelection";
import PaymentForm from "@/components/features/payments/PaymentForm";
import PaymentHistory from "@/components/features/payments/PaymentHistory";
import ReceiptDetails from "@/components/features/payments/ReceiptDetails";

import type { CollectorBill } from "@/components/features/payments/BillSelection";
import type { PaymentHistoryRecord } from "@/components/features/payments/PaymentHistory";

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