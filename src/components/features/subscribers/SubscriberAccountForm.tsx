import { useState } from "react";
import { z } from "zod";
import Input from "@/ui/components/forms/Input";

export type SubscriberAccountValues = { email: string; password: string; confirmPassword: string };
export type SubscriberAccountErrors = Partial<Record<keyof SubscriberAccountValues, string>>;

export function validateSubscriberAccount(value: SubscriberAccountValues): SubscriberAccountErrors {
  const errors: SubscriberAccountErrors = {};
  if (value.email.trim().length > 254 || !z.email().safeParse(value.email.trim()).success) errors.email = "Enter a valid email address.";
  if (!value.password) errors.password = "Enter an initial password.";
  else if (value.password.length > 128) errors.password = "Password must be 128 characters or fewer.";
  if (!value.confirmPassword) errors.confirmPassword = "Confirm the initial password.";
  else if (value.confirmPassword.length > 128) errors.confirmPassword = "Password must be 128 characters or fewer.";
  else if (value.password !== value.confirmPassword) errors.confirmPassword = "Passwords do not match.";
  return errors;
}

type Props = {
  value: SubscriberAccountValues;
  onChange: (value: SubscriberAccountValues) => void;
  errors?: SubscriberAccountErrors;
  disabled?: boolean;
};

export default function SubscriberAccountForm({ value, onChange, errors = {}, disabled = false }: Props) {
  const [touched, setTouched] = useState<Partial<Record<keyof SubscriberAccountValues, boolean>>>({});
  const validation = validateSubscriberAccount(value);
  const errorFor = (key: keyof SubscriberAccountValues) => errors[key] ?? (touched[key] ? validation[key] : undefined);
  const touch = (key: keyof SubscriberAccountValues) => setTouched((current) => ({ ...current, [key]: true }));
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4">
      <legend className="text-lg font-semibold text-[var(--color-text)]">Subscriber account</legend>
      <p className="text-sm text-[var(--color-text-secondary)]">The account will have subscriber access. Share the initial credentials with the subscriber in person or through WhatsApp.</p>
      <Input id="subscriber-account-email" label="Account email" type="email" autoComplete="email" required maxLength={254} value={value.email} error={errorFor("email")} onBlur={() => touch("email")} onChange={(event) => onChange({ ...value, email: event.target.value })} />
      <Input id="subscriber-account-password" label="Initial password" type="password" autoComplete="new-password" required maxLength={128} value={value.password} error={errorFor("password")} onBlur={() => touch("password")} onChange={(event) => onChange({ ...value, password: event.target.value })} />
      <Input id="subscriber-account-confirm-password" label="Confirm password" type="password" autoComplete="new-password" required maxLength={128} value={value.confirmPassword} error={errorFor("confirmPassword")} onBlur={() => touch("confirmPassword")} onChange={(event) => onChange({ ...value, confirmPassword: event.target.value })} />
    </fieldset>
  );
}
