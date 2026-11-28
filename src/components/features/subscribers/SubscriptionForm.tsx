import Input from "@/ui/components/forms/Input";
import { tariffRequest, type Tariff } from "@/components/features/tariffs/tariff-client";

export type SubscriptionValues = { amperage: string; startDate: string };
export type SubscriptionErrors = Partial<Record<keyof SubscriptionValues, string>>;
export type TariffOptionsState =
  | { kind: "idle" | "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; options: Pick<Tariff, "id" | "amperage">[] };

export function subscriptionBillingMonth(startDate: string): string | null {
  return /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(startDate) ? `${startDate.slice(0, 7)}-01` : null;
}

export async function loadSubscriptionTariffs(month: string, signal: AbortSignal) {
  const params = new URLSearchParams({ billingMonth: month, isActive: "true" });
  const tariffs = await tariffRequest<Tariff[]>(`/api/tariffs?${params}`, { signal });
  if (!Array.isArray(tariffs) || tariffs.some((tariff) => typeof tariff.id !== "string" || typeof tariff.amperage !== "string")) {
    throw new Error("Unexpected tariff response.");
  }
  return tariffs.map(({ id, amperage }) => ({ id, amperage }));
}

type Props = {
  value: SubscriptionValues;
  onChange: (value: SubscriptionValues) => void;
  tariffs: TariffOptionsState;
  errors?: SubscriptionErrors;
  disabled?: boolean;
};

export default function SubscriptionForm({ value, onChange, tariffs, errors = {}, disabled = false }: Props) {
  const options = tariffs.kind === "ready" ? tariffs.options : [];
  const message = tariffs.kind === "idle" ? "Choose a start date to load amperage options."
    : tariffs.kind === "loading" ? "Loading amperage options..."
    : tariffs.kind === "error" ? tariffs.message
    : options.length === 0 ? "No active tariffs are available for this month." : "Select an available amperage.";
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4">
      <legend className="text-lg font-semibold text-[var(--color-text)]">Electricity subscription</legend>
      <p className="text-sm text-[var(--color-text-secondary)]">Enter the service details for this subscriber.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="wp-form-field">
          <label htmlFor="subscription-amperage" className="wp-label">Amperage <span className="wp-input-required">*</span></label>
          <select id="subscription-amperage" className={`wp-select ${errors.amperage ? "wp-select-error" : ""}`} required disabled={disabled || tariffs.kind !== "ready" || options.length === 0} value={value.amperage} aria-invalid={!!errors.amperage} aria-describedby="subscription-amperage-message" onChange={(event) => onChange({ ...value, amperage: event.target.value })}>
            <option value="">Select amperage</option>
            {options.map((option) => <option key={option.id} value={option.amperage}>{option.amperage} A</option>)}
          </select>
          <p id="subscription-amperage-message" role={errors.amperage || tariffs.kind === "error" ? "alert" : "status"} className={errors.amperage || tariffs.kind === "error" ? "wp-input-error-message" : "wp-input-helper"}>{errors.amperage ?? message}</p>
        </div>
        <Input id="subscription-start-date" label="Start date" type="date" required value={value.startDate} error={errors.startDate} onChange={(event) => {
          const startDate = event.target.value;
          onChange({ ...value, startDate, amperage: subscriptionBillingMonth(startDate) === subscriptionBillingMonth(value.startDate) ? value.amperage : "" });
        }} />
      </div>
    </fieldset>
  );
}
