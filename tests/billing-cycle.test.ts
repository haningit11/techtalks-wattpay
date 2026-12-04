import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { Prisma } from "@/generated/prisma/client";
import { BillStatus, ReadingStatus } from "@/generated/prisma/enums";
import { AuthError } from "@/server/auth/guards";
import {
  addCentsStrings,
  build300BillCycleFixture,
  buildAlNourAcceptanceFixture,
  buildPrdAlNour5SubscriberFixture,
  computeExpectedBillAmounts,
  createBillingCycleTestStore,
  CYCLE_BILLING_MONTH_DATE,
  CYCLE_BILLING_MONTH_STR,
  makeUuid,
  type BillingCycleTestStore,
} from "./fixtures/billing-cycle.fixtures";

const { prismaRef } = vi.hoisted(() => ({
  prismaRef: {
    current: null as BillingCycleTestStore["prismaClient"] | null,
  },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    meterReading: {
      findMany: (
        ...args: Parameters<BillingCycleTestStore["prismaClient"]["meterReading"]["findMany"]>
      ) => prismaRef.current!.meterReading.findMany(...args),
      findUnique: (
        ...args: Parameters<BillingCycleTestStore["prismaClient"]["meterReading"]["findUnique"]>
      ) => prismaRef.current!.meterReading.findUnique(...args),
    },
    subscription: {
      findMany: (
        ...args: Parameters<BillingCycleTestStore["prismaClient"]["subscription"]["findMany"]>
      ) => prismaRef.current!.subscription.findMany(...args),
    },
    bill: {
      findFirst: (
        ...args: Parameters<BillingCycleTestStore["prismaClient"]["bill"]["findFirst"]>
      ) => prismaRef.current!.bill.findFirst(...args),
      findMany: (
        ...args: Parameters<BillingCycleTestStore["prismaClient"]["bill"]["findMany"]>
      ) => prismaRef.current!.bill.findMany(...args),
      create: (
        ...args: Parameters<BillingCycleTestStore["prismaClient"]["bill"]["create"]>
      ) => prismaRef.current!.bill.create(...args),
    },
    tariff: {
      findFirst: (
        ...args: Parameters<BillingCycleTestStore["prismaClient"]["tariff"]["findFirst"]>
      ) => prismaRef.current!.tariff.findFirst(...args),
    },
    auditLog: {
      create: (
        ...args: Parameters<BillingCycleTestStore["prismaClient"]["auditLog"]["create"]>
      ) => prismaRef.current!.auditLog.create(...args),
    },
    userRouteAssignment: {
      findMany: (
        ...args: Parameters<BillingCycleTestStore["prismaClient"]["userRouteAssignment"]["findMany"]>
      ) => prismaRef.current!.userRouteAssignment.findMany(...args),
    },
    $transaction: (
      ...args: Parameters<BillingCycleTestStore["prismaClient"]["$transaction"]>
    ) => prismaRef.current!.$transaction(...args),
  },
}));

import { generateMonthlyBills, getBill, listBills } from "@/server/services/billing.service";
import {
  getPaymentById,
  listPayments,
  PaymentConflictError,
  recordPayment,
} from "@/server/services/payment.service";
import { ServiceError } from "@/server/services/service-error";

beforeEach(() => {
  prismaRef.current = null;
});

/* ============================================================================
   1. SCRUM-119 (5.1) — Deterministic 300-bill fixtures & independent math oracle
   ============================================================================ */
describe("SCRUM-119 (5.1): deterministic 300-bill fixtures & oracle", () => {
  it("builds repeatable identical datasets across 300 eligible bills and edge skips", () => {
    const first = build300BillCycleFixture();
    const second = build300BillCycleFixture();

    expect(first.eligibleExpectations).toHaveLength(300);
    expect(first.expectedGrandTotalBilled).toBe(second.expectedGrandTotalBilled);
    expect(first.eligibleExpectations).toEqual(second.eligibleExpectations);
    expect(first.negativeIds).toEqual(second.negativeIds);

    const acceptedCount = first.eligibleExpectations.filter((e) => e.readingStatus === "ACCEPTED").length;
    const resolvedCount = first.eligibleExpectations.filter((e) => e.readingStatus === "RESOLVED").length;
    expect(acceptedCount).toBe(240);
    expect(resolvedCount).toBe(60);

    const tierCounts = new Map<string, number>();
    const routeCounts = new Map<string, number>();
    for (const exp of first.eligibleExpectations) {
      tierCounts.set(exp.expectedAmperage, (tierCounts.get(exp.expectedAmperage) ?? 0) + 1);
      routeCounts.set(exp.routeId, (routeCounts.get(exp.routeId) ?? 0) + 1);
    }
    expect(tierCounts.get("5.00")).toBe(75);
    expect(tierCounts.get("10.00")).toBe(75);
    expect(tierCounts.get("15.00")).toBe(75);
    expect(tierCounts.get("20.00")).toBe(75);
    expect(routeCounts.get(first.routeIds.routeA)).toBe(100);
    expect(routeCounts.get(first.routeIds.routeB)).toBe(100);
    expect(routeCounts.get(first.routeIds.routeC)).toBe(100);

    // Zero-consumption resolved reading & exact half-cent rounding cases are present.
    expect(first.eligibleExpectations[4].expectedConsumptionKwh).toBe("0.000");
    expect(first.eligibleExpectations[4].expectedEnergyCharge).toBe("0.00");
    expect(first.eligibleExpectations[4].expectedTotalAmount).toBe(
      first.eligibleExpectations[4].expectedFixedFee,
    );
  });

  it("computes ROUND_HALF_UP half-cent ties accurately in the BigInt oracle", () => {
    // 78.000 * 0.4275 = 33.3450 -> rounds HALF_UP to 33.35 (+ 18.50 = 51.85)
    expect(computeExpectedBillAmounts("1000.000", "1078.000", "0.4275", "18.50")).toEqual({
      consumptionKwh: "78.000",
      energyCharge: "33.35",
      fixedFee: "18.50",
      totalAmount: "51.85",
    });

    // 190.000 * 0.3915 = 74.3850 -> rounds HALF_UP to 74.39 (+ 25.00 = 99.39)
    expect(computeExpectedBillAmounts("1000.000", "1190.000", "0.3915", "25.00")).toEqual({
      consumptionKwh: "190.000",
      energyCharge: "74.39",
      fixedFee: "25.00",
      totalAmount: "99.39",
    });
  });
});

