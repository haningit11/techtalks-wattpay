import StatCard from "@/ui/components/containers/StatCard";

/** Amounts are decimal-safe, display-ready strings supplied by the parent (for example, "1234.50"). */
export interface CollectionCurrencySummary {
  currency: string;
  totalBilled: string;
  totalCollected: string;
  outstandingBalance: string;
}

export interface CollectionSummaryProps {
  data: CollectionCurrencySummary[];
  loading?: boolean;
}

export default function CollectionSummary({ data, loading = false }: CollectionSummaryProps) {
  if (loading) return <p role="status">Loading collection summary...</p>;
  if (data.length === 0) return <p>No collection summary available for this month.</p>;

  return (
    <section aria-label="Collection summary" className="space-y-4">
      {data.map((item) => (
        <div key={item.currency} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label={`${item.currency} collection summary`}>
          <StatCard title="Total billed" value={`${item.currency} ${item.totalBilled}`} />
          <StatCard title="Payments received during this month" value={`${item.currency} ${item.totalCollected}`} />
          <StatCard title="Outstanding balance" value={`${item.currency} ${item.outstandingBalance}`} />
        </div>
      ))}
    </section>
  );
}
