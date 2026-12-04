import type { listBills } from "@/server/services/billing.service";

export type BillRow = Awaited<ReturnType<typeof listBills>>[number];

// The full itemised breakdown of one bill (its saved snapshot)
export function BillDetails({ bill }: { bill: BillRow }) {
  const rows: [string, string][] = [
    ["Subscriber", `${bill.subscriber.fullName} — ${bill.subscriber.address}`],
    ["Route", bill.route.name],
    ["Billing month", bill.billingMonth],
    ["Amperage", `${bill.amperageSnapshot} A`],
    ["Previous reading", `${bill.previousReadingSnapshot} kWh`],
    ["Current reading", `${bill.currentReadingSnapshot} kWh`],
    ["Consumption", `${bill.consumptionKwh} kWh`],
    ["Rate", `${bill.ratePerKwh} ${bill.currency} / kWh`],
    ["Energy charge", `${bill.energyCharge} ${bill.currency}`],
    ["Fixed fee", `${bill.fixedFee} ${bill.currency}`],
    ["Total", `${bill.totalAmount} ${bill.currency}`],
    ["Paid", `${bill.paidAmount} ${bill.currency}`],
    ["Outstanding", `${bill.outstandingAmount} ${bill.currency}`],
  ];
  return (
    <dl style={{ display: "grid", gridTemplateColumns: "max-content 1fr", gap: "0.25rem 1rem", padding: "0.75rem" }}>
      {rows.map(([label, value]) => (
        <div key={label} style={{ display: "contents" }}>
          <dt className="wp-text-secondary">{label}</dt>
          <dd style={{ margin: 0 }}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}