import type { ReactNode } from "react";
import AdminSidebar from "./AdminSidebar";

export default function AdminShell({ children, fullName }: { children: ReactNode; fullName: string }) {
  return (
    <div className="min-h-screen bg-[var(--color-background)] lg:flex">
      <AdminSidebar fullName={fullName} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
