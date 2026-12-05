"use client";

import { Fragment, useState } from "react";
import { BillDetails, type BillRow } from "./BillDetails";

const STATUS_LABEL: Record<string, string> = {
  UNPAID: "Unpaid",
  PARTIALLY_PAID: "Partially paid",
  PAID: "Paid",
};

export function BillTable({ bills }: { bills: BillRow[] }) {
  const [openId, setOpenId] = useState<string | null>(null);

  if (bills.length === 0) {
    return <p className="wp-text-secondary">No bills yet. Choose a month above and generate them.</p>;
  }

  return (
    <div className="wp-table-wrapper">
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
              <td>{bill.billingMonth.slice(0, 7)}</td>
              <td>{bill.subscriber.fullName}</td>
              <td>{bill.route.name}</td>
              <td align="right">{bill.totalAmount} {bill.currency}</td>
              <td align="right">{bill.outstandingAmount} {bill.currency}</td>
              <td><span className="wp-badge wp-badge-info">{STATUS_LABEL[bill.status] ?? bill.status}</span></td>
              <td>
                <button className="wp-button" onClick={() => setOpenId(openId === bill.id ? null : bill.id)}>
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
  );
}
