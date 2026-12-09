import { expect, test } from "@playwright/test";
import {
  E2E_BASELINE_READING_SUB1,
  E2E_BASELINE_READING_SUB2,
  E2E_CURRENCY,
  E2E_FIXED_FEE,
  E2E_RATE_PER_KWH,
  type E2EFixtureContext,
  loginAs,
  setupE2EData,
  teardownE2EData,
} from "./fixtures";

const hasRemoteBaseUrl = Boolean(process.env.E2E_BASE_URL?.trim());

const SUB1_NEW_READING = 250;
const SUB2_NEW_READING = 300;
const PARTIAL_PAYMENT = 20;

const RECEIPT_PATTERN = /RCP-\d{6}-[0-9A-F]{8}/;

function formatAdminMoney(amount: number): string {
  return `${amount.toFixed(2)} ${E2E_CURRENCY}`;
}

function formatCodeMoney(amount: number): string {
  return `${E2E_CURRENCY} ${amount.toFixed(2)}`;
}

function formatCollectorMoney(amount: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: E2E_CURRENCY,
  }).format(amount);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function paymentAmountPattern(amount: number): RegExp {
  const fixed = escapeRegExp(amount.toFixed(2));
  const compact = escapeRegExp(String(amount));
  return new RegExp(`^${E2E_CURRENCY}\\s+(?:${fixed}|${compact})$`);
}

