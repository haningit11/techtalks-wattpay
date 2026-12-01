import type { ReactNode } from "react";
import { RoleLayout } from "@/components/auth/RoleLayout";
import AdminShell from "@/components/layout/AdminShell";

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <RoleLayout role="OPERATOR" renderAuthorized={(user, content) => <AdminShell fullName={user.fullName}>{content}</AdminShell>}>
      {children}
    </RoleLayout>
  );
}
