"use client";

import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import Button from "@/ui/components/actions/Button";
import { Card, CardContent } from "@/ui/components/containers/Card";
import Alert from "@/ui/components/feedback/Alert";
import SubscriberForm, { validateSubscriber, type SubscriberValues, type SubscriberErrors, type PlaceState, type Place } from "@/components/features/subscribers/SubscriberForm";
import SubscriberTable from "@/components/features/subscribers/SubscriberTable";
import SubscriberDetails, { type SubscriptionSummary } from "@/components/features/subscribers/SubscriberDetails";
import {
  subscriberRequest,
  SubscriberRequestError,
  type Subscriber,
} from "@/components/features/subscribers/subscriber-client";
import SubscriptionForm, { loadSubscriptionTariffs, subscriptionBillingMonth, type SubscriptionValues, type SubscriptionErrors, type TariffOptionsState } from "@/components/features/subscribers/SubscriptionForm";
import SubscriberAccountForm, { validateSubscriberAccount, type SubscriberAccountValues, type SubscriberAccountErrors } from "@/components/features/subscribers/SubscriberAccountForm";

import { completeOnboarding, emptyOnboardingValues, submitOnboarding } from "@/components/features/subscribers/onboarding-client";

const emptyCustomer: SubscriberValues = { fullName: "", phoneNumber: "", address: "", buildingId: "", routeId: "" };
function getSubscriberErrorMessage(error: unknown, fallback: string) {
  if (error instanceof SubscriberRequestError) {
    if (error.status === 401) {
      return "Your session has expired. Please sign in again.";
    }

    if (error.status === 403) {
      return "You don't have permission to manage subscribers.";
    }

    return error.message;
  }

  return error instanceof Error ? error.message : fallback;
}

