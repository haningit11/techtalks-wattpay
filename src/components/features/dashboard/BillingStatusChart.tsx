import { Card, CardContent, CardHeader } from "@/ui/components/containers/Card";

export interface BillingStatusChartProps {
  counts: { UNPAID: number; PARTIALLY_PAID: number; PAID: number };
  loading?: boolean;
}

const statuses = [
  { key: "UNPAID", label: "Unpaid", color: "bg-[var(--color-danger)]" },
  { key: "PARTIALLY_PAID", label: "Partially paid", color: "bg-[var(--color-warning)]" },
  { key: "PAID", label: "Paid", color: "bg-[var(--color-success)]" },
] as const;

export default function BillingStatusChart({ counts, loading = false }: BillingStatusChartProps) {
  const total = counts.UNPAID + counts.PARTIALLY_PAID + counts.PAID;
  return (
    <Card>
      <CardHeader><h2 className="font-semibold text-[var(--color-text)]">Billing status</h2></CardHeader>
      <CardContent>
        {loading ? <p role="status">Loading billing statuses...</p> : (
          <>
            {total === 0 && <p className="mb-4 text-sm text-[var(--color-text-secondary)]">No bills for this month.</p>}
            <ul className="space-y-4">
              {statuses.map(({ key, label, color }) => {
                const count = counts[key];
                const percentage = total === 0 ? 0 : (count / total) * 100;
                return (
                  <li key={key}>
                    <div className="mb-1 flex justify-between gap-3 text-sm"><span>{label}</span><span>{count}</span></div>
                    <div role="progressbar" aria-label={`${label}: ${count} of ${total} bills`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(percentage)} className="h-2 overflow-hidden rounded-full bg-[var(--color-surface-secondary)]">
                      <div className={`h-full rounded-full ${color}`} style={{ width: `${percentage}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </CardContent>
    </Card>
  );
}
