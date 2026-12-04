"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, RotateCcw, SkipForward } from "lucide-react";

type Summary = {
  billingMonth: string;
  created: { billId: string; subscriptionId: string }[];
  alreadyBilled: { subscriptionId: string }[];
  skipped: { subscriptionId: string; reason: string }[];
};

// Plain-English explanation for each skip reason
const REASON_LABEL: Record<string, string> = {
  NO_READING: "No reading submitted for this month",
  WRONG_MONTH: "Reading belongs to a different month",
  OUTSIDE_SERVICE_PERIOD: "Subscription was not active during this month",
  READING_FLAGGED: "Reading still flagged (resolve it first)",
  NOT_BILLABLE: "Baseline or non-billable reading",
  INVALID_VALUES: "Reading values missing or invalid",
  NO_TARIFF: "No active tariff for this month and amperage",
  CONCURRENT_UPDATE: "Data changed during generation (run it again)",
};

// Lines up an icon and its text
const summaryLine = { display: "flex", alignItems: "center", gap: "0.5rem" } as const;

export function BillGenerationPanel() {
  const router = useRouter();
  const [month, setMonth] = useState(""); // the input gives "2026-11"
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setRunning(true);
    setError(null);
    setSummary(null);
    try {
      const response = await fetch("/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ billingMonth: `${month}-01` }), // → "2026-11-01"
      });
      const json = await response.json();
      if (!response.ok) {
        setError(json?.error?.message ?? "Something went wrong. Please try again.");
      } else {
        setSummary(json.data);
        router.refresh(); // reload the table below with the new bills
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setRunning(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="wp-card">
      <div className="wp-card-body" style={{ display: "grid", gap: "0.75rem" }}>
        <h2 className="text-xl">Generate monthly bills</h2>
        <div className="flex flex-col gap-3">
          <label className="wp-field w-full">
            <span className="wp-label">Billing month</span>
            <input className="wp-input" type="month" value={month} onChange={(e) => setMonth(e.target.value)} required />
          </label>
          <button type="submit" className="wp-button wp-button-primary w-full" disabled={running || !month}>
            {running ? "Generating…" : "Generate bills"}
          </button>
        </div>

        {error && <p role="alert" style={{ color: "#b91c1c" }}>{error}</p>}

        {summary && (
          <div role="status" style={{ display: "grid", gap: "0.25rem" }}>
            <p style={summaryLine}>
              <CircleCheck size={16} aria-hidden="true" /> {summary.created.length} new bill(s) created
            </p>
            <p style={summaryLine}>
              <RotateCcw size={16} aria-hidden="true" /> {summary.alreadyBilled.length} already billed (no duplicates created)
            </p>
            <p style={summaryLine}>
              <SkipForward size={16} aria-hidden="true" /> {summary.skipped.length} skipped
            </p>
            {summary.skipped.length > 0 && (
              <ul className="wp-text-secondary">
                {summary.skipped.map((item) => (
                  <li key={item.subscriptionId}>
                    Subscription {item.subscriptionId.slice(0, 8)}…: {REASON_LABEL[item.reason] ?? item.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </form>
  );
}
