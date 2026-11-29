import Button from "@/ui/components/actions/Button";
import type { Subscriber } from "./subscriber-client";
export type SubscriptionSummary = { id: string; amperage: string; startDate: string; endDate: string | null; status: string };
export default function SubscriberDetails({ subscriber, subscriptions, onClose }: { subscriber: Subscriber; subscriptions: { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; data: SubscriptionSummary[] }; onClose: () => void }) {
  return <section aria-labelledby="subscriber-details-title" className="space-y-4 rounded-lg border border-[var(--color-border)] p-4"><div className="flex justify-between gap-4"><h3 id="subscriber-details-title" className="text-lg">Subscriber details</h3><Button variant="ghost" onClick={onClose}>Close details</Button></div>
    <dl className="grid gap-3 sm:grid-cols-2">{[["Full name", subscriber.fullName], ["Phone number", subscriber.phoneNumber], ["Address", subscriber.address], ["Building", subscriber.building.name], ["Collection route", subscriber.route.name], ["Status", subscriber.isActive ? "Active" : "Inactive"], ["Login account", subscriber.userId ? "Linked" : "Not linked"]].map(([label, value]) => <div key={label}><dt className="font-semibold">{label}</dt><dd>{value}</dd></div>)}</dl>
    <h4 className="font-semibold">Subscriptions</h4>{subscriptions.kind === "loading" ? <p role="status">Loading subscriptions...</p> : subscriptions.kind === "error" ? <p role="alert">{subscriptions.message}</p> : subscriptions.data.length ? <ul>{subscriptions.data.map((item) => <li key={item.id}>{item.amperage} A — {item.status} — {item.startDate.slice(0, 10)}{item.endDate ? ` to ${item.endDate.slice(0, 10)}` : ""}</li>)}</ul> : <p>No subscriptions found.</p>}
  </section>;
}
