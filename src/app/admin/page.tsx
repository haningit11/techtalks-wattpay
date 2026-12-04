import { connection } from "next/server";
import { Suspense } from "react";
import CollectionDashboard from "@/components/features/dashboard/CollectionDashboard";

async function DashboardLoader() {
  await connection();
  return <CollectionDashboard initialMonth={new Date().toISOString().slice(0, 7)} />;
}

export default function AdminPage() {
  return (
    <main className="wp-container py-8 [overflow-wrap:anywhere]">
      <div className="wp-page-header">
        <div>
          <h1 className="wp-page-title">Admin dashboard</h1>
          <p className="wp-page-description">
            Manage subscribers, readings, tariffs and bills for your generator.
          </p>
        </div>
      </div>
      <Suspense fallback={<p role="status">Loading collection dashboard...</p>}>
        <DashboardLoader />
      </Suspense>
    </main>
  );
}
