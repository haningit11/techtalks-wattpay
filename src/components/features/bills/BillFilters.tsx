// A plain form: submitting it reloads the page with ?month=…&status=… in the address
export function BillFilters({ month, status }: { month?: string; status?: string }) {
  return (
    <form method="get" style={{ display: "flex", gap: "0.75rem", alignItems: "end", flexWrap: "wrap" }}>
      <label>
        Month
        <input className="wp-input" type="month" name="month" defaultValue={month} />
      </label>
      <label>
        Status
        <select className="wp-input" name="status" defaultValue={status ?? ""}>
          <option value="">All</option>
          <option value="UNPAID">Unpaid</option>
          <option value="PARTIALLY_PAID">Partially paid</option>
          <option value="PAID">Paid</option>
        </select>
      </label>
      <button type="submit" className="wp-button">Filter</button>
      <a href="/admin/bills" className="wp-button">Clear</a>
    </form>
  );
}