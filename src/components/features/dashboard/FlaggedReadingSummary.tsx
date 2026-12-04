import Link from "next/link";
import { Card, CardContent, CardHeader } from "@/ui/components/containers/Card";
import Alert from "@/ui/components/feedback/Alert";

export interface FlaggedReadingSummaryProps {
  count: number;
  loading?: boolean;
  showReadingsLink?: boolean;
}

export default function FlaggedReadingSummary({ count, loading = false, showReadingsLink = false }: FlaggedReadingSummaryProps) {
  return (
    <Card>
      <CardHeader><h2 className="font-semibold text-[var(--color-text)]">Flagged readings</h2></CardHeader>
      <CardContent>
        {loading ? <p role="status">Loading flagged readings...</p> : count > 0 ? (
          <Alert variant="warning" title={`${count} unresolved flagged ${count === 1 ? "reading" : "readings"}`} message="Review these readings for the selected billing month." />
        ) : <p className="text-sm text-[var(--color-text-secondary)]">No unresolved flagged readings for this month.</p>}
        {showReadingsLink && !loading && <Link href="/admin/readings" className="mt-4 inline-block text-sm font-medium text-[var(--color-blue)]">View readings</Link>}
      </CardContent>
    </Card>
  );
}
