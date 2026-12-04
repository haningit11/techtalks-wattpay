import { connection } from "next/server";
import { Suspense } from "react";
import CollectionDashboard from "@/components/features/dashboard/CollectionDashboard";

async function DashboardLoader() {
  await connection();
  return <CollectionDashboard initialMonth={new Date().toISOString().slice(0, 7)} />;
}

export default function AdminPage() {
  return (
    <main className="wp-container py-8 sm:py-10 [overflow-wrap:anywhere]">
      <Suspense fallback={<p role="status">Loading collection dashboard...</p>}>
        <DashboardLoader />
      </Suspense>
    </main>
  );
}
