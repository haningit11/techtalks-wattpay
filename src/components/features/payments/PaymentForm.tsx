
"use client";

import type { FormEventHandler } from "react";
import {
  CreditCard,
  CheckCircle2,
  Receipt,
} from "lucide-react";

import {
  Card,
  CardHeader,
  CardContent,
} from "@/ui/components/containers/Card";
import Button from "@/ui/components/actions/Button";
import Input from "@/ui/components/forms/Input";
import Alert from "@/ui/components/feedback/Alert";
import EmptyState from "@/ui/components/feedback/EmptyState";

type PaymentBill = {
  id: string;
  billingMonth: string;
  totalAmount: string | number;
  paidAmount: string | number;
  currency: string;
};

interface PaymentFormProps {
  selectedBill: PaymentBill | null;
  selectedBillBalance: string | number;
  paymentAmount: string;
  notes: string;
  paymentIsValid: boolean;
  isSubmitting: boolean;
  retrying?: boolean;
  message: string;
  messageType: "success" | "error" | "";
  receiptNumber?: string | null;
  onAmountChange: (value: string) => void;
  onNotesChange: (value: string) => void;
  onSubmit: FormEventHandler<HTMLFormElement>;
  formatMoney: (
    amount: string | number,
    currency: string
  ) => string;
}

function formatBillingMonth(value?: string) {
  if (!value) return "Unknown billing period";

  const date = new Date(`${value.slice(0, 7)}-01T00:00:00`);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en", {
    month: "long",
    year: "numeric",
  }).format(date);
}

export default function PaymentForm({
  selectedBill,
  selectedBillBalance,
  paymentAmount,
  notes,
  paymentIsValid,
  isSubmitting,
  retrying = false,
  message,
  messageType,
  receiptNumber,
  onAmountChange,
  onNotesChange,
  onSubmit,
  formatMoney,
}: PaymentFormProps) {
  const parsedBalance = Number(selectedBillBalance);
  const balance = Number.isFinite(parsedBalance) ? parsedBalance : 0;

  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div className="flex items-center gap-2">
          <CreditCard
            size={20}
            className="text-[var(--color-primary)]"
            aria-hidden="true"
          />
          <h3 className="font-semibold text-[var(--color-text)]">
            Record Payment
          </h3>
        </div>
      </CardHeader>

      <CardContent>
        {selectedBill ? (
          balance > 0 || retrying ? (
            <form onSubmit={onSubmit} className="space-y-4">
              <div className="collector-payment-summary">
                <div>
                  <span>Selected bill</span>
                  <strong>
                    {formatBillingMonth(selectedBill.billingMonth)}
                  </strong>
                </div>

                <div>
                  <span>Bill total</span>
                  <strong>
                    {formatMoney(
                      selectedBill.totalAmount,
                      selectedBill.currency
                    )}
                  </strong>
                </div>

                <div>
                  <span>Already paid</span>
                  <strong>
                    {formatMoney(
                      selectedBill.paidAmount,
                      selectedBill.currency
                    )}
                  </strong>
                </div>

                <div className="collector-payment-summary__balance">
                  <span>Remaining balance</span>
                  <strong>
                    {formatMoney(
                      selectedBillBalance,
                      selectedBill.currency
                    )}
                  </strong>
                </div>
              </div>

              <Input
                id="payment-amount"
                label="Payment Amount"
                type="number"
                min="0.01"
                max={retrying ? undefined : balance}
                step="0.01"
                inputMode="decimal"
                value={paymentAmount}
                readOnly={retrying}
                aria-invalid={Boolean(paymentAmount) && !paymentIsValid}
                onChange={(event) => onAmountChange(event.target.value)}
              />

              <div>
                <label htmlFor="payment-notes" className="wp-label">
                  Notes (Optional)
                </label>

                <textarea
                  id="payment-notes"
                  value={notes}
                  onChange={(event) => onNotesChange(event.target.value)}
                  placeholder="Add payment notes..."
                  rows={3}
                  maxLength={500}
                  disabled={isSubmitting}
                  readOnly={retrying}
                  className="wp-input w-full"
                />
              </div>

              {message && (
                <div
                  role={messageType === "error" ? "alert" : "status"}
                  aria-live={
                    messageType === "error" ? "assertive" : "polite"
                  }
                >
                  <Alert
                    message={message}
                    variant={
                      messageType === "success" ? "success" : "danger"
                    }
                  />

                  {messageType === "success" && receiptNumber && (
                    <p className="mt-2 text-sm font-medium text-[var(--color-text)]">
                      Receipt number: {receiptNumber}
                    </p>
                  )}
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                disabled={!paymentIsValid || isSubmitting}
                leftIcon={<CreditCard size={18} />}
              >
                {isSubmitting ? "Recording Payment..." : "Record Payment"}
              </Button>

              <p className="text-xs leading-5 text-[var(--color-text-muted)]">
                Recording a payment updates the bill balance and
                the subscriber&apos;s collection status.
              </p>
            </form>
          ) : (
            <div className="collector-paid-state">
              <CheckCircle2 size={25} aria-hidden="true" />
              <div>
                <p className="font-semibold">
                  This bill is fully paid
                </p>
                <p className="mt-1 text-xs">
                  There is no remaining balance to collect.
                </p>
                {message && <p role={messageType === "error" ? "alert" : "status"}>{message}</p>}
              </div>
            </div>
          )
        ) : (
          <EmptyState
            title="No bill selected"
            description="Select a bill to record a payment."
            icon={<Receipt size={24} />}
            className="py-6"
          />
        )}
      </CardContent>
    </Card>
  );
}