/* ============================================================================
   2. SCRUM-120 (5.2) — 300-bill generation & 100% math/snapshot accuracy
   ============================================================================ */
describe("SCRUM-120 (5.2): 300-bill generation & snapshot preservation", () => {
  it("generates all 300 eligible bills at 100% accuracy and skips invalid cases cleanly", async () => {
    const fixture = build300BillCycleFixture();
    const store = createBillingCycleTestStore(fixture.dataset);
    prismaRef.current = store.prismaClient;

    const summary = await generateMonthlyBills(CYCLE_BILLING_MONTH_STR, fixture.actors.operator.id);

    expect(summary.billingMonth).toBe(CYCLE_BILLING_MONTH_STR);
    expect(summary.created).toHaveLength(300);
    expect(summary.alreadyBilled).toHaveLength(0);
    expect(summary.skipped).toHaveLength(15);

    const skippedByReason = new Map<string, string[]>();
    for (const item of summary.skipped) {
      const list = skippedByReason.get(item.reason) ?? [];
      list.push(item.subscriptionId);
      skippedByReason.set(item.reason, list);
    }

    expect(skippedByReason.get("READING_FLAGGED")).toEqual(fixture.negativeIds.flaggedReadingSubIds);
    expect(skippedByReason.get("NOT_BILLABLE")).toEqual(fixture.negativeIds.baselineReadingSubIds);
    expect(skippedByReason.get("NO_TARIFF")).toEqual(fixture.negativeIds.noTariffSubIds);
    expect(skippedByReason.get("NO_READING")).toEqual(fixture.negativeIds.noReadingSubIds);
    expect(skippedByReason.get("OUTSIDE_SERVICE_PERIOD")).toEqual(fixture.negativeIds.outsideServiceSubIds);

    expect(store.bills).toHaveLength(300);
    const billBySubId = new Map(store.bills.map((bill) => [bill.subscriptionId, bill]));
    expect(billBySubId.has(fixture.negativeIds.inactiveSubId)).toBe(false);

    // Every generated bill matches the independent BigInt oracle and snapshot contract 100%.
    const billedTotals: string[] = [];
    for (const exp of fixture.eligibleExpectations) {
      const bill = billBySubId.get(exp.subscriptionId);
      expect(bill, `missing bill for index ${exp.index}`).toBeDefined();
      if (!bill) continue;

      expect(bill.meterReadingId).toBe(exp.readingId);
      expect(bill.tariffId).toBe(exp.expectedTariffId);
      expect(bill.billingMonth.getTime()).toBe(CYCLE_BILLING_MONTH_DATE.getTime());
      expect(bill.amperageSnapshot.toFixed(2)).toBe(exp.expectedAmperage);
      expect(bill.previousReadingSnapshot.toFixed(3)).toBe(exp.expectedPrevious);
      expect(bill.currentReadingSnapshot.toFixed(3)).toBe(exp.expectedCurrent);
      expect(bill.consumptionKwh.toFixed(3)).toBe(exp.expectedConsumptionKwh);
      expect(bill.ratePerKwh.toFixed(4)).toBe(exp.expectedRatePerKwh);
      expect(bill.energyCharge.toFixed(2)).toBe(exp.expectedEnergyCharge);
      expect(bill.fixedFee.toFixed(2)).toBe(exp.expectedFixedFee);
      expect(bill.totalAmount.toFixed(2)).toBe(exp.expectedTotalAmount);
      expect(bill.currency).toBe(exp.expectedCurrency);
      expect(bill.status).toBe(BillStatus.UNPAID);
      expect(bill.generatedByUserId).toBe(fixture.actors.operator.id);

      billedTotals.push(bill.totalAmount.toFixed(2));
    }

    expect(addCentsStrings(billedTotals)).toBe(fixture.expectedGrandTotalBilled);
    expect(store.auditLogs.filter((log) => log.action === "BILL_GENERATED")).toHaveLength(300);

    // Mutate tariffs and subscriptions afterward and confirm historical snapshots never drift.
    for (const tariff of store.tariffs) {
      tariff.ratePerKwh = new Prisma.Decimal("9.9999");
      tariff.fixedFee = new Prisma.Decimal("999.00");
    }
    for (const sub of store.subscriptions.values()) {
      sub.amperage = new Prisma.Decimal("99.00");
    }

    const persistedView = await listBills({ billingMonth: CYCLE_BILLING_MONTH_STR }, fixture.actors.operator);
    expect(persistedView).toHaveLength(300);
    const viewByBillId = new Map(persistedView.map((b) => [b.id, b]));
    for (const exp of fixture.eligibleExpectations) {
      const bill = billBySubId.get(exp.subscriptionId)!;
      const view = viewByBillId.get(bill.id)!;
      expect(view.amperageSnapshot).toBe(exp.expectedAmperage);
      expect(view.ratePerKwh).toBe(exp.expectedRatePerKwh);
      expect(view.energyCharge).toBe(exp.expectedEnergyCharge);
      expect(view.fixedFee).toBe(exp.expectedFixedFee);
      expect(view.totalAmount).toBe(exp.expectedTotalAmount);
    }
  });
});

