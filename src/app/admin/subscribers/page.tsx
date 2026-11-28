"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ClipboardList, Plus, RefreshCw, Users } from "lucide-react";
import Button from "@/ui/components/actions/Button";
import { Card, CardContent } from "@/ui/components/containers/Card";
import Alert from "@/ui/components/feedback/Alert";
import EmptyState from "@/ui/components/feedback/EmptyState";
import SubscriptionForm, { loadSubscriptionTariffs, subscriptionBillingMonth, type SubscriptionValues, type TariffOptionsState } from "@/components/features/subscribers/SubscriptionForm";
import SubscriberAccountForm, { type SubscriberAccountValues } from "@/components/features/subscribers/SubscriberAccountForm";

// Presentation-only states for the eventual list integration; these are not API shapes.
type SubscriberListState =
  | { kind: "unavailable" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "empty" }
  | { kind: "ready"; content: React.ReactNode };

function SubscriberList({ state }: { state: SubscriberListState }) {
  switch (state.kind) {
    case "loading": return <p role="status" className="flex items-center justify-center gap-3 py-12 text-sm text-[var(--color-text-secondary)]"><RefreshCw size={18} className="animate-spin motion-reduce:animate-none" /> Loading subscribers...</p>;
    case "error": return <Alert variant="danger" title="Unable to load subscribers" message={state.message} />;
    case "empty": return <EmptyState icon={<Users size={22} />} title="No subscribers yet" description="Registered subscribers will appear here." />;
    case "ready": return <>{state.content}</>;
    case "unavailable": return <EmptyState icon={<ClipboardList size={22} />} title="Subscriber records are not connected yet" description="The subscriber list will be available when the integration is ready." />;
  }
}

// Presentation-only submission states, to be driven by the eventual parent integration.
type OnboardingStatus = { kind: "idle" } | { kind: "loading" } | { kind: "error"; message: string } | { kind: "success"; message: string };
function OnboardingFeedback({ status }: { status: OnboardingStatus }) {
  if (status.kind === "loading") return <p role="status" className="text-sm text-[var(--color-text-secondary)]">Creating subscriber...</p>;
  if (status.kind === "error") return <Alert variant="danger" title="Unable to create subscriber" message={status.message} />;
  if (status.kind === "success") return <Alert variant="success" message={status.message} />;
  return null;
}

export default function SubscriberManagementPage() {
  const [open, setOpen] = useState(false);
  const [subscription, setSubscription] = useState<SubscriptionValues>({ amperage: "", startDate: "" });
  const [account, setAccount] = useState<SubscriberAccountValues>({ email: "", password: "", confirmPassword: "" });
  const [tariffResult, setTariffResult] = useState<{ month: string; state: TariffOptionsState } | null>(null);
  const billingMonth = subscriptionBillingMonth(subscription.startDate);
  const tariffs: TariffOptionsState = !billingMonth ? { kind: "idle" }
    : tariffResult?.month === billingMonth ? tariffResult.state : { kind: "loading" };

  useEffect(() => {
    if (!open || !billingMonth) return;
    const controller = new AbortController();
    loadSubscriptionTariffs(billingMonth, controller.signal)
      .then((options) => {
        if (!controller.signal.aborted) setTariffResult({ month: billingMonth, state: { kind: "ready", options } });
      })
      .catch(() => {
        if (!controller.signal.aborted) setTariffResult({ month: billingMonth, state: { kind: "error", message: "Unable to load tariffs. Please try again." } });
      });
    return () => controller.abort();
  }, [open, billingMonth]);

  return <main className="wp-container py-8 sm:py-10">
    <Link href="/admin" className="mb-6 inline-flex items-center gap-2 text-sm font-medium text-[var(--color-text-secondary)] hover:text-[var(--color-blue)]"><ArrowLeft size={16} /> Admin dashboard</Link>
    <div className="wp-page-header gap-5">
      <div><div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[var(--color-teal)]"><Users size={16} /> SUBSCRIBER SERVICES</div><h1 className="wp-page-title">Subscriber Management</h1><p className="wp-page-description max-w-2xl">Manage subscriber records and prepare new service registrations.</p></div>
      <Button leftIcon={<Plus size={18} />} onClick={() => setOpen(true)} disabled={open}>New subscriber</Button>
    </div>
    {open && <Card className="mb-6"><CardContent>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl">New subscriber</h2><p className="mt-1 text-sm text-[var(--color-text-secondary)]">Customer, subscription and account details will be submitted together.</p></div><Button variant="ghost" onClick={() => { setOpen(false); setTariffResult(null); setSubscription({ amperage: "", startDate: "" }); setAccount({ email: "", password: "", confirmPassword: "" }); }}>Close</Button></div>
      <Alert variant="info" title="Onboarding is being prepared" message="Customer details and registration are awaiting integration. The operator will share the initial credentials manually. Nothing can be submitted yet." />
      <div className="mt-6 space-y-6">
        <OnboardingFeedback status={{ kind: "idle" }} />
        <section className="rounded-lg border border-dashed border-[var(--color-border-strong)] p-4"><h3 className="text-lg">Customer details</h3><p className="mt-2 text-sm text-[var(--color-text-secondary)]">The subscriber information section will be added when available.</p></section>
        <SubscriptionForm value={subscription} onChange={(next) => {
          if (subscriptionBillingMonth(next.startDate) !== billingMonth) setTariffResult(null);
          setSubscription(next);
        }} tariffs={tariffs} />
        <div className="border-t border-[var(--color-border)] pt-6"><SubscriberAccountForm value={account} onChange={setAccount} /></div>
        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--color-border)] pt-5"><Button disabled>Create subscriber</Button><span className="text-sm text-[var(--color-text-secondary)]">Registration is not available yet.</span></div>
      </div>
    </CardContent></Card>}
    <Card><CardContent><h2 className="text-xl">Subscribers</h2><p className="mt-1 text-sm text-[var(--color-text-secondary)]">View and manage your subscriber records.</p><div className="mt-5 border-t border-[var(--color-border)]"><SubscriberList state={{ kind: "unavailable" }} /></div></CardContent></Card>
  </main>;
}
