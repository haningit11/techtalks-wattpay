import { z } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { billingMonthSchema } from "@/lib/validators/reading.schema";

// Matches PostgreSQL DECIMAL(12, 2): up to 10 integer digits and up to 2 decimal places.
const DECIMAL_12_2_REGEX = /^\d{1,10}(?:\.\d{1,2})?$/;
const CURRENCY_CODE_REGEX = /^[A-Z]{3}$/;
const MAX_PAYMENT_NOTES_LENGTH = 500;
const MAX_IDEMPOTENCY_KEY_LENGTH = 100;

/**
 * Validates a payment amount (`DECIMAL(12, 2)`, strictly > 0) without
 * floating-point precision loss.
 */
export const paymentAmountSchema = z
  .union([z.string(), z.number()], {
    error: (issue) =>
      issue.input == null
        ? "Payment amount is required."
        : "Enter a valid positive payment amount.",
  })
  .transform((raw, ctx) => {
    let normalized: string;

    if (typeof raw === "number") {
      if (!Number.isFinite(raw)) {
        ctx.addIssue({
          code: "custom",
          message: "Enter a valid positive payment amount.",
        });
        return z.NEVER;
      }

      if (raw <= 0) {
        ctx.addIssue({
          code: "custom",
          message: "Payment amount must be greater than zero.",
        });
        return z.NEVER;
      }

      normalized = String(raw);
    } else {
      const trimmed = raw.trim();
      if (trimmed.length === 0) {
        ctx.addIssue({
          code: "custom",
          message: "Payment amount is required.",
        });
        return z.NEVER;
      }

      if (/^-\d+(?:\.\d+)?$/.test(trimmed) || /^-\.\d+$/.test(trimmed)) {
        ctx.addIssue({
          code: "custom",
          message: "Payment amount must be greater than zero.",
        });
        return z.NEVER;
      }

      normalized = trimmed;
    }

    if (!DECIMAL_12_2_REGEX.test(normalized)) {
      const message = /^\d+(?:\.\d+)?$/.test(normalized)
        ? "Payment amount must have at most 10 integer digits and 2 decimal places."
        : "Enter a valid payment amount with up to 10 integer digits and 2 decimal places.";
      ctx.addIssue({ code: "custom", message });
      return z.NEVER;
    }

    const decimal = new Prisma.Decimal(normalized);
    if (!decimal.gt(0)) {
      ctx.addIssue({
        code: "custom",
        message: "Payment amount must be greater than zero.",
      });
      return z.NEVER;
    }

    return decimal;
  });

/**
 * Validates an optional 3-letter ISO currency code so any client-supplied
 * currency mismatch can be detected against the target Bill's currency.
 */
export const paymentCurrencySchema = z
  .string({ error: "Currency must be a 3-letter ISO code." })
  .transform((raw) => raw.trim().toUpperCase())
  .refine((value) => CURRENCY_CODE_REGEX.test(value), "Currency must be a 3-letter ISO code.");

/**
 * Validates optional payment notes, trimming whitespace and converting empty
 * strings to `null`.
 */
export const paymentNotesSchema = z
  .union([z.string(), z.null()], {
    error: "Notes must be a string.",
  })
  .transform((raw, ctx) => {
    if (raw === null) {
      return null;
    }

    const trimmed = raw.trim();
    if (trimmed.length > MAX_PAYMENT_NOTES_LENGTH) {
      ctx.addIssue({
        code: "custom",
        message: `Notes cannot exceed ${MAX_PAYMENT_NOTES_LENGTH} characters.`,
      });
      return z.NEVER;
    }

    return trimmed.length === 0 ? null : trimmed;
  });

/**
 * Validates the required client-supplied idempotency key (`VARCHAR(100)`) so
 * retried submissions replay safely without creating duplicate payments.
 */
export const paymentIdempotencyKeySchema = z
  .string({
    error: (issue) =>
      issue.input == null
        ? "Idempotency key is required."
        : "Idempotency key must be a non-empty string.",
  })
  .transform((raw, ctx) => {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      ctx.addIssue({
        code: "custom",
        message: "Idempotency key is required.",
      });
      return z.NEVER;
    }
    if (trimmed.length > MAX_IDEMPOTENCY_KEY_LENGTH) {
      ctx.addIssue({
        code: "custom",
        message: `Idempotency key cannot exceed ${MAX_IDEMPOTENCY_KEY_LENGTH} characters.`,
      });
      return z.NEVER;
    }
    return trimmed;
  });

export const recordPaymentSchema = z.strictObject({
  billId: z.uuid("Invalid bill ID."),
  amount: paymentAmountSchema,
  idempotencyKey: paymentIdempotencyKeySchema,
  currency: paymentCurrencySchema.optional(),
  notes: paymentNotesSchema.optional().transform((value) => value ?? null),
});

export const listPaymentsQuerySchema = z.strictObject({
  billId: z.uuid("Invalid bill ID.").optional(),
  subscriberId: z.uuid("Invalid subscriber ID.").optional(),
  routeId: z.uuid("Invalid route ID.").optional(),
  billingMonth: billingMonthSchema.optional(),
});

export const paymentIdParamSchema = z.strictObject({
  id: z.uuid("Invalid payment ID."),
});

export type RecordPaymentInput = z.input<typeof recordPaymentSchema>;
export type ParsedRecordPayment = z.output<typeof recordPaymentSchema>;
export type ListPaymentsQuery = z.output<typeof listPaymentsQuerySchema>;
export type PaymentIdParam = z.output<typeof paymentIdParamSchema>;
