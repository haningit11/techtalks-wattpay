"use client";

import { Fragment, useState } from "react";
import { BillDetails, type BillRow } from "./BillDetails";

const STATUS_LABEL: Record<string, string> = {
  UNPAID: "Unpaid",
  PARTIALLY_PAID: "Partially paid",
  PAID: "Paid",
};

// filtered = the user chose a month or a status, so "no bills" means "nothing matches"
export function BillTable({ bills, filtered = false }: { bills: BillRow[]; filtered?: boolean }) {
  const [openId, setOpenId] = useState<string | null>(null);

  // EMPTY state
  if (bills.length === 0) {
    return (
      <p className="wp-text-secondary rounded-lg border border-dashed p-4">
        {filtered
          ? "No bills match this month or status. Try another month, or clear the filters."
          : "No bills yet. Choose a month above and generate them."}
      </p>
    );
  }

  return (
    <>
      <p className="wp-text-secondary text-sm" aria-live="polite">
        Showing {bills.length} bill{bills.length === 1 ? "" : "s"}
      </p>
      {/* On a phone the table scrolls inside this box, so the page never scrolls sideways */}
      <div className="wp-table-wrapper overflow-x-auto">
        <table className="wp-table min-w-[800px]">
          <thead>
            <tr>
              <th align="left">Month</th>
              <th align="left">Subscriber</th>
              <th align="left">Route</th>
              <th className="text-right">Total</th>
              <th className="text-right">Outstanding</th>
              <th align="left">Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {bills.map((bill) => (
              <Fragment key={bill.id}>
                <tr>
                  <td className="whitespace-nowrap">{bill.billingMonth.slice(0, 7)}</td>
                  <td>{bill.subscriber.fullName}</td>
                  <td className="whitespace-nowrap">{bill.route.name}</td>
                  <td align="right" className="whitespace-nowrap">{bill.totalAmount} {bill.currency}</td>
                  <td align="right" className="whitespace-nowrap">{bill.outstandingAmount} {bill.currency}</td>
                  <td className="whitespace-nowrap">
                    <span className="wp-badge wp-badge-info">{STATUS_LABEL[bill.status] ?? bill.status}</span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="wp-button"
                      aria-expanded={openId === bill.id}
                      onClick={() => setOpenId(openId === bill.id ? null : bill.id)}
                    >
                      {openId === bill.id ? "Hide" : "Details"}
                    </button>
                  </td>
                </tr>
                {openId === bill.id && (
                  <tr>
                    <td colSpan={7}><BillDetails bill={bill} /></td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}