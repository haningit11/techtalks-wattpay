"use client";

import { ArrowDownLeft, Clock3 } from "lucide-react";

import {
  Card,
  CardHeader,
  CardContent,
} from "@/ui/components/containers/Card";
import Button from "@/ui/components/actions/Button";
import EmptyState from "@/ui/components/feedback/EmptyState";

export type PaymentHistoryRecord = {
  id: string;
  billId: string;
  amount: string | number;
  currency: string;
  paymentDate: string;
  receiptNumber: string;
  notes?: string | null;
};

interface PaymentHistoryProps {
  payments: PaymentHistoryRecord[];
  formatMoney: (amount: string | number, currency: string) => string;
  formatDate: (date: string) => string;
  onViewReceipt: (payment: PaymentHistoryRecord) => void;
}

export default function PaymentHistory({
  payments,
  formatMoney,
  formatDate,
  onViewReceipt,
}: PaymentHistoryProps) {
  return (
    <Card className="overflow-hidden">
      <CardHeader>
        <div className="flex items-center gap-2">
          <Clock3
            size={20}
            className="text-[var(--color-primary)]"
            aria-hidden="true"
          />

          <h3 className="font-semibold text-[var(--color-text)]">
            Payment History
          </h3>

          <span className="ml-auto text-xs text-[var(--color-text-muted)]">
            {payments.length} records
          </span>
        </div>
      </CardHeader>

      <CardContent>
        {payments.length > 0 ? (
          <div className="divide-y divide-[var(--color-border)]">
            {payments.map((payment) => (
              <div
                key={payment.id}
                className="collector-payment-history-row"
              >
                <span
                  className="collector-payment-history-icon"
                  aria-hidden="true"
                >
                  <ArrowDownLeft size={18} />
                </span>

                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[var(--color-text)]">
                    {formatMoney(payment.amount, payment.currency)}
                  </p>

                  <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                    Receipt: {payment.receiptNumber || "Not available"}
                  </p>

                  <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                    {formatDate(payment.paymentDate)}
                  </p>
                </div>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onViewReceipt(payment)}
                  aria-label={`View receipt ${
                    payment.receiptNumber || "for payment"
                  }`}
                >
                  View receipt
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState
            title="No payment history"
            description="No payments have been recorded for this subscriber."
            icon={<Clock3 size={24} />}
            className="py-6"
          />
        )}
      </CardContent>
    </Card>
  );
}