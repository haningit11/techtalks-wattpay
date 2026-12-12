"use client";

import { useEffect, useState } from "react";
import { AlertCircle, ReceiptText } from "lucide-react";

import EmptyState from "@/ui/components/feedback/EmptyState";

export type SubscriberPayment = {
  id: string;
  paymentDate: string;
  receiptNumber: string;
  amount: string | number;
  currency: string;
};

type PaymentsResponse = {
  success: boolean;
  data?: SubscriberPayment[];
  error?: {
    code: string;
    message: string;
  };
};

// Preserve the amount supplied by the API.
function formatMoney(amount: string | number, currency: string) {
  return `${currency} ${amount ?? "0.00"}`;
}

function formatPaymentDate(value: string) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(date);
}

export default function SubscriberPaymentHistory() {
  const [payments, setPayments] = useState<SubscriberPayment[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
const [errorStatus, setErrorStatus] = useState<number | null>(null);
const [retryCount, setRetryCount] = useState(0);

useEffect(() => {
  const controller = new AbortController();

  async function fetchPayments() {
    try {
      setIsLoading(true);
      setError(null);
      setErrorStatus(null);

      const response = await fetch("/api/payments", {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
        cache: "no-store",
        signal: controller.signal,
      });

      const result: PaymentsResponse | null = await response
        .json()
        .catch(() => null);

      if (response.status === 401) {
        setError("Your session has expired. Please sign in again.");
        setErrorStatus(401);
        return;
      }

      if (response.status === 403) {
        setError("You don't have permission to view these payments.");
        setErrorStatus(403);
        return;
      }

      if (!response.ok || !result?.success) {
        throw new Error(
          result?.error?.message ?? "Unable to load your payments. Please try again.",
        );
      }

      if (!Array.isArray(result.data)) {
        throw new Error("The server returned an invalid payments response.");
      }

      setPayments(result.data);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        return;
      }

      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while loading your payments.",
      );
    } finally {
      if (!controller.signal.aborted) {
        setIsLoading(false);
      }
    }
  }

  fetchPayments();

  return () => controller.abort();
}, [retryCount]);

  if (isLoading) {
    return (
      <section
        aria-label="Payment history"
        aria-busy="true"
      >
        <div className="space-y-3">
          {[1, 2].map((item) => (
            <div
              key={item}
              className="h-24 animate-pulse rounded-xl bg-[var(--color-surface-secondary)]"
            />
          ))}
        </div>

        <p className="sr-only">Loading payment history...</p>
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
        Unable to load payment history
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

  if (payments.length === 0) {
    return (
      <EmptyState
        icon={<ReceiptText size={22} />}
        title="No payments yet"
        description="Your payment history will appear here when payments have been recorded."
      />
    );
  }

  return (
    <section
      aria-label="Payment history"
      className="space-y-3"
    >
      {payments.map((payment) => (
        <article
          key={payment.id}
          className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-5"
        >
          <div className="flex min-w-0 items-start gap-3">
            <div
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--color-surface-secondary)] text-[var(--color-text-secondary)]"
              aria-hidden="true"
            >
              <ReceiptText size={18} />
            </div>

            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[var(--color-text)]">
                {formatPaymentDate(payment.paymentDate)}
              </h3>

              <p className="mt-1 break-all text-xs text-[var(--color-text-secondary)]">
                Receipt: {payment.receiptNumber || "Not available"}
              </p>
            </div>
          </div>

          <strong className="text-base font-semibold text-[var(--color-text)]">
            {formatMoney(payment.amount, payment.currency)}
          </strong>
        </article>
      ))}
    </section>
  );
}