/* ============================================================================
   3. Repeat generation idempotency & mid-run recovery (T-18, TDD §8.3 c)
   ============================================================================ */
describe("SCRUM-120 (5.2): repeat bill generation & mid-run failure recovery", () => {
  it("T-18: creates zero duplicates when re-running bill generation for the same month", async () => {
    const fixture = build300BillCycleFixture();
    const store = createBillingCycleTestStore(fixture.dataset);
    prismaRef.current = store.prismaClient;

    const firstRun = await generateMonthlyBills(CYCLE_BILLING_MONTH_STR, fixture.actors.operator.id);
    expect(firstRun.created).toHaveLength(300);

    const secondRun = await generateMonthlyBills(CYCLE_BILLING_MONTH_STR, fixture.actors.operator.id);
    expect(secondRun.created).toHaveLength(0);
    expect(secondRun.alreadyBilled).toHaveLength(300);
    expect(secondRun.skipped).toHaveLength(15);
    expect(store.bills).toHaveLength(300);
    expect(store.auditLogs.filter((log) => log.action === "BILL_GENERATED")).toHaveLength(300);
  });

  it("TDD §8.3 recovery (c): rolls back the failing transaction cleanly and generates only missing bills on retry", async () => {
    const fixture = build300BillCycleFixture();
    let shouldFail = true;
    const store = createBillingCycleTestStore(fixture.dataset, {
      onBeforeAuditCreate(callIndex) {
        // Fail on the 151st bill's audit log insert, rolling back the 151st bill while keeping 1..150.
        if (shouldFail && callIndex === 151) {
          throw new Error("Simulated DB failure mid-run");
        }
      },
    });
    prismaRef.current = store.prismaClient;

    await expect(
      generateMonthlyBills(CYCLE_BILLING_MONTH_STR, fixture.actors.operator.id),
    ).rejects.toThrow("Simulated DB failure mid-run");

    expect(store.bills).toHaveLength(150);
    expect(store.auditLogs.filter((log) => log.action === "BILL_GENERATED")).toHaveLength(150);

    shouldFail = false;
    const recoveryRun = await generateMonthlyBills(CYCLE_BILLING_MONTH_STR, fixture.actors.operator.id);

    expect(recoveryRun.alreadyBilled).toHaveLength(150);
    expect(recoveryRun.created).toHaveLength(150);
    expect(recoveryRun.skipped).toHaveLength(15);
    expect(store.bills).toHaveLength(300);
    expect(store.auditLogs.filter((log) => log.action === "BILL_GENERATED")).toHaveLength(300);
  });
});

/* ============================================================================
   4. Representative payments & cross-service balance reconciliation
   ============================================================================ */
