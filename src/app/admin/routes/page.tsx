import { Suspense, type ReactNode } from "react";
import { auth } from "@/auth";
import { listBuildings } from "@/server/services/building.service";
import {
  listAssignableStaff,
  listAssignments,
  listRoutes,
} from "@/server/services/route.service";
import { BuildingForm } from "@/components/features/routes/BuildingForm";
import { BuildingTable } from "@/components/features/routes/BuildingTable";
import { RouteForm } from "@/components/features/routes/RouteForm";
import { RouteTable } from "@/components/features/routes/RouteTable";
import { AssignmentForm } from "@/components/features/routes/AssignmentForm";

// admin/layout.tsx already sends non-Operators away.
// This page checks again so it can show a clear message instead of a blank screen.
export default async function RoutesAdminPage() {
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;

  return (
    <main className="wp-container py-8 sm:py-10">
      <header className="wp-page-header">
        <div>
          <h1 className="wp-page-title">Buildings & routes</h1>
          <p className="wp-page-description">
            Manage buildings, collection routes and which staff work on each route.
          </p>
        </div>
      </header>

      {role !== "OPERATOR" ? (
        // UNAUTHORIZED state
        <StateMessage title="You do not have access to this page">
          Only Operators can manage buildings, routes and staff assignments. Please sign in with
          an Operator account.
        </StateMessage>
      ) : (
        // LOADING state while the data arrives
        <Suspense
          fallback={
            <p className="wp-text-secondary" role="status" aria-live="polite">
              Loading…
            </p>
          }
        >
          <RoutesContent />
        </Suspense>
      )}
    </main>
  );
}

async function RoutesContent() {
  // Load everything at the same time, straight from the database (server side)
  let data;
  try {
    data = await Promise.all([
      listBuildings(),
      listRoutes(),
      listAssignments(),
      listAssignableStaff(),
    ]);
  } catch {
    // ERROR state
    return (
      <StateMessage title="Something went wrong">
        Buildings and routes could not be loaded. Please refresh the page. If it keeps happening,
        try again in a few minutes.
      </StateMessage>
    );
  }
  const [buildings, routes, assignments, staff] = data;
  const activeRoutes = routes.filter((route) => route.isActive);

  return (
    <div className="grid gap-8">
      <section className="grid gap-4">
        <h2 className="text-xl">Buildings</h2>
        <BuildingForm />
        {buildings.length === 0 ? (
          // EMPTY state
          <EmptyMessage>No buildings yet. Add the first one with the form above.</EmptyMessage>
        ) : (
          // Wide tables scroll inside their own box on a phone, not the whole page
          <div className="overflow-x-auto">
            <BuildingTable buildings={buildings} />
          </div>
        )}
      </section>

      <section className="grid gap-4">
        <h2 className="text-xl">Collection routes</h2>
        <RouteForm />
        {routes.length === 0 ? (
          <EmptyMessage>No collection routes yet. Add the first one with the form above.</EmptyMessage>
        ) : (
          <div className="overflow-x-auto">
            <RouteTable routes={routes} />
          </div>
        )}
      </section>

      <section className="grid gap-4">
        <h2 className="text-xl">Staff assignments</h2>
        {activeRoutes.length === 0 || staff.length === 0 ? (
          <EmptyMessage>
            {activeRoutes.length === 0
              ? "Add an active route before assigning staff."
              : "No Meter Readers or Payment Collectors exist yet."}
          </EmptyMessage>
        ) : (
          <div className="overflow-x-auto">
            <AssignmentForm staff={staff} routes={activeRoutes} assignments={assignments} />
          </div>
        )}
      </section>
    </div>
  );
}

// Small message boxes used by the empty, error and unauthorized states
function StateMessage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section role="alert" className="grid gap-2 rounded-lg border p-4">
      <h2 className="text-lg">{title}</h2>
      <p className="wp-text-secondary">{children}</p>
    </section>
  );
}

function EmptyMessage({ children }: { children: React.ReactNode }) {
  return <p className="wp-text-secondary rounded-lg border border-dashed p-4">{children}</p>;
}