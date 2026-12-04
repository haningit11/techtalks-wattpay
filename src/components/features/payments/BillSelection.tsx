
"use client";

import { Receipt } from "lucide-react";

import StatusBadge from "@/ui/components/feedback/StatusBadge";
import EmptyState from "@/ui/components/feedback/EmptyState";

export type BillStatus = "UNPAID" | "PARTIALLY_PAID" | "PAID";

export type CollectorBill = {
  id: string;
  billingMonth: string;
  subscriberName: string;
  routeName: string;
  totalAmount: string | number;
  paidAmount: string | number;
  outstandingAmount: string | number;
  currency: string;
  status: BillStatus;
};

type BillSelectionProps = {
  bills: CollectorBill[];
  selectedBillId: string;
  onSelect: (billId: string) => void;
  formatMoney: (amount: string | number, currency: string) => string;
};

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

export default function BillSelection({
  bills,
  selectedBillId,
  onSelect,
  formatMoney,
}: BillSelectionProps) {
  const payableBills = bills.filter(
    (bill) =>
      (bill.status === "UNPAID" ||
        bill.status === "PARTIALLY_PAID") &&
      Number(bill.outstandingAmount) > 0
  );


if (payableBills.length === 0) {
  return (
    <EmptyState
      title="No payable bills found"
      description={
        bills.length === 0
          ? "No bills are currently available for your assigned routes."
          : "All available bills have been paid."
      }
      icon={<Receipt size={24} />}
      className="py-6"
    />
  );
}
  return (
    <div className="space-y-3">
      {payableBills.map((bill) => {
        const isSelected = bill.id === selectedBillId;

        return (
          <button
            key={bill.id}
            type="button"
            onClick={() => onSelect(bill.id)}
            aria-pressed={isSelected}
            className={`collector-bill-row ${
              isSelected ? "collector-bill-row--active" : ""
            }`}
          >
            <div className="flex min-w-0 items-start gap-3">
              <span className="collector-bill-icon">
                <Receipt size={19} />
              </span>

              <div className="min-w-0 flex-1 text-left">
                <p className="text-sm font-semibold text-[var(--color-text)]">
                  {formatBillingMonth(bill.billingMonth)}
                </p>

                <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                  {bill.subscriberName}
                </p>

                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  Route: {bill.routeName}
                </p>

                <p className="mt-2 text-xs text-[var(--color-text-secondary)]">
                  Bill #{bill.id}
                </p>
              </div>
            </div>

            <div className="shrink-0 space-y-2 text-right">
              <div>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Total
                </p>
                <p className="text-sm font-semibold text-[var(--color-text)]">
                  {formatMoney(bill.totalAmount, bill.currency)}
                </p>
              </div>

              <div>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Paid
                </p>
                <p className="text-sm text-[var(--color-text)]">
                  {formatMoney(bill.paidAmount, bill.currency)}
                </p>
              </div>

              <div>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Balance
                </p>
                <p className="text-sm font-semibold text-[var(--color-text)]">
                  {formatMoney(bill.outstandingAmount, bill.currency)}
                </p>
              </div>

              <StatusBadge status={bill.status} />
            </div>
          </button>
        );
      })}
    </div>
  );
}
