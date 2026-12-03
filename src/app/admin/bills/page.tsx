import { Suspense } from "react";
import { auth } from "@/auth";
import { listBills } from "@/server/services/billing.service";
import { BillGenerationPanel } from "@/components/features/bills/BillGenerationPanel";
import { BillTable } from "@/components/features/bills/BillTable";

// Only Operators reach this page: admin/layout.tsx already checks the role.
export default function BillsAdminPage() {
  return (
    <main className="wp-container">
      <header className="wp-page-header">
        <h1 className="wp-page-title">Bills</h1>
        <p className="wp-page-description">
          Generate monthly bills from approved readings and tariffs, and review each bill's breakdown.
        </p>
      </header>
      <div style={{ display: "grid", gap: "2rem" }}>
        <BillGenerationPanel />
        <Suspense fallback={<p className="wp-text-secondary">Loading bills…</p>}>
          <BillsList />
        </Suspense>
      </div>
    </main>
  );
}

async function BillsList() {
  const session = await auth();
  const user = session!.user; // the admin layout already guaranteed a signed-in Operator
  const bills = await listBills({}, { id: user.id, role: user.role });
  return (
    <section style={{ display: "grid", gap: "1rem" }}>
      <h2>Generated bills</h2>
      <BillTable bills={bills} />
    </section>
  );
}