export default function SubscriberManagementPage() {
  const [open, setOpen] = useState(false);
  const [registering, setRegistering] = useState(false);
  const registerLock = useRef(false);
  const [registrationError, setRegistrationError] = useState("");
  const [registrationSuccess, setRegistrationSuccess] = useState("");
  const [accountErrors, setAccountErrors] = useState<SubscriberAccountErrors>({});
  const [subscriptionErrors, setSubscriptionErrors] = useState<SubscriptionErrors>({});
  const [customer, setCustomer] = useState<SubscriberValues>(emptyCustomer);
  const [places, setPlaces] = useState<PlaceState>({ kind: "loading" });
  const [subscribers, setSubscribers] = useState<Subscriber[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const listRequest = useRef(0);
  const [listFailed, setListFailed] = useState(false);
const [listError, setListError] = useState("");
const [listErrorStatus, setListErrorStatus] = useState<number | null>(null);
const [error, setError] = useState("");
  const [editing, setEditing] = useState<Subscriber | null>(null);
  const [errors, setErrors] = useState<SubscriberErrors>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [details, setDetails] = useState<Subscriber | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [subscriptions, setSubscriptions] = useState<{ kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; data: SubscriptionSummary[] }>({ kind: "loading" });
  async function refreshList() {
  const requestId = ++listRequest.current;
  setListLoading(true);

  try {
    const data = await subscriberRequest<Subscriber[]>("/api/subscribers");

    if (requestId === listRequest.current) {
      setSubscribers(data);
      setListFailed(false);
      setListError("");
      setListErrorStatus(null);
    }
  } catch (e) {
    if (requestId === listRequest.current) {
      setListFailed(true);
      setListError(
        getSubscriberErrorMessage(e, "Unable to load subscribers."),
      );
      setListErrorStatus(
        e instanceof SubscriberRequestError ? e.status : null,
      );
    }
  } finally {
    if (requestId === listRequest.current) {
      setListLoading(false);
    }
  }
}

useEffect(() => {
  const controller = new AbortController();

  Promise.all([
    subscriberRequest<Place[]>("/api/buildings", {
      signal: controller.signal,
    }),
    subscriberRequest<Place[]>("/api/routes", {
      signal: controller.signal,
    }),
  ])
    .then(([buildings, routes]) => {
      setPlaces({ kind: "ready", buildings, routes });
    })
    .catch((e) => {
      if (!controller.signal.aborted) {
        setPlaces({
          kind: "error",
          message: getSubscriberErrorMessage(
            e,
            "Unable to load buildings and routes.",
          ),
        });
      }
    });

  const requestId = ++listRequest.current;

  subscriberRequest<Subscriber[]>("/api/subscribers", {
    signal: controller.signal,
  })
    .then((data) => {
      if (!controller.signal.aborted && requestId === listRequest.current) {
        setSubscribers(data);
        setListFailed(false);
        setListError("");
        setListErrorStatus(null);
      }
    })
    .catch((e) => {
      if (!controller.signal.aborted && requestId === listRequest.current) {
        setListFailed(true);
        setListError(
          getSubscriberErrorMessage(e, "Unable to load subscribers."),
        );
        setListErrorStatus(
          e instanceof SubscriberRequestError ? e.status : null,
        );
      }
    })
    .finally(() => {
      if (!controller.signal.aborted && requestId === listRequest.current) {
        setListLoading(false);
      }
    });

  return () => controller.abort();
}, []);

  async function viewSubscriber(subscriber: Subscriber) {
    setDetailLoading(true); setDetails(null); setError("");
    try {
      const detail = await subscriberRequest<Subscriber>(`/api/subscribers/${subscriber.id}`);
      setDetails(detail); setSubscriptions({ kind: "loading" });
      try { setSubscriptions({ kind: "ready", data: await subscriberRequest<SubscriptionSummary[]>(`/api/subscriptions?subscriberId=${encodeURIComponent(subscriber.id)}`) }); }
      catch (e) { setSubscriptions({ kind: "error", message: e instanceof Error ? e.message : "Unable to load subscriptions." }); }
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to load subscriber details."); }
    finally { setDetailLoading(false); }
  }
  function editSubscriber(subscriber: Subscriber) {
    setOpen(false); setDetails(null); setEditing(subscriber); setErrors({}); setError("");
    setCustomer({ fullName: subscriber.fullName, phoneNumber: subscriber.phoneNumber, address: subscriber.address, buildingId: subscriber.buildingId, routeId: subscriber.routeId });
  }
  async function saveSubscriber() {
    if (!editing) return;
    const validation = validateSubscriber(customer); setErrors(validation);
    if (Object.keys(validation).length) return;
    const payload: Partial<SubscriberValues> = {};
    for (const key of Object.keys(customer) as (keyof SubscriberValues)[]) if (customer[key].trim() !== editing[key]) payload[key] = customer[key].trim();
    if (!Object.keys(payload).length) { setEditing(null); return; }
    setBusyId(editing.id); setError("");
    try { await subscriberRequest(`/api/subscribers/${editing.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }); setEditing(null); await refreshList(); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to update subscriber."); }
    finally { setBusyId(null); }
  }
  async function deactivate(subscriber: Subscriber) {
    const active = !subscriber.isActive;
    if (!active && !window.confirm(`Deactivate ${subscriber.fullName}? Historical records will be retained.`)) return;
    setBusyId(subscriber.id); setError("");
    try { await subscriberRequest(`/api/subscribers/${subscriber.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive: active }) }); setDetails(null); await refreshList(); setRegistrationSuccess(`Subscriber ${active ? "reactivated" : "deactivated"} successfully.`); }
    catch (e) { setError(e instanceof Error ? e.message : "Unable to update subscriber status."); }
    finally { setBusyId(null); }
  }
  const [accountTarget, setAccountTarget] = useState<Subscriber | null>(null);
  async function createAccount() {
    if (!accountTarget) return;
    const validation = validateSubscriberAccount(account); setAccountErrors(validation);
    if (Object.keys(validation).length) return;
    setBusyId(accountTarget.id); setError("");
    try {
      await subscriberRequest(`/api/subscribers/${accountTarget.id}/account`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: account.email, password: account.password }) });
      setAccountTarget(null); setAccount({ email: "", password: "", confirmPassword: "" }); await refreshList();
      setRegistrationSuccess("Login account created. Share the initial credentials manually.");
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to create login account."); }
    finally { setBusyId(null); }
  }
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

  async function registerSubscriber() {
    await submitOnboarding({ customer, subscription, account }, tariffResult, registerLock, {
      onValidation: (validation) => { setErrors(validation.customer); setAccountErrors(validation.account); setSubscriptionErrors(validation.subscription); },
      onLoading: setRegistering,
      onError: setRegistrationError,
      onSuccess: () => completeOnboarding({
        reset: () => {
          const cleared = emptyOnboardingValues();
          setCustomer(cleared.customer);
          setSubscription(cleared.subscription);
          setAccount(cleared.account);
          setTariffResult(null); setErrors({}); setAccountErrors({}); setSubscriptionErrors({});
        },
        close: () => setOpen(false),
        notify: () => setRegistrationSuccess("Subscriber registered successfully. Share the initial credentials manually."),
        refresh: refreshList,
      }),
    });
  }

  return <main className="wp-container py-8 sm:py-10">
    <div className="wp-page-header gap-5">
      <div><h1 className="wp-page-title">Subscriber Management</h1><p className="wp-page-description max-w-2xl">Manage subscriber records and prepare new service registrations.</p></div>
      <Button leftIcon={<Plus size={18} />} onClick={() => { setCustomer(emptyCustomer); setErrors({}); setAccountErrors({}); setSubscriptionErrors({}); setRegistrationError(""); setRegistrationSuccess(""); setOpen(true); setEditing(null); }} disabled={open || registering}>New subscriber</Button>
    </div>
    {registrationSuccess && <div className="mb-6"><Alert variant="success" message={registrationSuccess} /></div>}
    {open && <Card className="mb-6"><CardContent>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-xl">New subscriber</h2><p className="mt-1 text-sm text-[var(--color-text-secondary)]">Customer, subscription and account details will be submitted together.</p></div><Button variant="ghost" disabled={registering} onClick={() => { setOpen(false); setCustomer(emptyCustomer); setTariffResult(null); setSubscription({ amperage: "", startDate: "" }); setAccount({ email: "", password: "", confirmPassword: "" }); }}>Close</Button></div>
      <Alert variant="info" message="The operator will share the initial credentials manually." />
      {registrationError && <div className="mt-4"><Alert variant="danger" title="Unable to register subscriber" message={registrationError} /></div>}
      <div className="mt-6 space-y-6">
        <SubscriberForm value={customer} onChange={setCustomer} places={places} errors={errors} disabled={registering} />
        <SubscriptionForm value={subscription} onChange={(next) => {
          if (subscriptionBillingMonth(next.startDate) !== billingMonth) setTariffResult(null);
          setSubscription(next);
        }} tariffs={tariffs} errors={subscriptionErrors} disabled={registering} />
        <div className="border-t border-[var(--color-border)] pt-6"><SubscriberAccountForm value={account} onChange={setAccount} errors={accountErrors} disabled={registering} /></div>
        <div className="flex flex-wrap items-center gap-3 border-t border-[var(--color-border)] pt-5"><Button onClick={registerSubscriber} loading={registering} disabled={places.kind !== "ready"}>Create subscriber</Button></div>
      </div>
    </CardContent></Card>}
    <Card><CardContent><h2 className="text-xl">Subscribers</h2>
     {error && (
  <div className="mt-4">
    <Alert variant="danger" message={error} />
  </div>
)}

