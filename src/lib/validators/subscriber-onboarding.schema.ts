import { z } from "zod";
import { loginSchema } from "@/server/auth/credentials";
import { createSubscriberSchema } from "./subscriber.schema";
import { subscriptionAmperageSchema, subscriptionDateSchema } from "./subscription.schema";

// The API accepts only onboarding inputs; account role and links are server-owned.
export const subscriberOnboardingSchema = z.strictObject({
  ...createSubscriberSchema.shape,
  amperage: subscriptionAmperageSchema,
  startDate: subscriptionDateSchema,
  ...loginSchema.shape,
});
export type SubscriberOnboardingInput = z.output<typeof subscriberOnboardingSchema>;