describe("SCRUM-120 (5.2): 300-bill cycle payments & balance reconciliation", () => {
  it("records full, multi-partial, idempotent replay, and invalid payments reconciling across both services", async () => {
    const fixture = build300BillCycleFixture();
    const store = createBillingCycleTestStore(fixture.dataset);
    prismaRef.current = store.prismaClient;

    await generateMonthlyBills(CYCLE_BILLING_MONTH_STR, fixture.actors.operator.id);

    const routeABills = store.bills.filter(
      (b) =>
        store.subscribers.get(store.subscriptions.get(b.subscriptionId)!.subscriberId)!.routeId ===
        fixture.routeIds.routeA,
    );
    const routeCBills = store.bills.filter(
      (b) => store.subscribers.get(store.subscriptions.get(b.subscriptionId)!.subscriberId)!.routeId === fixture.routeIds.routeC,
    );

    const fullBill = routeABills[0]; // index 0 (linked to sampleSubscriberA)
    const multiPartialBill = routeABills[1];
    const openPartialBill = routeCBills[0];

    const paymentClock = (() => {
      let step = 0;
      return () => new Date(Date.UTC(2026, 11, 2, 10, step++));
    })();
    let rcpSeq = 1;
    const nextRcp = () => `RCP-202611-${String(rcpSeq++).padStart(8, "0")}`;

    // 1) Full 1-shot payment on Route A bill #1 -> UNPAID -> PAID
    const fullResult = await recordPayment(
      fixture.actors.collectorA,
      {
        billId: fullBill.id,
        amount: fullBill.totalAmount.toFixed(2),
        idempotencyKey: makeUuid("90000001", 1),
      },
      { repository: store.paymentRepository, now: paymentClock, generateReceiptNumber: nextRcp },
    );
    expect(fullResult.billStatus).toBe(BillStatus.PAID);
    expect(fullResult.remainingBalance.toFixed(2)).toBe("0.00");

    // 2) Three-installment partial-to-paid on Route A bill #2
    const mTotal = multiPartialBill.totalAmount;
    const p1Amt = "10.00";
    const p2Amt = "15.00";
    const p3Amt = mTotal.minus(new Prisma.Decimal("25.00")).toFixed(2);

    const p1 = await recordPayment(
      fixture.actors.collectorA,
      { billId: multiPartialBill.id, amount: p1Amt, idempotencyKey: makeUuid("90000001", 2) },
      { repository: store.paymentRepository, now: paymentClock, generateReceiptNumber: nextRcp },
    );
    expect(p1.billStatus).toBe(BillStatus.PARTIALLY_PAID);

    const p2 = await recordPayment(
      fixture.actors.collectorA,
      { billId: multiPartialBill.id, amount: p2Amt, idempotencyKey: makeUuid("90000001", 3) },
      { repository: store.paymentRepository, now: paymentClock, generateReceiptNumber: nextRcp },
    );
    expect(p2.billStatus).toBe(BillStatus.PARTIALLY_PAID);

    const p3 = await recordPayment(
      fixture.actors.collectorA,
      { billId: multiPartialBill.id, amount: p3Amt, idempotencyKey: makeUuid("90000001", 4) },
      { repository: store.paymentRepository, now: paymentClock, generateReceiptNumber: nextRcp },
    );
    expect(p3.billStatus).toBe(BillStatus.PAID);
    expect(p3.remainingBalance.toFixed(2)).toBe("0.00");

    // 3) Idempotent retry (T-21) after bill reached PAID -> replays cleanly without duplicate
    const replayP3 = await recordPayment(
      fixture.actors.collectorA,
      { billId: multiPartialBill.id, amount: p3Amt, idempotencyKey: makeUuid("90000001", 4) },
      { repository: store.paymentRepository, now: paymentClock, generateReceiptNumber: nextRcp },
    );
    expect(replayP3.replayed).toBe(true);
    expect(replayP3.payment.id).toBe(p3.payment.id);
    expect(replayP3.receiptNumber).toBe(p3.receiptNumber);

    // 4) Partial-only payment on Route C bill by collectorB
    const partialOnly = await recordPayment(
      fixture.actors.collectorB,
      {
        billId: openPartialBill.id,
        amount: "20.00",
        idempotencyKey: makeUuid("90000001", 5),
      },
      { repository: store.paymentRepository, now: paymentClock, generateReceiptNumber: nextRcp },
    );
    expect(partialOnly.billStatus).toBe(BillStatus.PARTIALLY_PAID);
    const expectedRemainingPartial = openPartialBill.totalAmount.minus(new Prisma.Decimal("20.00")).toFixed(2);
    expect(partialOnly.remainingBalance.toFixed(2)).toBe(expectedRemainingPartial);

    // 5) Reject OVERPAYMENT and BILL_ALREADY_PAID cleanly
    await expect(
      recordPayment(
        fixture.actors.collectorB,
        {
          billId: openPartialBill.id,
          amount: openPartialBill.totalAmount.toFixed(2),
          idempotencyKey: makeUuid("90000001", 6),
        },
        { repository: store.paymentRepository },
      ),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof PaymentConflictError && err.reason === "OVERPAYMENT",
    );

    await expect(
      recordPayment(
        fixture.actors.collectorA,
        {
          billId: fullBill.id,
          amount: "1.00",
          idempotencyKey: makeUuid("90000001", 7),
        },
        { repository: store.paymentRepository },
      ),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof PaymentConflictError && err.reason === "BILL_ALREADY_PAID",
    );

    // Unique receipts & exact audit counts (5 new payments; 1 replay created 0 new rows)
    expect(store.payments).toHaveLength(5);
    const receipts = store.payments.map((p) => p.receiptNumber);
    expect(new Set(receipts).size).toBe(5);
    expect(store.auditLogs.filter((l) => l.action === "PAYMENT_RECORDED")).toHaveLength(5);

    // Reconcile billing.service.ts listBills/getBill with payment.service.ts
    const operatorBills = await listBills({ billingMonth: CYCLE_BILLING_MONTH_STR }, fixture.actors.operator);
    expect(operatorBills).toHaveLength(300);

    const partialView = await getBill(openPartialBill.id, fixture.actors.operator);
    expect(partialView.status).toBe(BillStatus.PARTIALLY_PAID);
    expect(partialView.paidAmount).toBe("20.00");
    expect(partialView.outstandingAmount).toBe(expectedRemainingPartial);

    const totalPaid = addCentsStrings(operatorBills.map((b) => b.paidAmount));
    const totalOutstanding = addCentsStrings(operatorBills.map((b) => b.outstandingAmount));
    expect(addCentsStrings([totalPaid, totalOutstanding])).toBe(fixture.expectedGrandTotalBilled);
  });
});

/* ============================================================================
   5. TDD §8.3 Primary MVP Acceptance Test (Route A — Al-Nour)
   ============================================================================ */
