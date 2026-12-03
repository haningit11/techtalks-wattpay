-- Review and coordinate this migration before applying it to any database.
-- AlterTable
ALTER TABLE "Payment" ADD COLUMN "idempotencyKey" VARCHAR(100);

-- CreateIndex
CREATE UNIQUE INDEX "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");

-- Payment: idempotencyKey cannot be blank when provided.
ALTER TABLE "Payment"
ADD CONSTRAINT "Payment_idempotency_key_nonempty_check"
CHECK ("idempotencyKey" IS NULL OR btrim("idempotencyKey") <> '');
