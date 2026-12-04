
import { connection } from "next/server";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { FileText, ReceiptText } from "lucide-react";

import { auth } from "@/auth";
import { getRoleHomePage } from "@/server/auth/routes";

import SubscriberBillHistory from "@/components/features/bills/SubscriberBillHistory";
import SubscriberPaymentHistory from "@/components/features/payments/SubscriberPaymentHistory";

import "@/styles/portal.css";

async function SubscriberPortalContent() {
  await connection();

  const user = (await auth())?.user;

  if (!user?.role) {
    redirect("/login");
  }

  if (user.role !== "SUBSCRIBER") {
    redirect(getRoleHomePage(user.role));
  }

  return (
    <main className="portal-page">
      <div className="portal-container">
        {/* WELCOME HEADER */}
        <header className="portal-welcome">
          <div className="portal-welcome-content">
            <span className="portal-eyebrow">SUBSCRIBER ACCOUNT</span>

            <h1>My Portal</h1>

            <p>
              Welcome to your WattPay account. View your bills and payment
              history in one place.
            </p>
          </div>

          <div className="portal-welcome-icon" aria-hidden="true">
            <FileText size={34} />
          </div>
        </header>

        {/* BILL HISTORY */}
        <section
          aria-labelledby="bill-history-heading"
          className="portal-section"
        >
          <div className="portal-section-heading">
            <div
              className="portal-section-icon portal-section-icon-blue"
              aria-hidden="true"
            >
              <FileText size={21} />
            </div>

            <div>
              <h2 id="bill-history-heading">Bill History</h2>
              <p>Review your monthly electricity bills and balances.</p>
            </div>
          </div>

          <div className="portal-content-card">
            <SubscriberBillHistory />
          </div>
        </section>

        {/* PAYMENT HISTORY */}
        <section
          aria-labelledby="payment-history-heading"
          className="portal-section"
        >
          <div className="portal-section-heading">
            <div
              className="portal-section-icon portal-section-icon-teal"
              aria-hidden="true"
            >
              <ReceiptText size={21} />
            </div>

            <div>
              <h2 id="payment-history-heading">Payment History</h2>
              <p>Keep track of your payments and receipts.</p>
            </div>
          </div>

          <div className="portal-content-card">
            <SubscriberPaymentHistory />
          </div>
        </section>
      </div>
    </main>
  );
}

export default function PortalPage() {
  return (
    <Suspense
      fallback={
        <div className="portal-loading" role="status" aria-live="polite">
          Loading subscriber portal...
        </div>
      }
    >
      <SubscriberPortalContent />
    </Suspense>
  );
}