describe("TDD §8.3 Primary MVP Acceptance Test (Route A — Al-Nour)", () => {
  it("runs steps 1–8 and recovery test (a) with exact S1=46.00, S2=50.50, S3=64.00 numbers", async () => {
    const alNour = buildAlNourAcceptanceFixture();
    const store = createBillingCycleTestStore(alNour.dataset);
    prismaRef.current = store.prismaClient;

    // Step 3: Generate Nov 2026 bills -> 3 bills (S1=46.00, S2=50.50, S3=64.00)
    const run1 = await generateMonthlyBills(CYCLE_BILLING_MONTH_STR, alNour.actors.operator.id);
    expect(run1.created).toHaveLength(3);

    const billBySub = new Map(store.bills.map((b) => [b.subscriptionId, b]));
    const s1Bill = billBySub.get(alNour.ids.s1SubscriptionId)!;
    const s2Bill = billBySub.get(alNour.ids.s2SubscriptionId)!;
    const s3Bill = billBySub.get(alNour.ids.s3SubscriptionId)!;

    expect(s1Bill.totalAmount.toFixed(2)).toBe(alNour.expected.s1Total); // 46.00
    expect(s2Bill.consumptionKwh.toFixed(3)).toBe("90.000");
    expect(s2Bill.currentReadingSnapshot.toFixed(3)).toBe("2090.000");
    expect(s2Bill.totalAmount.toFixed(2)).toBe(alNour.expected.s2Total); // 50.50
    expect(s3Bill.totalAmount.toFixed(2)).toBe(alNour.expected.s3Total); // 64.00

    // Original suspicious reading (1900.000) stayed preserved on S2 MeterReading.
    const s2Reading = store.meterReadings.find((r) => r.subscriptionId === alNour.ids.s2SubscriptionId)!;
    expect(s2Reading.submittedValue.toFixed(3)).toBe("1900.000");
    expect(s2Reading.approvedValue?.toFixed(3)).toBe("2090.000");

    // Step 4: Re-running bill generation creates 0 duplicates
    const run2 = await generateMonthlyBills(CYCLE_BILLING_MONTH_STR, alNour.actors.operator.id);
    expect(run2.created).toHaveLength(0);
    expect(run2.alreadyBilled).toHaveLength(3);
    expect(store.bills).toHaveLength(3);

    // Step 5: Collector records 20.00 then 26.00 for S1
    const s1Pay1 = await recordPayment(
      alNour.actors.collectorA,
      { billId: s1Bill.id, amount: "20.00", idempotencyKey: makeUuid("91000001", 1) },
      { repository: store.paymentRepository },
    );
    expect(s1Pay1.billStatus).toBe(BillStatus.PARTIALLY_PAID);
    expect(s1Pay1.remainingBalance.toFixed(2)).toBe("26.00");

    const s1Pay2Key = makeUuid("91000001", 2);
    const s1Pay2 = await recordPayment(
      alNour.actors.collectorA,
      { billId: s1Bill.id, amount: "26.00", idempotencyKey: s1Pay2Key },
      { repository: store.paymentRepository },
    );
    expect(s1Pay2.billStatus).toBe(BillStatus.PAID);
    expect(s1Pay2.remainingBalance.toFixed(2)).toBe("0.00");
    expect(s1Pay1.receiptNumber).not.toBe(s1Pay2.receiptNumber);

    // Recovery (a): repeating Step 5 payment with the same idempotencyKey returns one payment & receipt
    const replayS1Pay2 = await recordPayment(
      alNour.actors.collectorA,
      { billId: s1Bill.id, amount: "26.00", idempotencyKey: s1Pay2Key },
      { repository: store.paymentRepository },
    );
    expect(replayS1Pay2.replayed).toBe(true);
    expect(replayS1Pay2.receiptNumber).toBe(s1Pay2.receiptNumber);
    expect(store.payments).toHaveLength(2);

    // Step 6: Trying 5.00 on paid S1 rejected with BILL_ALREADY_PAID; 51.00 on S2 rejected OVERPAYMENT
    await expect(
      recordPayment(
        alNour.actors.collectorA,
        { billId: s1Bill.id, amount: "5.00", idempotencyKey: makeUuid("91000001", 3) },
        { repository: store.paymentRepository },
      ),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof PaymentConflictError && err.reason === "BILL_ALREADY_PAID",
    );

    await expect(
      recordPayment(
        alNour.actors.collectorA,
        { billId: s2Bill.id, amount: "51.00", idempotencyKey: makeUuid("91000001", 4) },
        { repository: store.paymentRepository },
      ),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof PaymentConflictError && err.reason === "OVERPAYMENT",
    );

    // Step 7: Operator bill summary reconciles billed 160.50, collected 46.00, outstanding 114.50
    const operatorBills = await listBills({ billingMonth: CYCLE_BILLING_MONTH_STR }, alNour.actors.operator);
    expect(addCentsStrings(operatorBills.map((b) => b.totalAmount))).toBe(alNour.expected.totalBilled);
    expect(addCentsStrings(operatorBills.map((b) => b.paidAmount))).toBe(alNour.expected.collectedAfterStep5);
    expect(addCentsStrings(operatorBills.map((b) => b.outstandingAmount))).toBe(
      alNour.expected.outstandingAfterStep5,
    );

    // Step 8: Subscriber S2 sees only own bill (50.50); requesting S1's bill returns 404 NOT_FOUND
    const s2Bills = await listBills({}, alNour.actors.subscriberS2);
    expect(s2Bills).toHaveLength(1);
    expect(s2Bills[0].id).toBe(s2Bill.id);
    expect(s2Bills[0].totalAmount).toBe(alNour.expected.s2Total);

    await expect(getBill(s1Bill.id, alNour.actors.subscriberS2)).rejects.toSatisfy(
      (err: unknown) => err instanceof ServiceError && err.code === "NOT_FOUND",
    );
  });

  it("TDD §8.3 recovery (b): rolls back failed payment transaction cleanly and succeeds on retry", async () => {
    const alNour = buildAlNourAcceptanceFixture();
    let failAudit = true;
    const store = createBillingCycleTestStore(alNour.dataset, {
      onCreatePaymentAuditLog() {
        if (failAudit) {
          throw new Error("Simulated Neon write failure during payment");
        }
      },
    });
    prismaRef.current = store.prismaClient;

    await generateMonthlyBills(CYCLE_BILLING_MONTH_STR, alNour.actors.operator.id);
    const s3Bill = store.bills.find((b) => b.subscriptionId === alNour.ids.s3SubscriptionId)!;

    await expect(
      recordPayment(
        alNour.actors.collectorA,
        { billId: s3Bill.id, amount: "64.00", idempotencyKey: makeUuid("91000001", 9) },
        { repository: store.paymentRepository },
      ),
    ).rejects.toThrow("Simulated Neon write failure during payment");

    expect(store.payments).toHaveLength(0);
    expect(
      store.bills.find((b) => b.subscriptionId === alNour.ids.s3SubscriptionId)!.status,
    ).toBe(BillStatus.UNPAID);

    failAudit = false;
    const retryResult = await recordPayment(
      alNour.actors.collectorA,
      { billId: s3Bill.id, amount: "64.00", idempotencyKey: makeUuid("91000001", 9) },
      { repository: store.paymentRepository },
    );

    expect(retryResult.billStatus).toBe(BillStatus.PAID);
    expect(store.payments).toHaveLength(1);
    expect(
      store.bills.find((b) => b.subscriptionId === alNour.ids.s3SubscriptionId)!.status,
    ).toBe(BillStatus.PAID);
  });
});

