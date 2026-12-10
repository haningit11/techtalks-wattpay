import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { auth } from "@/auth";
import { billFilterSchema } from "@/lib/validators/bill.schema";
import { listBills } from "@/server/services/billing.service";
import { BillGenerationPanel } from "@/components/features/bills/BillGenerationPanel";
import { BillTable } from "@/components/features/bills/BillTable";
import { BillFilters } from "@/components/features/bills/BillFilters";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

// The page itself stays synchronous (needed for cacheComponents).
// Everything that reads live data (login, database) happens inside <Suspense>.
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
      <div className="grid gap-8">
        <BillGenerationPanel />
        {/* LOADING state while the bills arrive */}
        <Suspense
          fallback={
            <p className="wp-text-secondary" role="status" aria-live="polite">
              Loading bills…
            </p>
          }
        >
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

  // admin/layout.tsx already sends non-Operators away; this shows a clear message just in case
  const session = await auth();
  const user = session?.user as { id?: string; role?: string } | undefined;
  if (!user?.id || user.role !== "OPERATOR") {
    // UNAUTHORIZED state
    return (
      <StateMessage title="You do not have access to these bills">
        Only Operators can review bills. Please sign in with an Operator account.
      </StateMessage>
    );
  }

  const params = await searchParams;
  const month = first(params.month) || undefined; // "2026-11" from the month picker
  const status = first(params.status) || undefined;

  const filter = billFilterSchema.safeParse({
    billingMonth: month ? `${month}-01` : undefined,
    status,
  });

  let bills: Awaited<ReturnType<typeof listBills>> = [];
  if (filter.success) {
    try {
      bills = await listBills(filter.data, { id: user.id, role: user.role });
    } catch (error) {
      console.error("Failed to load bills:", error); // real error, server side only
      // ERROR state (generic message for the user)
      return (
        <section className="grid gap-4">
          <h2 className="text-xl">Generated bills</h2>
          <BillFilters month={month} status={status} />
          <StateMessage title="Something went wrong">
            Bills could not be loaded. Please refresh the page. If it keeps happening, try again in a few minutes.
          </StateMessage>
        </section>
      );
    }
  }

  return (
    <section className="grid gap-4">
      <h2 className="text-xl">Generated bills</h2>
      <BillFilters month={month} status={status} />
      {!filter.success && (
        <p role="alert" className="text-red-700">
          Invalid filter. Please choose again.
        </p>
      )}
      <BillTable bills={bills} filtered={Boolean(month || status)} />
    </section>
  );
}

// Message box used by the error and unauthorized states
function StateMessage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section role="alert" className="grid gap-2 rounded-lg border p-4">
      <h2 className="text-lg">{title}</h2>
      <p className="wp-text-secondary">{children}</p>
    </section>
  );
}