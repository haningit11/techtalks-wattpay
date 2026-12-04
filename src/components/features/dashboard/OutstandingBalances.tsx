import { Card, CardContent, CardHeader } from "@/ui/components/containers/Card";

export interface OutstandingBalance {
  currency: string;
  /** Display-ready decimal string supplied by the parent. */
  amount: string;
}

export interface OutstandingBalancesProps {
  balances: OutstandingBalance[];
  loading?: boolean;
}

export default function OutstandingBalances({ balances, loading = false }: OutstandingBalancesProps) {
  return (
    <Card>
      <CardHeader><h2 className="font-semibold text-[var(--color-text)]">Outstanding balances</h2></CardHeader>
      <CardContent>
        {loading ? <p role="status">Loading outstanding balances...</p> : balances.length === 0 ? (
          <p className="text-sm text-[var(--color-text-secondary)]">No outstanding balances to display.</p>
        ) : (
          <dl className="space-y-3">
            {balances.map(({ currency, amount }) => (
              <div key={currency} className="flex flex-wrap justify-between gap-2">
                <dt>Outstanding</dt>
                  <dd className="font-semibold text-[var(--color-text)]">
                   {currency} {amount}
                  </dd>
              </div>
            ))}
          </dl>
        )}
      </CardContent>
    </Card>
  );
}
