import { z } from "zod";
import { validateSubscriber, type SubscriberErrors, type SubscriberValues } from "./SubscriberForm";
import { validateSubscriberAccount, type SubscriberAccountErrors, type SubscriberAccountValues } from "./SubscriberAccountForm";
import { subscriptionBillingMonth, type SubscriptionErrors, type SubscriptionValues, type TariffOptionsState } from "./SubscriptionForm";
import { subscriberRequest } from "./subscriber-client";

type OnboardingValues = { customer: SubscriberValues; subscription: SubscriptionValues; account: SubscriberAccountValues };
type ValidationErrors = { customer: SubscriberErrors; subscription: SubscriptionErrors; account: SubscriberAccountErrors };
export function emptyOnboardingValues(): OnboardingValues {
  return { customer: { fullName: "", phoneNumber: "", address: "", buildingId: "", routeId: "" }, subscription: { amperage: "", startDate: "" }, account: { email: "", password: "", confirmPassword: "" } };
}
type TariffResult = { month: string; state: TariffOptionsState } | null;

export function validateOnboarding(values: OnboardingValues, tariffResult: TariffResult): ValidationErrors {
  const customer = validateSubscriber(values.customer);
  const account = validateSubscriberAccount(values.account);
  const subscription: SubscriptionErrors = {};
  const { startDate, amperage } = values.subscription;
  const validDate = z.iso.date().safeParse(startDate).success;
  if (!validDate) subscription.startDate = "Select a valid start date.";
  const month = validDate ? subscriptionBillingMonth(startDate) : null;
  if (!amperage || !month || tariffResult?.month !== month || tariffResult.state.kind !== "ready" || !tariffResult.state.options.some((option) => option.amperage === amperage)) {
    subscription.amperage = "Select an available amperage for the start month.";
  }
  return { customer, account, subscription };
}

type Callbacks = {
  onValidation: (errors: ValidationErrors) => void;
  onLoading: (loading: boolean) => void;
  onError: (message: string) => void;
  onSuccess: () => Promise<void>;
};

// The caller owns the values and UI state; the shared lock also covers rapid clicks before React renders.
export async function submitOnboarding(values: OnboardingValues, tariffResult: TariffResult, lock: { current: boolean }, callbacks: Callbacks) {
  if (lock.current) return;
  const errors = validateOnboarding(values, tariffResult);
  callbacks.onValidation(errors);
  if (Object.values(errors).some((group) => Object.keys(group).length)) return;
  lock.current = true;
  callbacks.onLoading(true);
  callbacks.onError("");
  const { customer, subscription, account } = values;
  try {
    await subscriberRequest("/api/subscribers/onboard", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fullName: customer.fullName, phoneNumber: customer.phoneNumber, address: customer.address, buildingId: customer.buildingId, routeId: customer.routeId, amperage: subscription.amperage, startDate: subscription.startDate, email: account.email, password: account.password }),
    });
  } catch (error) {
    callbacks.onError(error instanceof Error ? error.message : "Unable to register subscriber. Please try again.");
    lock.current = false;
    callbacks.onLoading(false);
    return;
  }
  try { await callbacks.onSuccess(); }
  finally { lock.current = false; callbacks.onLoading(false); }
}

export async function completeOnboarding(callbacks: {
  reset: () => void;
  close: () => void;
  notify: () => void;
  refresh: () => Promise<void>;
}) {
  callbacks.reset();
  callbacks.close();
  callbacks.notify();
  await callbacks.refresh();
}
