"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Building2, CircleDollarSign, ClipboardCheck, FileText, LayoutDashboard, Menu, Users, Zap } from "lucide-react";
import { LogoutButton } from "@/components/auth/LogoutButton";

const navigation = [
  { href: "/admin", label: "Dashboard", icon: LayoutDashboard },
  { href: "/admin/subscribers", label: "Subscribers", icon: Users },
  { href: "/admin/routes", label: "Buildings & Routes", icon: Building2 },
  { href: "/admin/readings", label: "Flagged Readings", icon: ClipboardCheck },
  { href: "/admin/tariffs", label: "Tariffs", icon: CircleDollarSign },
  { href: "/admin/bills", label: "Bills", icon: FileText },
];

export function AdminNavigation({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <nav aria-label="Admin navigation" className="space-y-1 px-3 pb-4">
      {navigation.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || (href !== "/admin" && pathname.startsWith(`${href}/`));
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            onClick={onNavigate}
            className={`flex min-h-10 items-center gap-3 rounded-md border-l-2 px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300 ${active ? "border-teal-400 bg-white/5 !text-teal-300" : "border-transparent !text-slate-300 hover:bg-white/5 hover:!text-white"}`}>
            <Icon size={18} strokeWidth={1.8} aria-hidden="true" className={`shrink-0 ${active ? "text-teal-400" : "text-slate-400"}`} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

export default function AdminSidebar({ fullName }: { fullName: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <aside className="relative bg-[var(--color-primary-dark)] text-white shadow-sm lg:sticky lg:top-0 lg:h-screen lg:w-60 lg:shrink-0">
      <button type="button" aria-expanded={open} aria-controls="admin-sidebar-content" onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-teal-300 lg:hidden">
        <Menu size={19} aria-hidden="true" /> Admin menu
      </button>
      <div id="admin-sidebar-content" className={`${open ? "flex" : "hidden"} absolute left-0 top-full z-30 max-h-[calc(100vh-3rem)] w-60 max-w-[100vw] flex-col overflow-y-auto rounded-br-lg border border-white/10 bg-[var(--color-primary-dark)] shadow-lg lg:static lg:flex lg:h-full lg:max-h-none lg:w-full lg:rounded-none lg:border-0 lg:shadow-none`}>
        <div className="hidden border-b border-white/10 px-6 py-5 lg:block">
          <div className="flex items-center gap-2.5">
            <Zap size={20} strokeWidth={2} className="text-teal-400" aria-hidden="true" />
            <span className="text-base font-semibold tracking-tight">WattPay</span>
          </div>
          <p className="mt-1 pl-[30px] text-xs text-slate-400">Operator workspace</p>
        </div>
        <p className="px-6 pb-2 pt-5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Navigation</p>
        <AdminNavigation pathname={pathname} onNavigate={() => setOpen(false)} />
        <div className="mt-auto border-t border-white/10 px-5 py-4">
          <p className="break-words text-sm font-semibold text-white">{fullName}</p>
          <p className="mt-0.5 text-xs text-slate-400">Operator</p>
          <div className="mt-3"><LogoutButton className="!border-white/20 !bg-transparent !text-slate-200 hover:!bg-white/10 hover:!text-white" /></div>
        </div>
      </div>
    </aside>
  );
}
