import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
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

// The page itself stays synchronous (needed for cacheComponents).
// Everything that reads live data (login, database) happens inside <Suspense>.
export default function RoutesAdminPage() {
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

      {/* LOADING state while the data arrives */}
      <Suspense
        fallback={
          <p className="wp-text-secondary" role="status" aria-live="polite">
            Loading…
          </p>
        }
      >
        <RoutesContent />
      </Suspense>
    </main>
  );
}

async function RoutesContent() {
  await connection();

  // admin/layout.tsx already sends non-Operators away; this shows a clear message just in case
  const session = await auth();
  const role = (session?.user as { role?: string } | undefined)?.role;
  if (role !== "OPERATOR") {
    // UNAUTHORIZED state
    return (
      <StateMessage title="You do not have access to this page">
        Only Operators can manage buildings, routes and staff assignments. Please sign in with an
        Operator account.
      </StateMessage>
    );
  }

  // Load everything at the same time, straight from the database (server side)
  let data;
  try {
    data = await Promise.all([
      listBuildings(),
      listRoutes(),
      listAssignments(),
      listAssignableStaff(),
    ]);
  } catch (error) {
    console.error("Failed to load buildings and routes:", error); // real error, server side only
    // ERROR state (generic message for the user)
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
        {staff.length === 0 ? (
          <EmptyMessage>No Meter Readers or Payment Collectors exist yet.</EmptyMessage>
        ) : activeRoutes.length === 0 && assignments.length === 0 ? (
          <EmptyMessage>Add an active route before assigning staff.</EmptyMessage>
        ) : (
          <>
            {activeRoutes.length === 0 && (
              <EmptyMessage>
                All routes are inactive. Existing assignments are still shown; activate a route to
                add new ones.
              </EmptyMessage>
            )}
            <div className="overflow-x-auto">
              <AssignmentForm staff={staff} routes={activeRoutes} assignments={assignments} />
            </div>
          </>
        )}
      </section>
    </div>
  );
}

// Small message boxes used by the empty, error and unauthorized states
function StateMessage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section role="alert" className="grid gap-2 rounded-lg border p-4">
      <h2 className="text-lg">{title}</h2>
      <p className="wp-text-secondary">{children}</p>
    </section>
  );
}

function EmptyMessage({ children }: { children: ReactNode }) {
  return <p className="wp-text-secondary rounded-lg border border-dashed p-4">{children}</p>;
}