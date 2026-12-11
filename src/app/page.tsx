import { connection } from "next/server";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CreditCard, Gauge, Receipt, Zap } from "lucide-react";
import { auth } from "@/auth";
import { getRoleHomePage } from "@/server/auth/routes";

async function HomeContent() {
  await connection();
  const session = await auth();
  // Signed-in users: same role-based redirect as before (unchanged)
  if (session?.user?.role) redirect(getRoleHomePage(session.user.role));
  // Signed-out visitors: short landing section
  return <Landing />;
}

const FEATURES = [
  {
    icon: Gauge,
    title: "Meter readings",
    text: "Readers submit monthly readings from their phone, and unusual readings are flagged for review.",
  },
  {
    icon: Receipt,
    title: "Monthly bills",
    text: "Bills are calculated from the month's tariff, with every charge shown in the breakdown.",
  },
  {
    icon: CreditCard,
    title: "Payments & receipts",
    text: "Collectors record full or partial payments, and every payment gets its own receipt.",
  },
];

function Landing() {
  return (
    <main className="wp-container flex min-h-[80vh] flex-col justify-center gap-10 py-12">
      <section className="grid max-w-2xl gap-4">
        <p className="flex items-center gap-2 font-semibold">
          <Zap aria-hidden className="h-5 w-5" /> WattPay
        </p>
        <h1 className="wp-page-title">Electricity billing for private generators</h1>
        <p className="wp-page-description">
          Readings, bills and payments in one place, so operators, staff and subscribers always see
          the same numbers.
        </p>
        <div>
          <Link href="/login" className="wp-button wp-button-primary inline-flex">
            Sign in
          </Link>
        </div>
        <p className="wp-text-secondary text-sm">Accounts are created by your generator operator.</p>
      </section>

      <ul className="grid gap-4 sm:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <li key={title} className="grid gap-2 rounded-lg border p-4">
            <Icon aria-hidden className="h-5 w-5" />
            <h2 className="font-semibold">{title}</h2>
            <p className="wp-text-secondary text-sm">{text}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}

export default function Home() {
  return (
    <Suspense
      fallback={
        <p className="wp-container wp-text-secondary py-12" role="status" aria-live="polite">
          Loading…
        </p>
      }
    >
      <HomeContent />
    </Suspense>
  );
}