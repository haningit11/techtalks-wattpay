
import Button from "@/ui/components/actions/Button";
import type { Subscriber } from "./subscriber-client";

type Props = {
  subscribers: Subscriber[];
  loading: boolean;
  busyId: string | null;
  onView: (subscriber: Subscriber) => void;
  onEdit: (subscriber: Subscriber) => void;
  onDeactivate: (subscriber: Subscriber) => void;
  onAccount: (subscriber: Subscriber) => void;
};

export default function SubscriberTable({
  subscribers,
  loading,
  busyId,
  onView,
  onEdit,
  onDeactivate,
  onAccount,
}: Props) {
  if (loading) {
    return <p role="status" className="py-8">Loading subscribers...</p>;
  }

  if (!subscribers.length) {
    return <p className="py-8 wp-text-secondary">No subscribers yet.</p>;
  }

  return (
    <>
      <div className="grid gap-3 md:hidden">
        {subscribers.map((subscriber) => (
          <article
            key={subscriber.id}
            className="min-w-0 space-y-3 rounded-lg border border-[var(--color-border)] p-4"
          >
            <div className="min-w-0">
              <h3 className="break-words font-semibold">{subscriber.fullName}</h3>
              <p className="break-all text-sm wp-text-secondary">
                {subscriber.phoneNumber}
              </p>
            </div>

            <dl className="grid min-w-0 grid-cols-1 gap-2 text-sm">
              <div className="min-w-0">
                <dt className="font-semibold">Address</dt>
                <dd className="break-words">{subscriber.address}</dd>
              </div>
              <div>
                <dt className="font-semibold">Building</dt>
                <dd className="break-words">{subscriber.building.name}</dd>
              </div>
              <div>
                <dt className="font-semibold">Collection route</dt>
                <dd className="break-words">{subscriber.route.name}</dd>
              </div>
              <div>
                <dt className="font-semibold">Status</dt>
                <dd>{subscriber.isActive ? "Active" : "Inactive"}</dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2 border-t border-[var(--color-border)] pt-3">
              <Button size="sm" variant="secondary" onClick={() => onView(subscriber)} disabled={!!busyId} aria-label={`View details for ${subscriber.fullName}`}>
                View
              </Button>
              <Button size="sm" variant="secondary" onClick={() => onEdit(subscriber)} disabled={!!busyId} aria-label={`Edit ${subscriber.fullName}`}>
                Edit
              </Button>
              {subscriber.isActive && !subscriber.userId && (
                <Button size="sm" variant="secondary" disabled={!!busyId} onClick={() => onAccount(subscriber)}>
                  Add login
                </Button>
              )}
              <Button
                size="sm"
                variant={subscriber.isActive ? "danger" : "secondary"}
                loading={busyId === subscriber.id}
                disabled={!!busyId}
                onClick={() => onDeactivate(subscriber)}
                aria-label={`${subscriber.isActive ? "Deactivate" : "Reactivate"} ${subscriber.fullName}`}
              >
                {subscriber.isActive ? "Deactivate" : "Reactivate"}
              </Button>
            </div>
          </article>
        ))}
      </div>

      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              {["Full name", "Phone number", "Address", "Building", "Collection route", "Status", "Actions"].map((heading) => (
                <th className="p-3" key={heading} scope="col">{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {subscribers.map((subscriber) => (
              <tr key={subscriber.id} className="border-t border-[var(--color-border)]">
                <td className="p-3">{subscriber.fullName}</td>
                <td className="p-3">{subscriber.phoneNumber}</td>
                <td className="p-3">{subscriber.address}</td>
                <td className="p-3">{subscriber.building.name}</td>
                <td className="p-3">{subscriber.route.name}</td>
                <td className="p-3">{subscriber.isActive ? "Active" : "Inactive"}</td>
                <td className="p-3">
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => onView(subscriber)} disabled={!!busyId} aria-label={`View details for ${subscriber.fullName}`}>
                      View
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => onEdit(subscriber)} disabled={!!busyId} aria-label={`Edit ${subscriber.fullName}`}>
                      Edit
                    </Button>
                    {subscriber.isActive && !subscriber.userId && (
                      <Button size="sm" variant="secondary" disabled={!!busyId} onClick={() => onAccount(subscriber)}>
                        Add login
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant={subscriber.isActive ? "danger" : "secondary"}
                      loading={busyId === subscriber.id}
                      disabled={!!busyId}
                      onClick={() => onDeactivate(subscriber)}
                      aria-label={`${subscriber.isActive ? "Deactivate" : "Reactivate"} ${subscriber.fullName}`}
                    >
                      {subscriber.isActive ? "Deactivate" : "Reactivate"}
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
