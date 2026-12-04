"use client";

import { CheckCircle2, FileText } from "lucide-react";

import Modal from "@/ui/components/overlays/Modal";
import Button from "@/ui/components/actions/Button";

type ReceiptPayment = {
  id: string;
  billId: string;
  amount: string | number;
  currency: string;
  paymentDate: string;
  receiptNumber: string;
  notes?: string | null;
  remainingBalance?: string | number;
  bill: {
    billingMonth: string;
    totalAmount: string | number;
    currency: string;
    subscription: {
      subscriber: {
        fullName: string;
      };
    };
  };
};

interface ReceiptDetailsProps {
  payment: ReceiptPayment | null;
  formatMoney: (amount: string | number, currency: string) => string;
  formatDate: (date: string) => string;
  onClose: () => void;
}

function formatBillingMonth(value: string) {
  const date = new Date(`${value.slice(0, 7)}-01T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en", {
    month: "long",
    year: "numeric",
  }).format(date);
}

export default function ReceiptDetails({
  payment,
  formatMoney,
  formatDate,
  onClose,
}: ReceiptDetailsProps) {
  return (
    <Modal
      isOpen={!!payment}
      onClose={onClose}
      title="Payment Receipt"
      size="md"
      footer={
        <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
          >
            Close Receipt
          </Button>

          <Button
            type="button"
            variant="primary"
            onClick={() => window.print()}
            leftIcon={<FileText size={17} />}
          >
            Print Receipt
          </Button>
        </div>
      }
    >
      {payment && (
        <div className="collector-receipt-print space-y-5">
          <div className="flex items-center gap-3">
            <span
              className="collector-receipt-check"
              aria-hidden="true"
            >
              <CheckCircle2 size={24} />
            </span>

            <div>
              <p className="font-semibold text-[var(--color-text)]">
                Payment recorded successfully.
              </p>

              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                Your payment record is available below.
              </p>
            </div>
          </div>

          <div className="collector-receipt-amount">
            {formatMoney(payment.amount, payment.currency)}
          </div>

          <div className="collector-receipt-details">
            <div>
              <span>Receipt number</span>
              <strong>
                {payment.receiptNumber || "Not available"}
              </strong>
            </div>

            <div>
              <span>Subscriber</span>
              <strong>
                {payment.bill.subscription.subscriber.fullName ||
                  "Unknown subscriber"}
              </strong>
            </div>

            <div>
              <span>Bill reference</span>
              <strong>{payment.billId}</strong>
            </div>

            <div>
              <span>Billing period</span>
              <strong>
                {formatBillingMonth(payment.bill.billingMonth)}
              </strong>
            </div>

            <div>
              <span>Bill total</span>
              <strong>
                {formatMoney(
                  payment.bill.totalAmount,
                  payment.bill.currency
                )}
              </strong>
            </div>

            <div>
              <span>Payment date</span>
              <strong>{formatDate(payment.paymentDate)}</strong>
            </div>

            {payment.notes && (
              <div>
                <span>Notes</span>
                <strong>{payment.notes}</strong>
              </div>
            )}

            {payment.remainingBalance !== undefined && (
              <div>
                <span>Remaining balance</span>
                <strong>
                  {formatMoney(
                    payment.remainingBalance,
                    payment.currency
                  )}
                </strong>
              </div>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}