/* ============================================================================
   5B. PRD §6 Primary MVP Acceptance Test (Route A — Al-Nour, 5 subscribers S1–S5)
   ============================================================================ */
describe("PRD §6 Primary MVP Acceptance Test (Route A — Al-Nour, 5 subscribers S1–S5)", () => {
  it("runs S1–S5 end-to-end with S5 flagged 850 -> 950 review and $293.00 / $147.50 / $145.50 totals", async () => {
    const prd = buildPrdAlNour5SubscriberFixture();
    const store = createBillingCycleTestStore(prd.dataset);
    prismaRef.current = store.prismaClient;

    // 1. Initial bill run while S5 (850.000) is FLAGGED -> 4 bills created, S5 skipped (READING_FLAGGED)
    const initialRun = await generateMonthlyBills(CYCLE_BILLING_MONTH_STR, prd.actors.operator.id);
    expect(initialRun.created).toHaveLength(4);
    expect(initialRun.alreadyBilled).toHaveLength(0);
    expect(initialRun.skipped).toEqual([
      { subscriptionId: prd.ids.s5SubscriptionId, reason: "READING_FLAGGED" },
    ]);

    // 2. Operator resolves S5 (850.000 preserved, approvedValue = 950.000 -> 50.000 kWh), re-runs billing
    const s5Reading = store.meterReadings.find((r) => r.subscriptionId === prd.ids.s5SubscriptionId)!;
    expect(s5Reading.submittedValue.toFixed(3)).toBe("850.000");
    s5Reading.status = ReadingStatus.RESOLVED;
    s5Reading.approvedValue = new Prisma.Decimal("950.000");
    s5Reading.consumptionKwh = new Prisma.Decimal("50.000");

    const postReviewRun = await generateMonthlyBills(CYCLE_BILLING_MONTH_STR, prd.actors.operator.id);
    expect(postReviewRun.created).toEqual([
      { billId: expect.any(String), subscriptionId: prd.ids.s5SubscriptionId },
    ]);
    expect(postReviewRun.alreadyBilled).toHaveLength(4);
    expect(postReviewRun.skipped).toHaveLength(0);

    // 3. Repeat bill run creates 0 duplicate bills
    const repeatRun = await generateMonthlyBills(CYCLE_BILLING_MONTH_STR, prd.actors.operator.id);
    expect(repeatRun.created).toHaveLength(0);
    expect(repeatRun.alreadyBilled).toHaveLength(5);
    expect(store.bills).toHaveLength(5);

    const billBySub = new Map(store.bills.map((b) => [b.subscriptionId, b]));
    const s1Bill = billBySub.get(prd.ids.s1SubscriptionId)!;
    const s2Bill = billBySub.get(prd.ids.s2SubscriptionId)!;
    const s3Bill = billBySub.get(prd.ids.s3SubscriptionId)!;
    const s4Bill = billBySub.get(prd.ids.s4SubscriptionId)!;
    const s5Bill = billBySub.get(prd.ids.s5SubscriptionId)!;

    expect(s1Bill.totalAmount.toFixed(2)).toBe(prd.expected.s1Total); // 77.50
    expect(s2Bill.totalAmount.toFixed(2)).toBe(prd.expected.s2Total); // 46.00
    expect(s3Bill.totalAmount.toFixed(2)).toBe(prd.expected.s3Total); // 100.00
    expect(s4Bill.totalAmount.toFixed(2)).toBe(prd.expected.s4Total); // 37.00
    expect(s5Bill.totalAmount.toFixed(2)).toBe(prd.expected.s5Total); // 32.50
    expect(s5Bill.previousReadingSnapshot.toFixed(3)).toBe("900.000");
    expect(s5Bill.currentReadingSnapshot.toFixed(3)).toBe("950.000");
    expect(s5Bill.consumptionKwh.toFixed(3)).toBe("50.000");
    expect(s5Reading.submittedValue.toFixed(3)).toBe("850.000");
    expect(s5Reading.approvedValue.toFixed(3)).toBe("950.000");

    // 4. Collector records S1=$77.50, S2=$20.00, S3=$50.00 with 3 unique receipts
    const payS1 = await recordPayment(
      prd.actors.collectorA,
      { billId: s1Bill.id, amount: "77.50", idempotencyKey: makeUuid("93000001", 1) },
      { repository: store.paymentRepository },
    );
    expect(payS1.billStatus).toBe(BillStatus.PAID);
    expect(payS1.remainingBalance.toFixed(2)).toBe("0.00");

    const payS2 = await recordPayment(
      prd.actors.collectorA,
      { billId: s2Bill.id, amount: "20.00", idempotencyKey: makeUuid("93000001", 2) },
      { repository: store.paymentRepository },
    );
    expect(payS2.billStatus).toBe(BillStatus.PARTIALLY_PAID);
    expect(payS2.remainingBalance.toFixed(2)).toBe("26.00");

    const payS3 = await recordPayment(
      prd.actors.collectorA,
      { billId: s3Bill.id, amount: "50.00", idempotencyKey: makeUuid("93000001", 3) },
      { repository: store.paymentRepository },
    );
    expect(payS3.billStatus).toBe(BillStatus.PARTIALLY_PAID);
    expect(payS3.remainingBalance.toFixed(2)).toBe("50.00");

    expect(
      new Set([payS1.receiptNumber, payS2.receiptNumber, payS3.receiptNumber]).size,
    ).toBe(3);

    // Operator dashboard/bill summary reconciles 5 bills, $293.00 billed, $147.50 collected, $145.50 outstanding, 0 FLAGGED
    const operatorBills = await listBills({ billingMonth: CYCLE_BILLING_MONTH_STR }, prd.actors.operator);
    expect(operatorBills).toHaveLength(5);
    expect(addCentsStrings(operatorBills.map((b) => b.totalAmount))).toBe(prd.expected.totalBilled);
    expect(addCentsStrings(operatorBills.map((b) => b.paidAmount))).toBe(prd.expected.totalCollected);
    expect(addCentsStrings(operatorBills.map((b) => b.outstandingAmount))).toBe(
      prd.expected.totalOutstanding,
    );
    expect(store.meterReadings.filter((r) => r.status === ReadingStatus.FLAGGED)).toHaveLength(0);

    const viewByBillId = new Map(operatorBills.map((b) => [b.id, b]));
    expect(viewByBillId.get(s1Bill.id)!.outstandingAmount).toBe("0.00");
    expect(viewByBillId.get(s2Bill.id)!.outstandingAmount).toBe("26.00");
    expect(viewByBillId.get(s3Bill.id)!.outstandingAmount).toBe("50.00");
    expect(viewByBillId.get(s4Bill.id)!.outstandingAmount).toBe("37.00");
    expect(viewByBillId.get(s5Bill.id)!.outstandingAmount).toBe("32.50");

    // 5. Subscriber S2 sees only own $46.00 bill (5A, 80 kWh, $20 paid, $26 balance) and own $20 payment
    const s2Bills = await listBills({}, prd.actors.subscriberS2);
    expect(s2Bills).toHaveLength(1);
    expect(s2Bills[0]).toMatchObject({
      id: s2Bill.id,
      amperageSnapshot: "5.00",
      consumptionKwh: "80.000",
      totalAmount: "46.00",
      paidAmount: "20.00",
      outstandingAmount: "26.00",
      status: BillStatus.PARTIALLY_PAID,
    });

    const s2Payments = await listPayments(
      prd.actors.subscriberS2,
      {},
      { repository: store.paymentRepository },
    );
    expect(s2Payments).toHaveLength(1);
    expect(s2Payments[0].amount.toFixed(2)).toBe("20.00");

    await expect(getBill(s3Bill.id, prd.actors.subscriberS2)).rejects.toSatisfy(
      (err: unknown) => err instanceof ServiceError && err.code === "NOT_FOUND",
    );
    await expect(
      getPaymentById(prd.actors.subscriberS2, payS3.payment.id, {
        repository: store.paymentRepository,
      }),
    ).rejects.toSatisfy((err: unknown) => err instanceof AuthError && err.code === "NOT_FOUND");

    // 6. Collector attempting $0.00 (ZodError) or $30.00 (> $26 balance, OVERPAYMENT) on S2 is rejected cleanly
    await expect(
      recordPayment(
        prd.actors.collectorA,
        { billId: s2Bill.id, amount: "0.00", idempotencyKey: makeUuid("93000001", 4) },
        { repository: store.paymentRepository },
      ),
    ).rejects.toBeInstanceOf(ZodError);

    await expect(
      recordPayment(
        prd.actors.collectorA,
        { billId: s2Bill.id, amount: "30.00", idempotencyKey: makeUuid("93000001", 5) },
        { repository: store.paymentRepository },
      ),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof PaymentConflictError && err.reason === "OVERPAYMENT",
    );

    expect(store.payments).toHaveLength(3);
    expect((await getBill(s2Bill.id, prd.actors.operator)).outstandingAmount).toBe("26.00");
  });
});

