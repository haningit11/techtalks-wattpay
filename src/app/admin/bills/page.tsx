import { Suspense } from "react";
import { connection } from "next/server";
import { auth } from "@/auth";
import { billFilterSchema } from "@/lib/validators/bill.schema";
import { listBills } from "@/server/services/billing.service";
import { BillGenerationPanel } from "@/components/features/bills/BillGenerationPanel";
import { BillTable } from "@/components/features/bills/BillTable";
import { BillFilters } from "@/components/features/bills/BillFilters";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// Only Operators reach this page: admin/layout.tsx already checks the role.
export default function BillsAdminPage({ searchParams }: { searchParams: SearchParams }) {
  return (
    <main className="wp-container py-8 sm:py-10">
      <header className="wp-page-header">
        <div>
          <h1 className="wp-page-title">Bills</h1>
          <p className="wp-page-description">
            Generate monthly bills from approved readings and tariffs, and review each bill&apos;s breakdown.
          </p>
        </div>
      </header>
      <div style={{ display: "grid", gap: "2rem" }}>
        <BillGenerationPanel />
        <Suspense fallback={<p className="wp-text-secondary">Loading bills…</p>}>
          <BillsList searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

// ?status=A&status=B arrives as a list: keep only the first value
function first(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

async function BillsList({ searchParams }: { searchParams: SearchParams }) {
  await connection();
  const params = await searchParams;
  const month = first(params.month) || undefined; // "2026-11" from the month picker
  const status = first(params.status) || undefined;

  const filter = billFilterSchema.safeParse({
    billingMonth: month ? `${month}-01` : undefined,
    status,
  });

  const session = await auth();
  const user = session!.user; // the admin layout already guaranteed a signed-in Operator
  const bills = filter.success ? await listBills(filter.data, { id: user.id, role: user.role }) : [];

  return (
    <section style={{ display: "grid", gap: "1rem" }}>
      <h2 className="text-xl">Generated bills</h2>
      <BillFilters month={month} status={status} />
      {!filter.success && <p role="alert" style={{ color: "#b91c1c" }}>Invalid filter. Please choose again.</p>}
      <BillTable bills={bills} />
    </section>
  );
}
