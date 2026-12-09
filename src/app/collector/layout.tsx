import type { ReactNode } from "react";
import { RoleLayout } from "@/components/auth/RoleLayout";
import { CollectorIdentityProvider } from "@/components/features/payments/CollectorIdentity";

export default function Layout({ children }: { children: ReactNode }) {
  return <RoleLayout role="PAYMENT_COLLECTOR" renderAuthorized={(user, content) => <CollectorIdentityProvider name={user.fullName}>{content}</CollectorIdentityProvider>}>{children}</RoleLayout>;
}
