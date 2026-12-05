// A plain form: submitting it reloads the page with ?month=…&status=… in the address
export function BillFilters({ month, status }: { month?: string; status?: string }) {
  return (
    <form method="get" aria-label="Filter bills" className="wp-card wp-card-body flex flex-wrap items-end gap-3">
      <label className="wp-field w-full sm:w-48">
        <span className="wp-label">Month</span>
        <input className="wp-input" type="month" name="month" defaultValue={month} />
      </label>
      <label className="wp-field w-full sm:w-48">
        <span className="wp-label">Status</span>
        <select className="wp-input" name="status" defaultValue={status ?? ""}>
          <option value="">All</option>
          <option value="UNPAID">Unpaid</option>
          <option value="PARTIALLY_PAID">Partially paid</option>
          <option value="PAID">Paid</option>
        </select>
      </label>
      <button type="submit" className="wp-button wp-button-primary">Filter</button>
      <a href="/admin/bills" className="wp-button wp-button-secondary">Clear</a>
    </form>
  );
}
