"use client";

import { useEffect, useState } from "react";
import { AlertCircle, FileText } from "lucide-react";

import EmptyState from "@/ui/components/feedback/EmptyState";
import StatusBadge from "@/ui/components/feedback/StatusBadge";

export type SubscriberBill = {
  id: string;
  billingMonth: string;
  status: "UNPAID" | "PARTIALLY_PAID" | "PAID";
  subscriber: {
    id: string;
    fullName: string;
    address: string;
  };
  route: {
    id: string;
    name: string;
  } | null;
  amperageSnapshot: string;
  previousReadingSnapshot: string;
  currentReadingSnapshot: string;
  consumptionKwh: string;
  ratePerKwh: string;
  energyCharge: string;
  fixedFee: string;
  totalAmount: string;
  paidAmount: string;
  outstandingAmount: string;
  currency: string;
};

type BillsResponse =
  | {
      success: true;
      data: SubscriberBill[];
    }
  | {
      success: false;
      error?: {
        code: string;
        message: string;
      };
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

// Preserve the exact monetary value returned by the backend.
function formatMoney(amount: string, currency: string) {
  return `${currency} ${amount || "0.00"}`;
}

export default function SubscriberBillHistory() {
  const [bills, setBills] = useState<SubscriberBill[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
const [errorStatus, setErrorStatus] = useState<number | null>(null);
const [retryCount, setRetryCount] = useState(0);


useEffect(() => {
  const controller = new AbortController();

  async function fetchBills() {
    try {
      setIsLoading(true);
      setError(null);
      setErrorStatus(null);

      const response = await fetch("/api/bills", {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        cache: "no-store",
        signal: controller.signal,
      });

      const result: BillsResponse | null = await response
        .json()
        .catch(() => null);

      if (response.status === 401) {
        setError("Your session has expired. Please sign in again.");
        setErrorStatus(401);
        return;
      }

      if (response.status === 403) {
        setError("You don't have permission to view these bills.");
        setErrorStatus(403);
        return;
      }

      if (!response.ok || !result?.success) {
        throw new Error(
          result && !result.success
            ? result.error?.message ?? "Unable to load your bills."
            : "Unable to load your bills. Please try again.",
        );
      }

      if (!Array.isArray(result.data)) {
        throw new Error("The server returned an invalid bills response.");
      }

      setBills(result.data);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }

      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while loading your bills.",
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }

  fetchBills();

  return () => controller.abort();
}, [retryCount]);


  if (isLoading) {
    return (
      <section
        aria-label="Bill history"
        aria-busy="true"
      >
        <div className="space-y-4">
          {[1, 2].map((item) => (
            <div
              key={item}
              className="h-48 animate-pulse rounded-xl bg-[var(--color-surface-secondary)]"
            />
          ))}
        </div>

        <p className="sr-only">Loading bill history...</p>
      </section>
    );
  }


if (error) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-red-200 bg-red-50 p-5 text-red-800"
    >
      <div className="flex items-center gap-2 font-semibold">
        <AlertCircle size={18} aria-hidden="true" />
        Unable to load bill history
      </div>

      <p className="mt-2 text-sm">{error}</p>

      {errorStatus === 401 ? (
        <a
          href="/login"
          className="mt-4 inline-flex text-sm font-semibold underline"
        >
          Sign in again
        </a>
      ) : errorStatus === 403 ? null : (
        <button
          type="button"
          onClick={() => setRetryCount((count) => count + 1)}
          className="mt-4 rounded-lg border border-current px-4 py-2 text-sm font-medium hover:bg-red-100"
        >
          Try again
        </button>
      )}
    </div>
  );
}


  if (bills.length === 0) {
    return (
      <EmptyState
        icon={<FileText size={22} />}
        title="No bills yet"
        description="Your billing history will appear here when bills are available."
      />
    );
  }

  return (
    <section
      aria-label="Bill history"
      className="space-y-4"
    >
      {bills.map((bill) => (
        <article
          key={bill.id}
          className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[var(--color-text)]">
                {formatBillingMonth(bill.billingMonth)}
              </h3>

              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                {bill.amperageSnapshot}A subscription
              </p>

              <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
                {bill.route?.name ?? "Route unavailable"}
              </p>
            </div>

            <StatusBadge status={bill.status} />
          </div>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Detail
              label="Previous reading"
              value={`${bill.previousReadingSnapshot} kWh`}
            />

            <Detail
              label="Current reading"
              value={`${bill.currentReadingSnapshot} kWh`}
            />

            <Detail
              label="Consumption"
              value={`${bill.consumptionKwh} kWh`}
            />

            <Detail
              label="Rate per kWh"
              value={formatMoney(bill.ratePerKwh, bill.currency)}
            />

            <Detail
              label="Energy charge"
              value={formatMoney(bill.energyCharge, bill.currency)}
            />

            <Detail
              label="Fixed fee"
              value={formatMoney(bill.fixedFee, bill.currency)}
            />
          </div>

          <div className="mt-5 border-t border-[var(--color-border)] pt-4">
            <div className="flex flex-wrap justify-between gap-2 text-sm">
              <span className="text-[var(--color-text-secondary)]">
                Total bill
              </span>

              <strong className="text-[var(--color-text)]">
                {formatMoney(bill.totalAmount, bill.currency)}
              </strong>
            </div>

            <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm">
              <span className="text-[var(--color-text-secondary)]">
                Paid amount
              </span>

              <span className="font-medium text-[var(--color-text)]">
                {formatMoney(bill.paidAmount, bill.currency)}
              </span>
            </div>

            <div className="mt-2 flex flex-wrap justify-between gap-2 text-sm">
              <span className="text-[var(--color-text-secondary)]">
                Outstanding balance
              </span>

              <strong className="text-[var(--color-text)]">
                {formatMoney(bill.outstandingAmount, bill.currency)}
              </strong>
            </div>
          </div>
        </article>
      ))}
    </section>
  );
}

function Detail({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div>
      <p className="text-xs text-[var(--color-text-secondary)]">
        {label}
      </p>

      <p className="mt-1 text-sm font-medium text-[var(--color-text)]">
        {value}
      </p>
    </div>
  );
}