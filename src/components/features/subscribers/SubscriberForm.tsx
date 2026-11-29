import { createSubscriberSchema } from "@/lib/validators/subscriber.schema";
import Input from "@/ui/components/forms/Input";

export type SubscriberValues = { fullName: string; phoneNumber: string; address: string; buildingId: string; routeId: string };
export type Place = { id: string; name: string; isActive?: boolean };
export type PlaceState = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; buildings: Place[]; routes: Place[] };
export type SubscriberErrors = Partial<Record<keyof SubscriberValues, string>>;
export function validateSubscriber(value: SubscriberValues): SubscriberErrors {
  const result = createSubscriberSchema.safeParse(value);
  const errors: SubscriberErrors = {};
  if (!result.success) for (const issue of result.error.issues) {
    const key = issue.path[0] as keyof SubscriberValues;
    if (!errors[key]) errors[key] = issue.message;
  }
  return errors;
}
export default function SubscriberForm({ value, onChange, places, errors = {}, disabled = false, loading = false, currentRoute }: { value: SubscriberValues; onChange: (value: SubscriberValues) => void; places: PlaceState; errors?: SubscriberErrors; disabled?: boolean; loading?: boolean; currentRoute?: Place }) {
  const buildings = places.kind === "ready" ? places.buildings : [];
  const routes = places.kind === "ready" ? places.routes.filter((route) => route.isActive) : [];
  const inactiveCurrent = currentRoute && !currentRoute.isActive && currentRoute.id === value.routeId;
  const update = (key: keyof SubscriberValues, next: string) => onChange({ ...value, [key]: next });
  return <fieldset disabled={disabled || loading} className="min-w-0 space-y-4" aria-busy={loading || places.kind === "loading"}>
    <legend className="text-lg font-semibold">Customer details</legend>
    {places.kind === "loading" && <p role="status">Loading buildings and routes...</p>}
    {places.kind === "error" && <p role="alert" className="wp-input-error-message">{places.message}</p>}
    <div className="grid gap-4 sm:grid-cols-2">
      <Input id="subscriber-name" label="Full name" required maxLength={150} value={value.fullName} error={errors.fullName} onChange={(e) => update("fullName", e.target.value)} />
      <Input id="subscriber-phone" label="Phone number" required maxLength={30} value={value.phoneNumber} error={errors.phoneNumber} onChange={(e) => update("phoneNumber", e.target.value)} />
      <Input id="subscriber-address" label="Address" required maxLength={255} value={value.address} error={errors.address} onChange={(e) => update("address", e.target.value)} />
      {([ ["buildingId", "Building", buildings], ["routeId", "Collection route", routes] ] as const).map(([key, label, options]) => <div className="wp-form-field" key={key}>
        <label className="wp-label" htmlFor={`subscriber-${key}`}>{label} <span className="wp-input-required">*</span></label>
        <select id={`subscriber-${key}`} className={`wp-select ${errors[key] ? "wp-select-error" : ""}`} required disabled={disabled || loading || places.kind !== "ready"} value={value[key]} aria-invalid={!!errors[key]} aria-describedby={errors[key] ? `subscriber-${key}-error` : undefined} onChange={(e) => update(key, e.target.value)}>
          <option value="">Select {label.toLowerCase()}</option>
          {key === "routeId" && inactiveCurrent && <option value={currentRoute.id}>{currentRoute.name} (inactive)</option>}
          {options.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
        </select>
        {errors[key] && <p id={`subscriber-${key}-error`} role="alert" className="wp-input-error-message">{errors[key]}</p>}
      </div>)}
    </div>
  </fieldset>;
}