/* ============================================================================
   6. Cross-role RBAC & ownership scoping across both services (T-13 to T-15)
   ============================================================================ */
describe("SCRUM-120 (5.2): cross-role RBAC & scoping across bills and payments", () => {
  it("enforces OPERATOR ALL, COLLECTOR ASSIGNED_ROUTES, SUBSCRIBER OWN (404 foreign), and blocks READER", async () => {
    const fixture = build300BillCycleFixture();
    const store = createBillingCycleTestStore(fixture.dataset);
    prismaRef.current = store.prismaClient;

    await generateMonthlyBills(CYCLE_BILLING_MONTH_STR, fixture.actors.operator.id);

    const routeABill = store.bills.find(
      (b) => b.subscriptionId === fixture.eligibleExpectations[0].subscriptionId,
    )!; // owned by sampleSubscriberA (index 0, Route A)
    const routeCBill = store.bills.find(
      (b) => b.subscriptionId === fixture.eligibleExpectations[2].subscriptionId,
    )!; // owned by sampleSubscriberC (index 2, Route C)

    const payA = await recordPayment(
      fixture.actors.collectorA,
      { billId: routeABill.id, amount: "10.00", idempotencyKey: makeUuid("92000001", 1) },
      { repository: store.paymentRepository },
    );
    const payC = await recordPayment(
      fixture.actors.collectorB,
      { billId: routeCBill.id, amount: "10.00", idempotencyKey: makeUuid("92000001", 2) },
      { repository: store.paymentRepository },
    );

    // OPERATOR sees all 300 bills and all payments
    expect(await listBills({}, fixture.actors.operator)).toHaveLength(300);
    expect(await listPayments(fixture.actors.operator, {}, { repository: store.paymentRepository })).toHaveLength(2);

    // collectorA (Routes A + B) sees 200 bills and only payA
    const collectorABills = await listBills({}, fixture.actors.collectorA);
    expect(collectorABills).toHaveLength(200);
    expect(collectorABills.every((b) => b.route.id !== fixture.routeIds.routeC)).toBe(true);
    const collectorAPayments = await listPayments(
      fixture.actors.collectorA,
      {},
      { repository: store.paymentRepository },
    );
    expect(collectorAPayments.map((p) => p.id)).toEqual([payA.payment.id]);

    // collectorB (Route C) sees 100 bills, only payC, and is FORBIDDEN on Route A
    const collectorBBills = await listBills({}, fixture.actors.collectorB);
    expect(collectorBBills).toHaveLength(100);
    const collectorBPayments = await listPayments(
      fixture.actors.collectorB,
      {},
      { repository: store.paymentRepository },
    );
    expect(collectorBPayments.map((p) => p.id)).toEqual([payC.payment.id]);
    await expect(
      recordPayment(
        fixture.actors.collectorB,
        { billId: routeABill.id, amount: "5.00", idempotencyKey: makeUuid("92000001", 3) },
        { repository: store.paymentRepository },
      ),
    ).rejects.toSatisfy((err: unknown) => err instanceof AuthError && err.code === "FORBIDDEN");

    await expect(
      getPaymentById(fixture.actors.collectorB, payA.payment.id, {
        repository: store.paymentRepository,
      }),
    ).rejects.toSatisfy((err: unknown) => err instanceof AuthError && err.code === "FORBIDDEN");

    // SUBSCRIBER A sees only own bill & payment; foreign records return 404 NOT_FOUND
    const subABills = await listBills({}, fixture.actors.sampleSubscriberA);
    expect(subABills.map((b) => b.id)).toEqual([routeABill.id]);
    const subAPayments = await listPayments(
      fixture.actors.sampleSubscriberA,
      {},
      { repository: store.paymentRepository },
    );
    expect(subAPayments.map((p) => p.id)).toEqual([payA.payment.id]);

    await expect(getBill(routeCBill.id, fixture.actors.sampleSubscriberA)).rejects.toSatisfy(
      (err: unknown) => err instanceof ServiceError && err.code === "NOT_FOUND",
    );
    await expect(
      getPaymentById(fixture.actors.sampleSubscriberA, payC.payment.id, {
        repository: store.paymentRepository,
      }),
    ).rejects.toSatisfy((err: unknown) => err instanceof AuthError && err.code === "NOT_FOUND");

    // METER_READER has no access to bills or payments
    await expect(listBills({}, fixture.actors.reader)).rejects.toBeInstanceOf(ServiceError);
    await expect(
      listPayments(fixture.actors.reader, {}, { repository: store.paymentRepository }),
    ).rejects.toSatisfy((err: unknown) => err instanceof AuthError && err.code === "FORBIDDEN");
    await expect(
      recordPayment(
        fixture.actors.reader,
        { billId: routeABill.id, amount: "5.00", idempotencyKey: makeUuid("92000001", 4) },
        { repository: store.paymentRepository },
      ),
    ).rejects.toSatisfy((err: unknown) => err instanceof AuthError && err.code === "FORBIDDEN");
  });
});