test.describe.serial(
  "E2E core loop — reading through billing, payment, portal, and dashboard",
  () => {
    test.skip(
      hasRemoteBaseUrl,
      "Core-loop fixture tests only run against the local E2E database, not E2E_BASE_URL.",
    );

    let fixture: E2EFixtureContext;

    test.beforeAll(async () => {
      fixture = await setupE2EData();
    });

    test.afterAll(async () => {
      await teardownE2EData();
    });

    test("completes the full billing-to-payment loop with role isolation", async ({
      page,
    }) => {
      test.setTimeout(120_000);

      const rate = Number(E2E_RATE_PER_KWH);
      const fixedFee = Number(E2E_FIXED_FEE);
      const sub1Consumption =
        SUB1_NEW_READING - Number(E2E_BASELINE_READING_SUB1);
      const sub2Consumption =
        SUB2_NEW_READING - Number(E2E_BASELINE_READING_SUB2);
      const sub1Total = Number((sub1Consumption * rate + fixedFee).toFixed(2));
      const sub2Total = Number((sub2Consumption * rate + fixedFee).toFixed(2));
      const partialAmount = PARTIAL_PAYMENT;
      const finalAmount = Number((sub1Total - partialAmount).toFixed(2));
      const totalBilled = Number((sub1Total + sub2Total).toFixed(2));
      const totalCollected = sub1Total;
      const totalOutstanding = sub2Total;

      // Phase 1 — Meter Reader submits valid cumulative readings for both subscribers
      await loginAs(page, "reader");
      await expect(
        page.getByRole("heading", { name: "Meter Reader Workspace" }),
      ).toBeVisible({ timeout: 30_000 });

      const readerMonthInput = page.getByLabel("Billing Month");
      if ((await readerMonthInput.inputValue()) !== fixture.billingMonth) {
        await readerMonthInput.fill(fixture.billingMonth);
      }

      await page
        .getByRole("button", {
          name: new RegExp(fixture.subscribers.primary.fullName),
        })
        .click();
      await page
        .getByLabel(/Current Meter Reading \(kWh\)/)
        .fill(String(SUB1_NEW_READING));
      await page.getByRole("button", { name: "Submit Reading" }).click();
      await expect(
        page.getByRole("heading", { name: "Reading Accepted" }),
      ).toBeVisible({ timeout: 20_000 });

      await page
        .getByRole("button", {
          name: new RegExp(fixture.subscribers.secondary.fullName),
        })
        .click();
      await page
        .getByLabel(/Current Meter Reading \(kWh\)/)
        .fill(String(SUB2_NEW_READING));
      await page.getByRole("button", { name: "Submit Reading" }).click();
      await expect(
        page.getByRole("heading", { name: "Reading Accepted" }),
      ).toBeVisible({ timeout: 20_000 });

      // Phase 2 — Operator generates bills and verifies calculated totals
      await loginAs(page, "operator");
      await page.goto("/admin/bills");
      await expect(
        page.getByRole("heading", { name: "Bills", exact: true }),
      ).toBeVisible({ timeout: 30_000 });

      await page.getByLabel("Billing month").fill(fixture.billingMonth);
      await page.getByRole("button", { name: "Generate bills" }).click();
      await expect(page.getByText("2 new bill(s) created")).toBeVisible({
        timeout: 30_000,
      });

      const sub1BillRow = page.getByRole("row", {
        name: new RegExp(fixture.subscribers.primary.fullName),
      });
      await expect(sub1BillRow).toBeVisible({ timeout: 15_000 });
      await expect(sub1BillRow).toContainText(formatAdminMoney(sub1Total));
      await expect(sub1BillRow).toContainText("Unpaid");

      const sub2BillRow = page.getByRole("row", {
        name: new RegExp(fixture.subscribers.secondary.fullName),
      });
      await expect(sub2BillRow).toBeVisible();
      await expect(sub2BillRow).toContainText(formatAdminMoney(sub2Total));
      await expect(sub2BillRow).toContainText("Unpaid");

      // Capture the second subscriber's bill ID so Phase 4 can assert foreign-bill refusal
      const operatorBillsRes = await page.request.get(
        `/api/bills?billingMonth=${fixture.billingMonth}-01`,
      );
      expect(operatorBillsRes.status()).toBe(200);
      const operatorBillsJson = (await operatorBillsRes.json()) as {
        success: boolean;
        data: Array<{ id: string; subscriber: { fullName: string } }>;
      };
      const subscriber2Bill = operatorBillsJson.data.find(
        (bill) =>
          bill.subscriber.fullName === fixture.subscribers.secondary.fullName,
      );
      expect(subscriber2Bill?.id).toBeTruthy();
      const subscriber2BillId = subscriber2Bill!.id;

      // Phase 3 — Collector records a partial payment then the remaining balance
      await loginAs(page, "collector");
      await expect(
        page.getByRole("heading", { name: "Payment Collector Workspace" }),
      ).toBeVisible({ timeout: 30_000 });

      const collectorSubscriberButton = page.getByRole("button", {
        name: new RegExp(
          `${fixture.subscribers.primary.fullName}.*Subscriber ID`,
          "i",
        ),
      });
      await expect(collectorSubscriberButton).toBeVisible({ timeout: 30_000 });
      await collectorSubscriberButton.click();

      const amountInput = page.getByLabel("Payment Amount");
      await expect(amountInput).toBeVisible({ timeout: 20_000 });
      await expect(
        page.getByText(formatCollectorMoney(sub1Total)).first(),
      ).toBeVisible();

      // Partial payment
      await amountInput.fill(partialAmount.toFixed(2));
      await page.getByLabel("Notes (Optional)").fill("E2E partial payment");
      await page.getByRole("button", { name: "Record Payment" }).click();

      const receiptDialog1 = page.getByRole("dialog", {
        name: "Payment Receipt",
      });
      await expect(receiptDialog1).toBeVisible({ timeout: 20_000 });
      await expect(receiptDialog1).toContainText(
        "Payment recorded successfully.",
      );
      await expect(receiptDialog1).toContainText(
        formatCollectorMoney(partialAmount),
      );
      await expect(receiptDialog1).toContainText(
        formatCollectorMoney(finalAmount),
      );

      const receipt1Text = await receiptDialog1.innerText();
      const receipt1Match = receipt1Text.match(RECEIPT_PATTERN);
      expect(receipt1Match?.[0]).toBeTruthy();
      const receipt1 = receipt1Match![0];

      await page.getByRole("button", { name: "Close Receipt" }).click();
      await expect(receiptDialog1).toBeHidden();

      await expect(page.getByText("partially paid", { exact: true })).toBeVisible();
      await expect(
        page.getByText(formatCollectorMoney(finalAmount)).first(),
      ).toBeVisible();

      // Remaining balance payment
      await amountInput.fill(finalAmount.toFixed(2));
      await page.getByLabel("Notes (Optional)").fill("E2E final payment");
      await page.getByRole("button", { name: "Record Payment" }).click();

      const receiptDialog2 = page.getByRole("dialog", {
        name: "Payment Receipt",
      });
      await expect(receiptDialog2).toBeVisible({ timeout: 20_000 });
      await expect(receiptDialog2).toContainText(
        "Payment recorded successfully.",
      );
      await expect(receiptDialog2).toContainText(
        formatCollectorMoney(finalAmount),
      );
      await expect(receiptDialog2).toContainText(formatCollectorMoney(0));

      const receipt2Text = await receiptDialog2.innerText();
      const receipt2Match = receipt2Text.match(RECEIPT_PATTERN);
      expect(receipt2Match?.[0]).toBeTruthy();
      const receipt2 = receipt2Match![0];
      expect(receipt2).not.toBe(receipt1);

      await page.getByRole("button", { name: "Close Receipt" }).click();
      await expect(receiptDialog2).toBeHidden();

      await expect(page.getByText("This bill is fully paid")).toBeVisible();
      await expect(
        page.getByText("All available bills have been paid."),
      ).toBeVisible();
      await expect(
        page.getByText(`Receipt: ${receipt1}`, { exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText(`Receipt: ${receipt2}`, { exact: true }),
      ).toBeVisible();

      // Phase 4 — Subscriber checks own /portal bill & payments and is refused another bill
      await loginAs(page, "subscriber");
      await expect(page.getByRole("heading", { name: "My Portal" })).toBeVisible(
        { timeout: 30_000 },
      );

      const billHistory = page.getByRole("region", {
        name: "Bill history",
        exact: true,
      });
      await expect(billHistory).toBeVisible({ timeout: 30_000 });
      await expect(
        billHistory.getByText(formatCodeMoney(sub1Total)),
      ).toHaveCount(2, { timeout: 30_000 });
      await expect(billHistory.getByText(formatCodeMoney(0))).toBeVisible();
      await expect(
        billHistory.getByText(`${sub1Consumption.toFixed(3)} kWh`),
      ).toBeVisible();
      await expect(billHistory.getByText("paid", { exact: true })).toBeVisible();
      await expect(
        billHistory.getByText(formatCodeMoney(sub2Total)),
      ).toHaveCount(0);

      const paymentHistory = page.getByRole("region", {
        name: "Payment history",
        exact: true,
      });
      await expect(paymentHistory).toBeVisible({ timeout: 30_000 });
      await expect(paymentHistory).toContainText(receipt1, { timeout: 30_000 });
      await expect(paymentHistory).toContainText(receipt2);
      await expect(
        paymentHistory.getByText(paymentAmountPattern(partialAmount)),
      ).toBeVisible();
      await expect(
        paymentHistory.getByText(paymentAmountPattern(finalAmount)),
      ).toBeVisible();

      const foreignBillResponse = await page.request.get(
        `/api/bills/${subscriber2BillId}`,
      );
      expect(foreignBillResponse.status()).toBe(404);
      const foreignBillJson = (await foreignBillResponse.json()) as {
        success: boolean;
        error?: { code?: string };
      };
      expect(foreignBillJson.success).toBe(false);
      expect(foreignBillJson.error?.code).toBe("NOT_FOUND");

      // Phase 5 — Operator checks /admin dashboard totals match
      await loginAs(page, "operator");
      await expect(
        page.getByRole("heading", { name: "Collection dashboard" }),
      ).toBeVisible({ timeout: 30_000 });

      const summaryRegion = page.getByRole("region", {
        name: "Collection summary",
        exact: true,
      });
      await expect(summaryRegion).toBeVisible({ timeout: 30_000 });
      await expect(
        summaryRegion.getByText(formatCodeMoney(totalBilled)),
      ).toBeVisible({ timeout: 30_000 });
      await expect(
        summaryRegion.getByText(formatCodeMoney(totalCollected)),
      ).toBeVisible();
      await expect(
        summaryRegion.getByText(formatCodeMoney(totalOutstanding)),
      ).toBeVisible();

      await expect(
        page.getByRole("progressbar", {
          name: "Paid: 1 of 2 bills",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("progressbar", {
          name: "Unpaid: 1 of 2 bills",
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        page.getByRole("progressbar", {
          name: "Partially paid: 0 of 2 bills",
          exact: true,
        }),
      ).toBeVisible();
    });
  },
);