{listError && (
  <div className="mt-4 space-y-3">
    <Alert variant="danger" message={listError} />

    {listErrorStatus === 401 ? (
      <a
        href="/login"
        className="inline-flex text-sm font-medium underline"
      >
        Sign in again
      </a>
    ) : listErrorStatus === 403 ? null : (
      <Button variant="secondary" onClick={refreshList}>
        Retry loading subscribers
      </Button>
    )}
  </div>
)}
      {accountTarget && <div className="mt-5 space-y-4"><h3 className="text-lg">Add login for {accountTarget.fullName}</h3><SubscriberAccountForm value={account} onChange={setAccount} errors={accountErrors} disabled={!!busyId} /><div className="flex gap-3"><Button onClick={createAccount} loading={!!busyId}>Create account</Button><Button variant="secondary" disabled={!!busyId} onClick={() => { setAccountTarget(null); setAccount({ email: "", password: "", confirmPassword: "" }); }}>Cancel</Button></div></div>}
      {editing && <div className="mt-5 space-y-4"><h3 className="text-lg">Edit subscriber</h3><SubscriberForm value={customer} onChange={setCustomer} places={places} errors={errors} loading={!!busyId} currentRoute={editing.route} /><div className="flex gap-3"><Button onClick={saveSubscriber} loading={!!busyId} disabled={places.kind !== "ready"}>Save changes</Button><Button variant="secondary" disabled={!!busyId} onClick={() => { setEditing(null); setCustomer(emptyCustomer); }}>Cancel</Button></div></div>}
      {detailLoading && !details && <p role="status">Loading subscriber details...</p>}
      {details && <div className="mt-5"><SubscriberDetails subscriber={details} subscriptions={subscriptions} onClose={() => setDetails(null)} /></div>}
      <div className="mt-5 border-t border-[var(--color-border)]">
  {!listFailed && (
    <SubscriberTable
      subscribers={subscribers}
      loading={listLoading}
      busyId={busyId || (detailLoading || registering ? "details" : null)}
      onView={viewSubscriber}
      onEdit={editSubscriber}
      onDeactivate={deactivate}
      onAccount={(subscriber) => {
        setAccountTarget(subscriber);
        setAccount({ email: "", password: "", confirmPassword: "" });
        setAccountErrors({});
        setError("");
      }}
    />
  )}
</div></CardContent></Card>
  </main>;
}
