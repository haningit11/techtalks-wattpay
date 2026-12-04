"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import CollectionSummary from "./CollectionSummary";
import BillingStatusChart from "./BillingStatusChart";
import OutstandingBalances from "./OutstandingBalances";
import FlaggedReadingSummary from "./FlaggedReadingSummary";
import { createDashboardController, summaryByCurrency, type DashboardState } from "./dashboard-client";
import Button from "@/ui/components/actions/Button";
import Input from "@/ui/components/forms/Input";
import Alert from "@/ui/components/feedback/Alert";
import EmptyState from "@/ui/components/feedback/EmptyState";

export function DashboardView({ state, onMonthChange, onRetry }: { state: DashboardState; onMonthChange: (month: string) => void; onRetry: () => void }) {
  const data = state.status === "ready" ? state.data : null;
  const empty = data && data.billCounts.total === 0 && data.billedByCurrency.length === 0 && data.collectedByCurrency.length === 0 && data.outstandingByCurrency.length === 0 && data.unresolvedFlaggedReadings === 0;
  return (
    <section aria-labelledby="collection-dashboard-title" className="mb-10 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div><h2 id="collection-dashboard-title" className="text-xl font-semibold text-[var(--color-text)]">Collection dashboard</h2><p className="mt-1 text-sm text-[var(--color-text-secondary)]">Billing month: {state.month}</p></div>
        <Input id="dashboard-month" label="Billing month" type="month" min="0001-01" max="9999-12" value={state.month} onChange={(event) => { if (/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(event.target.value)) onMonthChange(event.target.value); }} />
      </div>
      {state.status === "error" ? <div className="space-y-3"><Alert variant="danger" message="Unable to load the dashboard. Please try again." /><Button onClick={onRetry}>Retry</Button></div> : (
        <>
          {empty && <EmptyState title="No dashboard activity for this month" />}
          <CollectionSummary data={data ? summaryByCurrency(data) : []} loading={state.status === "loading"} />
          <div className="grid gap-4 lg:grid-cols-2">
            <BillingStatusChart counts={data?.billCounts ?? { UNPAID: 0, PARTIALLY_PAID: 0, PAID: 0 }} loading={state.status === "loading"} />
            <OutstandingBalances balances={data?.outstandingByCurrency ?? []} loading={state.status === "loading"} />
            <FlaggedReadingSummary count={data?.unresolvedFlaggedReadings ?? 0} loading={state.status === "loading"} showReadingsLink />
          </div>
        </>
      )}
    </section>
  );
}

export default function CollectionDashboard({ initialMonth }: { initialMonth: string }) {
  const [controller] = useState(() => createDashboardController(initialMonth));
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState);
  useEffect(() => { void controller.load(initialMonth); return controller.stop; }, [controller, initialMonth]);
  return <DashboardView state={state} onMonthChange={(month) => { void controller.load(month); }} onRetry={() => { void controller.load(state.month); }} />;
}
