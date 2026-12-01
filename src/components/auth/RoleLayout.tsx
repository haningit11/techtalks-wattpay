import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { prisma } from "@/lib/prisma";
import { getRoleHomePage } from "@/server/auth/routes";
import type { Role } from "@/server/auth/permissions";
import { LogoutButton } from "./LogoutButton";

type RoleLayoutProps = {
  children: ReactNode;
  role: Role;
  renderAuthorized?: (user: { fullName: string }, children: ReactNode) => ReactNode;
};

async function AuthorizedArea({ children, role, renderAuthorized }: RoleLayoutProps) {
  await connection();
  const user = (await auth())?.user;
  if (!user?.role) redirect("/login");
  if (user.role !== role) redirect(getRoleHomePage(user.role));
  if (role === "SUBSCRIBER") {
    const current = user.id && await prisma.user.findUnique({ where: { id: user.id }, select: { role: true, isActive: true, subscriberProfile: { select: { isActive: true } } } });
    if (!current || current.role !== "SUBSCRIBER" || !current.isActive || !current.subscriberProfile?.isActive) redirect("/login");
  }

  if (renderAuthorized) return renderAuthorized(user, children);

  return (
    <>
      <header className="wp-container" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: "1rem" }}>
        <span className="wp-text-secondary wp-text-small">Signed in as {user.fullName}</span>
        <LogoutButton />
      </header>
      {children}
    </>
  );
}

export function RoleLayout({ children, role, renderAuthorized }: RoleLayoutProps) {
  return <Suspense fallback={null}><AuthorizedArea role={role} renderAuthorized={renderAuthorized}>{children}</AuthorizedArea></Suspense>;
}
