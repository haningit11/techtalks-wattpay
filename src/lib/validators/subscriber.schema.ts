import { z } from "zod";

// Rules for REGISTERING a subscriber
export const createSubscriberSchema = z.object({
  fullName: z.string({ error: "Full name is required." }).trim()
    .min(1, "Full name is required.").max(150, "Full name must be 150 characters or less."),
  phoneNumber: z.string({ error: "Phone number is required." }).trim()
    .min(1, "Phone number is required.").max(30, "Phone number must be 30 characters or less."),
  address: z.string({ error: "Address is required." }).trim()
    .min(1, "Address is required.").max(255, "Address must be 255 characters or less."),
  buildingId: z.uuid("Invalid building ID."),
  routeId: z.uuid("Invalid route ID."),
});

// Rules for UPDATING: any field, plus isActive to deactivate/reactivate
export const updateSubscriberSchema = createSubscriberSchema
  .extend({ isActive: z.boolean({ error: "isActive must be true or false." }) })
  .partial()
  .refine((data) => Object.keys(data).length > 0, { message: "Send at least one field to update." });

// Optional filters for the list: /api/subscribers?buildingId=…&routeId=…
export const subscriberFilterSchema = z.object({
  buildingId: z.uuid("Invalid building ID.").optional(),
  routeId: z.uuid("Invalid route ID.").optional(),
});

export const subscriberIdSchema = z.uuid("Invalid subscriber ID.");

export type CreateSubscriberInput = z.infer<typeof createSubscriberSchema>;
export type UpdateSubscriberInput = z.infer<typeof updateSubscriberSchema>;
export type SubscriberFilter = z.infer<typeof subscriberFilterSchema>;