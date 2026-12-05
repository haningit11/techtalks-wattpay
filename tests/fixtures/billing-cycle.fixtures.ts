import { Prisma } from "@/generated/prisma/client";
import {
  BillStatus,
  ReadingStatus,
  SubscriptionStatus,
  UserRole,
} from "@/generated/prisma/enums";
import type { SessionUser } from "@/server/auth/guards";
import type {
  ActiveActorRecord,
  BillForPayment,
  CreatePaymentRecordInput,
  PaymentAuditInput,
  PaymentListCriteria,
  PaymentRepository,
  PaymentWithContext,
} from "@/server/services/payment.service";
import { PaymentNotFoundError } from "@/server/services/payment.service";

export const CYCLE_BILLING_MONTH_STR = "2026-11-01";
export const CYCLE_BILLING_MONTH_DATE = new Date("2026-11-01T00:00:00.000Z");
export const PRIOR_MONTH_DATE = new Date("2026-10-01T00:00:00.000Z");
export const SERVICE_DEFAULT_START = new Date("2026-01-01T00:00:00.000Z");

export function makeUuid(prefixHex: string, index: number): string {
  const head = prefixHex.replace(/[^0-9a-f]/gi, "").padStart(8, "0").slice(0, 8).toLowerCase();
  const tail = index.toString(16).padStart(12, "0").slice(-12);
  return `${head}-0000-4000-8000-${tail}`;
}

function parseScaledBigInt(value: string, scale: number): bigint {
  const trimmed = value.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid non-negative decimal string: "${value}"`);
  }
  const integerPart = match[1];
  const fractionPart = match[2] ?? "";
  if (fractionPart.length > scale) {
    throw new Error(`Decimal "${value}" exceeds expected scale ${scale}.`);
  }
  return BigInt(integerPart + fractionPart.padEnd(scale, "0"));
}

function formatScaledBigInt(value: bigint, scale: number): string {
  if (value < BigInt(0)) {
    throw new Error(`Cannot format negative scaled value: ${value.toString()}`);
  }
  const divisor = BigInt(10) ** BigInt(scale);
  const whole = value / divisor;
  const fraction = (value % divisor).toString().padStart(scale, "0");
  return `${whole.toString()}.${fraction}`;
}

export interface ExpectedBillAmounts {
  consumptionKwh: string;
  energyCharge: string;
  fixedFee: string;
  totalAmount: string;
}

/**
 * Independent billing oracle built exclusively on BigInt scaled integers (no floats, no Prisma.Decimal).
 * Validates billing calculations independently from production services.
 */
export function computeExpectedBillAmounts(
  previousKwh: string,
  currentKwh: string,
  ratePerKwh: string,
  fixedFee: string,
): ExpectedBillAmounts {
  const prevMilli = parseScaledBigInt(previousKwh, 3);
  const currMilli = parseScaledBigInt(currentKwh, 3);
  if (currMilli < prevMilli) {
    throw new Error(`Current reading (${currentKwh}) cannot be below previous (${previousKwh}).`);
  }

  const consumptionMilli = currMilli - prevMilli;
  const rateScaled = parseScaledBigInt(ratePerKwh, 4);
  const fixedCents = parseScaledBigInt(fixedFee, 2);

  // consumption (10^-3) * rate (10^-4) = 10^-7; divide by 10^5 with ROUND_HALF_UP for cents (10^-2).
  const rawEnergyTenMillionths = consumptionMilli * rateScaled;
  const energyDivisor = BigInt(100_000);
  const halfStep = BigInt(50_000);
  const energyCents = (rawEnergyTenMillionths + halfStep) / energyDivisor;
  const totalCents = energyCents + fixedCents;

  return {
    consumptionKwh: formatScaledBigInt(consumptionMilli, 3),
    energyCharge: formatScaledBigInt(energyCents, 2),
    fixedFee: formatScaledBigInt(fixedCents, 2),
    totalAmount: formatScaledBigInt(totalCents, 2),
  };
}

export function addCentsStrings(values: readonly string[]): string {
  let sum = BigInt(0);
  for (const val of values) {
    sum += parseScaledBigInt(val, 2);
  }
  return formatScaledBigInt(sum, 2);
}

export interface StoredUser {
  id: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  subscriberIsActive: boolean | null;
}

export interface StoredRoute {
  id: string;
  name: string;
  isActive: boolean;
}

export interface StoredBuilding {
  id: string;
  name: string;
  routeId: string;
}

export interface StoredRouteAssignment {
  userId: string;
  routeId: string;
  isActive: boolean;
}

export interface StoredSubscriber {
  id: string;
  fullName: string;
  address: string;
  routeId: string;
  buildingId: string;
  userId: string | null;
}

export interface StoredSubscription {
  id: string;
  subscriberId: string;
  amperage: Prisma.Decimal;
  startDate: Date;
  endDate: Date | null;
  status: SubscriptionStatus;
}

export interface StoredTariff {
  id: string;
  name: string;
  billingMonth: Date;
  amperage: Prisma.Decimal | null;
  ratePerKwh: Prisma.Decimal;
  fixedFee: Prisma.Decimal;
  currency: string;
  isActive: boolean;
}

export interface StoredMeterReading {
  id: string;
  subscriptionId: string;
  billingMonth: Date;
  previousReadingValue: Prisma.Decimal | null;
  submittedValue: Prisma.Decimal;
  approvedValue: Prisma.Decimal | null;
  consumptionKwh: Prisma.Decimal | null;
  status: ReadingStatus;
}

export interface StoredBill {
  id: string;
  subscriptionId: string;
  meterReadingId: string;
  tariffId: string;
  billingMonth: Date;
  amperageSnapshot: Prisma.Decimal;
  previousReadingSnapshot: Prisma.Decimal;
  currentReadingSnapshot: Prisma.Decimal;
  consumptionKwh: Prisma.Decimal;
  ratePerKwh: Prisma.Decimal;
  energyCharge: Prisma.Decimal;
  fixedFee: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
  currency: string;
  status: BillStatus;
  generatedByUserId: string;
  generatedAt: Date;
}

export interface StoredPayment {
  id: string;
  billId: string;
  amount: Prisma.Decimal;
  currency: string;
  paymentDate: Date;
  receiptNumber: string;
  idempotencyKey: string | null;
  recordedByUserId: string;
  notes: string | null;
  createdAt: Date;
}

export interface StoredAuditLog {
  userId: string;
  action: string;
  entityType: string;
  entityId: string;
  oldValue?: unknown;
  newValue?: unknown;
  description?: string;
}

export interface EligibleBillExpectation {
  index: number;
  subscriptionId: string;
  subscriberId: string;
  subscriberUserId: string | null;
  routeId: string;
  buildingId: string;
  readingId: string;
  readingStatus: "ACCEPTED" | "RESOLVED";
  subscriptionStatus: "ACTIVE" | "ENDED";
  expectedTariffId: string;
  expectedAmperage: string;
  expectedPrevious: string;
  expectedCurrent: string;
  expectedConsumptionKwh: string;
  expectedRatePerKwh: string;
  expectedEnergyCharge: string;
  expectedFixedFee: string;
  expectedTotalAmount: string;
  expectedCurrency: "USD";
}

export interface BillingCycleDataset {
  billingMonth: string;
  users: StoredUser[];
  routes: StoredRoute[];
  buildings: StoredBuilding[];
  assignments: StoredRouteAssignment[];
  subscribers: StoredSubscriber[];
  subscriptions: StoredSubscription[];
  tariffs: StoredTariff[];
  meterReadings: StoredMeterReading[];
}

export interface BillingCycle300Fixture {
  dataset: BillingCycleDataset;
  actors: {
    operator: SessionUser;
    collectorA: SessionUser;
    collectorB: SessionUser;
    reader: SessionUser;
    sampleSubscriberA: SessionUser;
    sampleSubscriberC: SessionUser;
  };
  routeIds: {
    routeA: string;
    routeB: string;
    routeC: string;
  };
  eligibleExpectations: EligibleBillExpectation[];
  expectedGrandTotalBilled: string;
  expectedSkipCounts: {
    READING_FLAGGED: number;
    NOT_BILLABLE: number;
    NO_TARIFF: number;
    NO_READING: number;
    OUTSIDE_SERVICE_PERIOD: number;
  };
  negativeIds: {
    flaggedReadingSubIds: string[];
    baselineReadingSubIds: string[];
    noTariffSubIds: string[];
    noReadingSubIds: string[];
    outsideServiceSubIds: string[];
    inactiveSubId: string;
    priorMonthReadingIds: string[];
  };
}

interface TierSpec {
  id: string;
  amperage: string;
  ratePerKwh: string;
  fixedFee: string;
  name: string;
}

const TIER_SPECS: readonly TierSpec[] = [
  { id: makeUuid("30000001", 1), amperage: "5.00", ratePerKwh: "0.4500", fixedFee: "10.00", name: "Nov 5A" },
  { id: makeUuid("30000001", 2), amperage: "10.00", ratePerKwh: "0.4275", fixedFee: "18.50", name: "Nov 10A" },
  { id: makeUuid("30000001", 3), amperage: "15.00", ratePerKwh: "0.3915", fixedFee: "25.00", name: "Nov 15A" },
  { id: makeUuid("30000001", 4), amperage: "20.00", ratePerKwh: "0.3755", fixedFee: "35.00", name: "Nov 20A" },
];

const CONSUMPTION_FRACTIONS_MILLI: readonly number[] = [
  0,
  125,
  250,
  375,
  500,
  625,
  750,
  875,
];

function formatMilli(milli: number): string {
  const whole = Math.floor(milli / 1000);
  const frac = String(milli % 1000).padStart(3, "0");
  return `${whole}.${frac}`;
}

export function build300BillCycleFixture(): BillingCycle300Fixture {
  const operatorId = makeUuid("10000001", 1);
  const collectorAId = makeUuid("10000001", 2);
  const collectorBId = makeUuid("10000001", 3);
  const readerId = makeUuid("10000001", 4);
  const subAUserId = makeUuid("10000001", 10);
  const subCUserId = makeUuid("10000001", 11);

  const routeA = makeUuid("20000001", 1);
  const routeB = makeUuid("20000001", 2);
  const routeC = makeUuid("20000001", 3);
  const routeIds = [routeA, routeB, routeC] as const;

  const buildings: StoredBuilding[] = [
    { id: makeUuid("21000001", 1), name: "Al-Nour Building", routeId: routeA },
    { id: makeUuid("21000001", 2), name: "Cedar Heights", routeId: routeA },
    { id: makeUuid("21000001", 3), name: "Hamra Tower", routeId: routeB },
    { id: makeUuid("21000001", 4), name: "Verdun Court", routeId: routeB },
    { id: makeUuid("21000001", 5), name: "Achrafieh Block", routeId: routeC },
    { id: makeUuid("21000001", 6), name: "Badaro Residence", routeId: routeC },
  ];

  const routes: StoredRoute[] = [
    { id: routeA, name: "Route A", isActive: true },
    { id: routeB, name: "Route B", isActive: true },
    { id: routeC, name: "Route C", isActive: true },
  ];

  const users: StoredUser[] = [
    { id: operatorId, fullName: "Demo Operator", role: UserRole.OPERATOR, isActive: true, subscriberIsActive: null },
    { id: collectorAId, fullName: "Collector A-B", role: UserRole.PAYMENT_COLLECTOR, isActive: true, subscriberIsActive: null },
    { id: collectorBId, fullName: "Collector C", role: UserRole.PAYMENT_COLLECTOR, isActive: true, subscriberIsActive: null },
    { id: readerId, fullName: "Cycle Reader", role: UserRole.METER_READER, isActive: true, subscriberIsActive: null },
    { id: subAUserId, fullName: "Portal Subscriber A", role: UserRole.SUBSCRIBER, isActive: true, subscriberIsActive: true },
    { id: subCUserId, fullName: "Portal Subscriber C", role: UserRole.SUBSCRIBER, isActive: true, subscriberIsActive: true },
  ];

  const assignments: StoredRouteAssignment[] = [
    { userId: collectorAId, routeId: routeA, isActive: true },
    { userId: collectorAId, routeId: routeB, isActive: true },
    { userId: collectorBId, routeId: routeC, isActive: true },
    { userId: readerId, routeId: routeA, isActive: true },
    { userId: readerId, routeId: routeB, isActive: true },
    { userId: readerId, routeId: routeC, isActive: true },
  ];

  const tariffs: StoredTariff[] = TIER_SPECS.map((tier) => ({
    id: tier.id,
    name: tier.name,
    billingMonth: CYCLE_BILLING_MONTH_DATE,
    amperage: new Prisma.Decimal(tier.amperage),
    ratePerKwh: new Prisma.Decimal(tier.ratePerKwh),
    fixedFee: new Prisma.Decimal(tier.fixedFee),
    currency: "USD",
    isActive: true,
  }));

  const subscribers: StoredSubscriber[] = [];
  const subscriptions: StoredSubscription[] = [];
  const meterReadings: StoredMeterReading[] = [];
  const eligibleExpectations: EligibleBillExpectation[] = [];

  for (let i = 0; i < 300; i++) {
    const seq = i + 1;
    const routeIdx = i % 3;
    const routeId = routeIds[routeIdx];
    const buildingOffset = Math.floor(i / 12) % 2;
    const buildingId = buildings[routeIdx * 2 + buildingOffset].id;
    const tier = TIER_SPECS[Math.floor(i / 3) % 4];

    let linkedUserId: string | null = null;
    if (i === 0) linkedUserId = subAUserId; // Route A subscriber portal account
    if (i === 2) linkedUserId = subCUserId; // Route C subscriber portal account

    const subscriberId = makeUuid("40000001", seq);
    const subscriptionId = makeUuid("41000001", seq);
    const readingId = makeUuid("42000001", seq);

    subscribers.push({
      id: subscriberId,
      fullName: `Cycle Subscriber ${String(seq).padStart(3, "0")}`,
      address: `Building ${routeIdx * 2 + buildingOffset + 1}, Unit ${seq}`,
      routeId,
      buildingId,
      userId: linkedUserId,
    });

    // Include 5 ENDED subscriptions whose endDate >= 2026-11-01 (still billable for Nov 2026).
    const isEndedInMonth = i >= 295;
    const subscriptionStatus = isEndedInMonth
      ? SubscriptionStatus.ENDED
      : SubscriptionStatus.ACTIVE;
    const endDate = isEndedInMonth ? new Date("2026-11-20T00:00:00.000Z") : null;

    subscriptions.push({
      id: subscriptionId,
      subscriberId,
      amperage: new Prisma.Decimal(tier.amperage),
      startDate: SERVICE_DEFAULT_START,
      endDate,
      status: subscriptionStatus,
    });

    const isResolved = i % 5 === 4; // 60 RESOLVED, 240 ACCEPTED
    const prevMilli = (1000 + i * 10) * 1000;
    // Ensure index 4 (first RESOLVED) tests 0.000 kWh zero-consumption, others test half-up boundaries.
    const consumptionMilli =
      i === 4
        ? 0
        : (10 + ((i * 7) % 190)) * 1000 +
          CONSUMPTION_FRACTIONS_MILLI[i % CONSUMPTION_FRACTIONS_MILLI.length];
    const effectiveMilli = prevMilli + consumptionMilli;

    const prevStr = formatMilli(prevMilli);
    const effectiveStr = formatMilli(effectiveMilli);
    // Keep submittedValue distinctly different for all RESOLVED cases to verify approvedValue is used.
    const submittedStr = isResolved
      ? formatMilli(prevMilli > 100_000 ? prevMilli - 50_000 : prevMilli)
      : effectiveStr;
    const approvedStr = isResolved ? effectiveStr : null;
    const readingStatus = isResolved ? ReadingStatus.RESOLVED : ReadingStatus.ACCEPTED;

    meterReadings.push({
      id: readingId,
      subscriptionId,
      billingMonth: CYCLE_BILLING_MONTH_DATE,
      previousReadingValue: new Prisma.Decimal(prevStr),
      submittedValue: new Prisma.Decimal(submittedStr),
      approvedValue: approvedStr ? new Prisma.Decimal(approvedStr) : null,
      consumptionKwh: isResolved ? new Prisma.Decimal(formatMilli(consumptionMilli)) : new Prisma.Decimal(formatMilli(consumptionMilli)),
      status: readingStatus,
    });

    const expected = computeExpectedBillAmounts(
      prevStr,
      effectiveStr,
      tier.ratePerKwh,
      tier.fixedFee,
    );

    eligibleExpectations.push({
      index: i,
      subscriptionId,
      subscriberId,
      subscriberUserId: linkedUserId,
      routeId,
      buildingId,
      readingId,
      readingStatus: isResolved ? "RESOLVED" : "ACCEPTED",
      subscriptionStatus: isEndedInMonth ? "ENDED" : "ACTIVE",
      expectedTariffId: tier.id,
      expectedAmperage: tier.amperage,
      expectedPrevious: prevStr,
      expectedCurrent: effectiveStr,
      expectedConsumptionKwh: expected.consumptionKwh,
      expectedRatePerKwh: tier.ratePerKwh,
      expectedEnergyCharge: expected.energyCharge,
      expectedFixedFee: expected.fixedFee,
      expectedTotalAmount: expected.totalAmount,
      expectedCurrency: "USD",
    });
  }

  let negSeq = 500;
  const addNegativeSubscriber = (routeId: string, amperage: string, startDate: Date, endDate: Date | null, status: SubscriptionStatus) => {
    negSeq++;
    const subrId = makeUuid("40000001", negSeq);
    const subId = makeUuid("41000001", negSeq);
    const building = buildings.find((b) => b.routeId === routeId)!;
    subscribers.push({
      id: subrId,
      fullName: `Negative Case ${negSeq}`,
      address: `Unit ${negSeq}`,
      routeId,
      buildingId: building.id,
      userId: null,
    });
    subscriptions.push({
      id: subId,
      subscriberId: subrId,
      amperage: new Prisma.Decimal(amperage),
      startDate,
      endDate,
      status,
    });
    return subId;
  };

  // 1) 4 unresolved FLAGGED readings (READING_FLAGGED)
  const flaggedReadingSubIds: string[] = [];
  for (let k = 0; k < 4; k++) {
    const subId = addNegativeSubscriber(routeIds[k % 3], "5.00", SERVICE_DEFAULT_START, null, SubscriptionStatus.ACTIVE);
    flaggedReadingSubIds.push(subId);
    meterReadings.push({
      id: makeUuid("42000001", negSeq),
      subscriptionId: subId,
      billingMonth: CYCLE_BILLING_MONTH_DATE,
      previousReadingValue: new Prisma.Decimal("1500.000"),
      submittedValue: new Prisma.Decimal("1400.000"),
      approvedValue: null,
      consumptionKwh: null,
      status: ReadingStatus.FLAGGED,
    });
  }

  // 2) 3 BASELINE readings (NOT_BILLABLE)
  const baselineReadingSubIds: string[] = [];
  for (let k = 0; k < 3; k++) {
    const subId = addNegativeSubscriber(routeIds[k % 3], "10.00", SERVICE_DEFAULT_START, null, SubscriptionStatus.ACTIVE);
    baselineReadingSubIds.push(subId);
    meterReadings.push({
      id: makeUuid("42000001", negSeq),
      subscriptionId: subId,
      billingMonth: CYCLE_BILLING_MONTH_DATE,
      previousReadingValue: null,
      submittedValue: new Prisma.Decimal("500.000"),
      approvedValue: new Prisma.Decimal("500.000"),
      consumptionKwh: null,
      status: ReadingStatus.BASELINE,
    });
  }

  // 3) 3 active 30.00A subscriptions with ACCEPTED readings but no matching tariff (NO_TARIFF)
  const noTariffSubIds: string[] = [];
  for (let k = 0; k < 3; k++) {
    const subId = addNegativeSubscriber(routeIds[k % 3], "30.00", SERVICE_DEFAULT_START, null, SubscriptionStatus.ACTIVE);
    noTariffSubIds.push(subId);
    meterReadings.push({
      id: makeUuid("42000001", negSeq),
      subscriptionId: subId,
      billingMonth: CYCLE_BILLING_MONTH_DATE,
      previousReadingValue: new Prisma.Decimal("1000.000"),
      submittedValue: new Prisma.Decimal("1060.000"),
      approvedValue: null,
      consumptionKwh: new Prisma.Decimal("60.000"),
      status: ReadingStatus.ACCEPTED,
    });
  }

  // 4) 3 active subscriptions running in 2026-11 with no reading (NO_READING)
  const noReadingSubIds: string[] = [];
  for (let k = 0; k < 3; k++) {
    const subId = addNegativeSubscriber(routeIds[k % 3], "5.00", SERVICE_DEFAULT_START, null, SubscriptionStatus.ACTIVE);
    noReadingSubIds.push(subId);
  }

  // 5) 2 subscriptions outside service period with stray Nov readings (OUTSIDE_SERVICE_PERIOD)
  const outsideServiceSubIds: string[] = [];
  const futureSubId = addNegativeSubscriber(routeA, "5.00", new Date("2026-12-01T00:00:00.000Z"), null, SubscriptionStatus.ACTIVE);
  outsideServiceSubIds.push(futureSubId);
  meterReadings.push({
    id: makeUuid("42000001", negSeq),
    subscriptionId: futureSubId,
    billingMonth: CYCLE_BILLING_MONTH_DATE,
    previousReadingValue: new Prisma.Decimal("100.000"),
    submittedValue: new Prisma.Decimal("140.000"),
    approvedValue: null,
    consumptionKwh: new Prisma.Decimal("40.000"),
    status: ReadingStatus.ACCEPTED,
  });

  const endedPriorSubId = addNegativeSubscriber(routeB, "5.00", SERVICE_DEFAULT_START, new Date("2026-10-31T00:00:00.000Z"), SubscriptionStatus.ENDED);
  outsideServiceSubIds.push(endedPriorSubId);
  meterReadings.push({
    id: makeUuid("42000001", negSeq),
    subscriptionId: endedPriorSubId,
    billingMonth: CYCLE_BILLING_MONTH_DATE,
    previousReadingValue: new Prisma.Decimal("200.000"),
    submittedValue: new Prisma.Decimal("250.000"),
    approvedValue: null,
    consumptionKwh: new Prisma.Decimal("50.000"),
    status: ReadingStatus.ACCEPTED,
  });

  // 6) 1 INACTIVE (suspended) subscription with no reading (excluded from both bills & NO_READING)
  const inactiveSubId = addNegativeSubscriber(routeC, "5.00", SERVICE_DEFAULT_START, null, SubscriptionStatus.INACTIVE);

  // 7) 2 prior-month (2026-10-01) readings on existing Nov subscriptions (ignored by Nov run)
  const priorMonthReadingIds = [makeUuid("42000001", 901), makeUuid("42000001", 902)];
  meterReadings.push(
    {
      id: priorMonthReadingIds[0],
      subscriptionId: subscriptions[0].id,
      billingMonth: PRIOR_MONTH_DATE,
      previousReadingValue: new Prisma.Decimal("900.000"),
      submittedValue: new Prisma.Decimal("1000.000"),
      approvedValue: null,
      consumptionKwh: new Prisma.Decimal("100.000"),
      status: ReadingStatus.ACCEPTED,
    },
    {
      id: priorMonthReadingIds[1],
      subscriptionId: subscriptions[1].id,
      billingMonth: PRIOR_MONTH_DATE,
      previousReadingValue: new Prisma.Decimal("910.000"),
      submittedValue: new Prisma.Decimal("1010.000"),
      approvedValue: null,
      consumptionKwh: new Prisma.Decimal("100.000"),
      status: ReadingStatus.ACCEPTED,
    },
  );

  const expectedGrandTotalBilled = addCentsStrings(
    eligibleExpectations.map((e) => e.expectedTotalAmount),
  );

  return {
    dataset: {
      billingMonth: CYCLE_BILLING_MONTH_STR,
      users,
      routes,
      buildings,
      assignments,
      subscribers,
      subscriptions,
      tariffs,
      meterReadings,
    },
    actors: {
      operator: { id: operatorId, role: "OPERATOR", fullName: "Demo Operator" },
      collectorA: { id: collectorAId, role: "PAYMENT_COLLECTOR", fullName: "Collector A-B" },
      collectorB: { id: collectorBId, role: "PAYMENT_COLLECTOR", fullName: "Collector C" },
      reader: { id: readerId, role: "METER_READER", fullName: "Cycle Reader" },
      sampleSubscriberA: { id: subAUserId, role: "SUBSCRIBER", fullName: "Portal Subscriber A" },
      sampleSubscriberC: { id: subCUserId, role: "SUBSCRIBER", fullName: "Portal Subscriber C" },
    },
    routeIds: { routeA, routeB, routeC },
    eligibleExpectations,
    expectedGrandTotalBilled,
    expectedSkipCounts: {
      READING_FLAGGED: 4,
      NOT_BILLABLE: 3,
      NO_TARIFF: 3,
      NO_READING: 3,
      OUTSIDE_SERVICE_PERIOD: 2,
    },
    negativeIds: {
      flaggedReadingSubIds,
      baselineReadingSubIds,
      noTariffSubIds,
      noReadingSubIds,
      outsideServiceSubIds,
      inactiveSubId,
      priorMonthReadingIds,
    },
  };
}

export interface AlNourFixture {
  dataset: BillingCycleDataset;
  actors: {
    operator: SessionUser;
    collectorA: SessionUser;
    collectorB: SessionUser;
    reader: SessionUser;
    subscriberS2: SessionUser;
  };
  ids: {
    routeA: string;
    routeB: string;
    s1SubscriptionId: string;
    s2SubscriptionId: string;
    s3SubscriptionId: string;
  };
  expected: {
    s1Total: string;
    s2Total: string;
    s3Total: string;
    totalBilled: string;
    collectedAfterStep5: string;
    outstandingAfterStep5: string;
  };
}

/** Exact TDD §8.3 Primary MVP Acceptance Test fixture (Route A — Al-Nour). */
export function buildAlNourAcceptanceFixture(): AlNourFixture {
  const operatorId = makeUuid("60000001", 1);
  const collectorAId = makeUuid("60000001", 2);
  const collectorBId = makeUuid("60000001", 3);
  const readerId = makeUuid("60000001", 4);
  const s2UserId = makeUuid("60000001", 5);

  const routeA = makeUuid("61000001", 1);
  const routeB = makeUuid("61000001", 2);
  const buildingAlNour = makeUuid("62000001", 1);
  const tariffId = makeUuid("63000001", 1);

  const s1SubrId = makeUuid("64000001", 1);
  const s2SubrId = makeUuid("64000001", 2);
  const s3SubrId = makeUuid("64000001", 3);

  const s1SubId = makeUuid("65000001", 1);
  const s2SubId = makeUuid("65000001", 2);
  const s3SubId = makeUuid("65000001", 3);

  const s1Expected = computeExpectedBillAmounts("2000.000", "2080.000", "0.4500", "10.00");
  const s2Expected = computeExpectedBillAmounts("2000.000", "2090.000", "0.4500", "10.00");
  const s3Expected = computeExpectedBillAmounts("2000.000", "2120.000", "0.4500", "10.00");

  return {
    dataset: {
      billingMonth: CYCLE_BILLING_MONTH_STR,
      users: [
        { id: operatorId, fullName: "Al-Nour Operator", role: UserRole.OPERATOR, isActive: true, subscriberIsActive: null },
        { id: collectorAId, fullName: "Collector Route A", role: UserRole.PAYMENT_COLLECTOR, isActive: true, subscriberIsActive: null },
        { id: collectorBId, fullName: "Collector Route B", role: UserRole.PAYMENT_COLLECTOR, isActive: true, subscriberIsActive: null },
        { id: readerId, fullName: "Reader Route A", role: UserRole.METER_READER, isActive: true, subscriberIsActive: null },
        { id: s2UserId, fullName: "Subscriber S2", role: UserRole.SUBSCRIBER, isActive: true, subscriberIsActive: true },
      ],
      routes: [
        { id: routeA, name: "Route A", isActive: true },
        { id: routeB, name: "Route B", isActive: true },
      ],
      buildings: [{ id: buildingAlNour, name: "Al-Nour", routeId: routeA }],
      assignments: [
        { userId: collectorAId, routeId: routeA, isActive: true },
        { userId: collectorBId, routeId: routeB, isActive: true },
        { userId: readerId, routeId: routeA, isActive: true },
      ],
      subscribers: [
        { id: s1SubrId, fullName: "Subscriber S1", address: "Al-Nour Apt 1", routeId: routeA, buildingId: buildingAlNour, userId: null },
        { id: s2SubrId, fullName: "Subscriber S2", address: "Al-Nour Apt 2", routeId: routeA, buildingId: buildingAlNour, userId: s2UserId },
        { id: s3SubrId, fullName: "Subscriber S3", address: "Al-Nour Apt 3", routeId: routeA, buildingId: buildingAlNour, userId: null },
      ],
      subscriptions: [
        { id: s1SubId, subscriberId: s1SubrId, amperage: new Prisma.Decimal("5.00"), startDate: SERVICE_DEFAULT_START, endDate: null, status: SubscriptionStatus.ACTIVE },
        { id: s2SubId, subscriberId: s2SubrId, amperage: new Prisma.Decimal("5.00"), startDate: SERVICE_DEFAULT_START, endDate: null, status: SubscriptionStatus.ACTIVE },
        { id: s3SubId, subscriberId: s3SubrId, amperage: new Prisma.Decimal("5.00"), startDate: SERVICE_DEFAULT_START, endDate: null, status: SubscriptionStatus.ACTIVE },
      ],
      tariffs: [
        { id: tariffId, name: "Nov 2026 5A", billingMonth: CYCLE_BILLING_MONTH_DATE, amperage: new Prisma.Decimal("5.00"), ratePerKwh: new Prisma.Decimal("0.4500"), fixedFee: new Prisma.Decimal("10.00"), currency: "USD", isActive: true },
      ],
      meterReadings: [
        {
          id: makeUuid("66000001", 1),
          subscriptionId: s1SubId,
          billingMonth: CYCLE_BILLING_MONTH_DATE,
          previousReadingValue: new Prisma.Decimal("2000.000"),
          submittedValue: new Prisma.Decimal("2080.000"),
          approvedValue: null,
          consumptionKwh: new Prisma.Decimal("80.000"),
          status: ReadingStatus.ACCEPTED,
        },
        {
          id: makeUuid("66000001", 2),
          subscriptionId: s2SubId,
          billingMonth: CYCLE_BILLING_MONTH_DATE,
          previousReadingValue: new Prisma.Decimal("2000.000"),
          submittedValue: new Prisma.Decimal("1900.000"),
          approvedValue: new Prisma.Decimal("2090.000"),
          consumptionKwh: new Prisma.Decimal("90.000"),
          status: ReadingStatus.RESOLVED,
        },
        {
          id: makeUuid("66000001", 3),
          subscriptionId: s3SubId,
          billingMonth: CYCLE_BILLING_MONTH_DATE,
          previousReadingValue: new Prisma.Decimal("2000.000"),
          submittedValue: new Prisma.Decimal("2120.000"),
          approvedValue: null,
          consumptionKwh: new Prisma.Decimal("120.000"),
          status: ReadingStatus.ACCEPTED,
        },
      ],
    },
    actors: {
      operator: { id: operatorId, role: "OPERATOR", fullName: "Al-Nour Operator" },
      collectorA: { id: collectorAId, role: "PAYMENT_COLLECTOR", fullName: "Collector Route A" },
      collectorB: { id: collectorBId, role: "PAYMENT_COLLECTOR", fullName: "Collector Route B" },
      reader: { id: readerId, role: "METER_READER", fullName: "Reader Route A" },
      subscriberS2: { id: s2UserId, role: "SUBSCRIBER", fullName: "Subscriber S2" },
    },
    ids: {
      routeA,
      routeB,
      s1SubscriptionId: s1SubId,
      s2SubscriptionId: s2SubId,
      s3SubscriptionId: s3SubId,
    },
    expected: {
      s1Total: s1Expected.totalAmount, // 46.00
      s2Total: s2Expected.totalAmount, // 50.50
      s3Total: s3Expected.totalAmount, // 64.00
      totalBilled: addCentsStrings([s1Expected.totalAmount, s2Expected.totalAmount, s3Expected.totalAmount]), // 160.50
      collectedAfterStep5: "46.00",
      outstandingAfterStep5: "114.50",
    },
  };
}

export interface PrdAlNour5Fixture {
  dataset: BillingCycleDataset;
  actors: {
    operator: SessionUser;
    collectorA: SessionUser;
    reader: SessionUser;
    subscriberS2: SessionUser;
  };
  ids: {
    routeA: string;
    s1SubscriptionId: string;
    s2SubscriptionId: string;
    s3SubscriptionId: string;
    s4SubscriptionId: string;
    s5SubscriptionId: string;
  };
  expected: {
    s1Total: string;
    s2Total: string;
    s3Total: string;
    s4Total: string;
    s5Total: string;
    totalBilled: string;
    totalCollected: string;
    totalOutstanding: string;
  };
}

/** Original PRD Section 6 Primary MVP Acceptance Test fixture (Route A — Al-Nour, S1–S5). */
export function buildPrdAlNour5SubscriberFixture(): PrdAlNour5Fixture {
  const operatorId = makeUuid("80000001", 1);
  const collectorAId = makeUuid("80000001", 2);
  const readerId = makeUuid("80000001", 3);
  const s2UserId = makeUuid("80000001", 4);

  const routeA = makeUuid("81000001", 1);
  const buildingAlNour = makeUuid("82000001", 1);
  const tariff5AId = makeUuid("83000001", 1);
  const tariff10AId = makeUuid("83000001", 2);

  const s1SubrId = makeUuid("84000001", 1);
  const s2SubrId = makeUuid("84000001", 2);
  const s3SubrId = makeUuid("84000001", 3);
  const s4SubrId = makeUuid("84000001", 4);
  const s5SubrId = makeUuid("84000001", 5);

  const s1SubId = makeUuid("85000001", 1);
  const s2SubId = makeUuid("85000001", 2);
  const s3SubId = makeUuid("85000001", 3);
  const s4SubId = makeUuid("85000001", 4);
  const s5SubId = makeUuid("85000001", 5);

  const s1Expected = computeExpectedBillAmounts("1200.000", "1350.000", "0.4500", "10.00");
  const s2Expected = computeExpectedBillAmounts("2000.000", "2080.000", "0.4500", "10.00");
  const s3Expected = computeExpectedBillAmounts("500.000", "700.000", "0.4500", "10.00");
  const s4Expected = computeExpectedBillAmounts("3100.000", "3160.000", "0.4500", "10.00");
  const s5Expected = computeExpectedBillAmounts("900.000", "950.000", "0.4500", "10.00");

  const totalBilled = addCentsStrings([
    s1Expected.totalAmount,
    s2Expected.totalAmount,
    s3Expected.totalAmount,
    s4Expected.totalAmount,
    s5Expected.totalAmount,
  ]);
  const totalCollected = addCentsStrings(["77.50", "20.00", "50.00"]);
  const totalOutstanding = addCentsStrings(["0.00", "26.00", "50.00", "37.00", "32.50"]);

  return {
    dataset: {
      billingMonth: CYCLE_BILLING_MONTH_STR,
      users: [
        { id: operatorId, fullName: "PRD Al-Nour Operator", role: UserRole.OPERATOR, isActive: true, subscriberIsActive: null },
        { id: collectorAId, fullName: "PRD Collector Route A", role: UserRole.PAYMENT_COLLECTOR, isActive: true, subscriberIsActive: null },
        { id: readerId, fullName: "PRD Reader Route A", role: UserRole.METER_READER, isActive: true, subscriberIsActive: null },
        { id: s2UserId, fullName: "PRD Subscriber S2", role: UserRole.SUBSCRIBER, isActive: true, subscriberIsActive: true },
      ],
      routes: [{ id: routeA, name: "Route A", isActive: true }],
      buildings: [{ id: buildingAlNour, name: "Al-Nour", routeId: routeA }],
      assignments: [
        { userId: collectorAId, routeId: routeA, isActive: true },
        { userId: readerId, routeId: routeA, isActive: true },
      ],
      subscribers: [
        { id: s1SubrId, fullName: "Subscriber S1", address: "Al-Nour Apt 1", routeId: routeA, buildingId: buildingAlNour, userId: null },
        { id: s2SubrId, fullName: "Subscriber S2", address: "Al-Nour Apt 2", routeId: routeA, buildingId: buildingAlNour, userId: s2UserId },
        { id: s3SubrId, fullName: "Subscriber S3", address: "Al-Nour Apt 3", routeId: routeA, buildingId: buildingAlNour, userId: null },
        { id: s4SubrId, fullName: "Subscriber S4", address: "Al-Nour Apt 4", routeId: routeA, buildingId: buildingAlNour, userId: null },
        { id: s5SubrId, fullName: "Subscriber S5", address: "Al-Nour Apt 5", routeId: routeA, buildingId: buildingAlNour, userId: null },
      ],
      subscriptions: [
        { id: s1SubId, subscriberId: s1SubrId, amperage: new Prisma.Decimal("10.00"), startDate: SERVICE_DEFAULT_START, endDate: null, status: SubscriptionStatus.ACTIVE },
        { id: s2SubId, subscriberId: s2SubrId, amperage: new Prisma.Decimal("5.00"), startDate: SERVICE_DEFAULT_START, endDate: null, status: SubscriptionStatus.ACTIVE },
        { id: s3SubId, subscriberId: s3SubrId, amperage: new Prisma.Decimal("10.00"), startDate: SERVICE_DEFAULT_START, endDate: null, status: SubscriptionStatus.ACTIVE },
        { id: s4SubId, subscriberId: s4SubrId, amperage: new Prisma.Decimal("5.00"), startDate: SERVICE_DEFAULT_START, endDate: null, status: SubscriptionStatus.ACTIVE },
        { id: s5SubId, subscriberId: s5SubrId, amperage: new Prisma.Decimal("5.00"), startDate: SERVICE_DEFAULT_START, endDate: null, status: SubscriptionStatus.ACTIVE },
      ],
      tariffs: [
        { id: tariff5AId, name: "Nov 2026 5A", billingMonth: CYCLE_BILLING_MONTH_DATE, amperage: new Prisma.Decimal("5.00"), ratePerKwh: new Prisma.Decimal("0.4500"), fixedFee: new Prisma.Decimal("10.00"), currency: "USD", isActive: true },
        { id: tariff10AId, name: "Nov 2026 10A", billingMonth: CYCLE_BILLING_MONTH_DATE, amperage: new Prisma.Decimal("10.00"), ratePerKwh: new Prisma.Decimal("0.4500"), fixedFee: new Prisma.Decimal("10.00"), currency: "USD", isActive: true },
      ],
      meterReadings: [
        {
          id: makeUuid("86000001", 1),
          subscriptionId: s1SubId,
          billingMonth: CYCLE_BILLING_MONTH_DATE,
          previousReadingValue: new Prisma.Decimal("1200.000"),
          submittedValue: new Prisma.Decimal("1350.000"),
          approvedValue: null,
          consumptionKwh: new Prisma.Decimal("150.000"),
          status: ReadingStatus.ACCEPTED,
        },
        {
          id: makeUuid("86000001", 2),
          subscriptionId: s2SubId,
          billingMonth: CYCLE_BILLING_MONTH_DATE,
          previousReadingValue: new Prisma.Decimal("2000.000"),
          submittedValue: new Prisma.Decimal("2080.000"),
          approvedValue: null,
          consumptionKwh: new Prisma.Decimal("80.000"),
          status: ReadingStatus.ACCEPTED,
        },
        {
          id: makeUuid("86000001", 3),
          subscriptionId: s3SubId,
          billingMonth: CYCLE_BILLING_MONTH_DATE,
          previousReadingValue: new Prisma.Decimal("500.000"),
          submittedValue: new Prisma.Decimal("700.000"),
          approvedValue: null,
          consumptionKwh: new Prisma.Decimal("200.000"),
          status: ReadingStatus.ACCEPTED,
        },
        {
          id: makeUuid("86000001", 4),
          subscriptionId: s4SubId,
          billingMonth: CYCLE_BILLING_MONTH_DATE,
          previousReadingValue: new Prisma.Decimal("3100.000"),
          submittedValue: new Prisma.Decimal("3160.000"),
          approvedValue: null,
          consumptionKwh: new Prisma.Decimal("60.000"),
          status: ReadingStatus.ACCEPTED,
        },
        {
          id: makeUuid("86000001", 5),
          subscriptionId: s5SubId,
          billingMonth: CYCLE_BILLING_MONTH_DATE,
          previousReadingValue: new Prisma.Decimal("900.000"),
          submittedValue: new Prisma.Decimal("850.000"),
          approvedValue: null,
          consumptionKwh: null,
          status: ReadingStatus.FLAGGED,
        },
      ],
    },
    actors: {
      operator: { id: operatorId, role: "OPERATOR", fullName: "PRD Al-Nour Operator" },
      collectorA: { id: collectorAId, role: "PAYMENT_COLLECTOR", fullName: "PRD Collector Route A" },
      reader: { id: readerId, role: "METER_READER", fullName: "PRD Reader Route A" },
      subscriberS2: { id: s2UserId, role: "SUBSCRIBER", fullName: "PRD Subscriber S2" },
    },
    ids: {
      routeA,
      s1SubscriptionId: s1SubId,
      s2SubscriptionId: s2SubId,
      s3SubscriptionId: s3SubId,
      s4SubscriptionId: s4SubId,
      s5SubscriptionId: s5SubId,
    },
    expected: {
      s1Total: s1Expected.totalAmount, // 77.50
      s2Total: s2Expected.totalAmount, // 46.00
      s3Total: s3Expected.totalAmount, // 100.00
      s4Total: s4Expected.totalAmount, // 37.00
      s5Total: s5Expected.totalAmount, // 32.50
      totalBilled, // 293.00
      totalCollected, // 147.50
      totalOutstanding, // 145.50
    },
  };
}

export interface StoreHooks {
  onBeforeBillCreate?: (callIndex: number) => void;
  onBeforeAuditCreate?: (callIndex: number, action: string) => void;
  onUpdateBillStatus?: () => void;
  onCreatePaymentAuditLog?: () => void;
  yieldInsideLock?: () => Promise<void>;
}

interface BillWhereInputLike {
  AND?: BillWhereInputLike[];
  id?: string;
  billingMonth?: Date;
  status?: BillStatus;
  subscriptionId?: string;
  subscription?: {
    subscriber?: {
      userId?: string;
      routeId?: string | { in: string[] };
    };
  };
}

export interface BillingCycleTestStore {
  users: Map<string, StoredUser>;
  routes: Map<string, StoredRoute>;
  buildings: Map<string, StoredBuilding>;
  assignments: StoredRouteAssignment[];
  subscribers: Map<string, StoredSubscriber>;
  subscriptions: Map<string, StoredSubscription>;
  tariffs: StoredTariff[];
  meterReadings: StoredMeterReading[];
  bills: StoredBill[];
  payments: StoredPayment[];
  auditLogs: StoredAuditLog[];
  prismaClient: {
    meterReading: {
      findMany: (args: { where: { billingMonth: Date } }) => Promise<Array<{ id: string; subscriptionId: string }>>;
      findUnique: (args: { where: { id: string } }) => Promise<(StoredMeterReading & { subscription: StoredSubscription }) | null>;
    };
    subscription: {
      findMany: (args: {
        where: {
          status: { in: SubscriptionStatus[] };
          startDate: { lte: Date };
          OR: Array<{ endDate: null } | { endDate: { gte: Date } }>;
        };
      }) => Promise<Array<{ id: string }>>;
    };
    bill: {
      findFirst: (args: { where: { subscriptionId: string; billingMonth: Date } }) => Promise<{ id: string } | null>;
      findMany: (args: { where: BillWhereInputLike }) => Promise<unknown[]>;
      create: (args: { data: Omit<StoredBill, "id" | "generatedAt"> }) => Promise<StoredBill>;
    };
    tariff: {
      findFirst: (args: {
        where: { billingMonth: Date; amperage: Prisma.Decimal; isActive: boolean };
      }) => Promise<StoredTariff | null>;
    };
    auditLog: {
      create: (args: { data: StoredAuditLog }) => Promise<StoredAuditLog>;
    };
    userRouteAssignment: {
      findMany: (args: {
        where: { userId: string; isActive?: boolean; route?: { isActive: boolean } };
      }) => Promise<Array<{ routeId: string }>>;
    };
    $transaction: <T>(work: (tx: BillingCycleTestStore["prismaClient"]) => Promise<T>, _options?: unknown) => Promise<T>;
  };
  paymentRepository: PaymentRepository;
}

function matchesBillWhere(
  store: BillingCycleTestStore,
  bill: StoredBill,
  where: BillWhereInputLike,
): boolean {
  if (where.AND) {
    return where.AND.every((sub) => matchesBillWhere(store, bill, sub));
  }
  if (where.id !== undefined && bill.id !== where.id) {
    return false;
  }
  if (where.billingMonth !== undefined && bill.billingMonth.getTime() !== where.billingMonth.getTime()) {
    return false;
  }
  if (where.status !== undefined && bill.status !== where.status) {
    return false;
  }
  if (where.subscriptionId !== undefined && bill.subscriptionId !== where.subscriptionId) {
    return false;
  }
  if (where.subscription?.subscriber) {
    const sub = store.subscriptions.get(bill.subscriptionId);
    const subscriber = sub ? store.subscribers.get(sub.subscriberId) : undefined;
    if (!subscriber) {
      return false;
    }
    const sWhere = where.subscription.subscriber;
    if (sWhere.userId !== undefined && subscriber.userId !== sWhere.userId) {
      return false;
    }
    if (sWhere.routeId !== undefined) {
      if (typeof sWhere.routeId === "string") {
        if (subscriber.routeId !== sWhere.routeId) {
          return false;
        }
      } else if (!sWhere.routeId.in.includes(subscriber.routeId)) {
        return false;
      }
    }
  }
  return true;
}

export function createBillingCycleTestStore(
  dataset: BillingCycleDataset,
  hooks: StoreHooks = {},
): BillingCycleTestStore {
  let billSeq = 1;
  let paymentSeq = 1;
  let billCreateCalls = 0;
  let auditCreateCalls = 0;
  const billLocks = new Map<string, Promise<void>>();

  const store: BillingCycleTestStore = {
    users: new Map(dataset.users.map((u) => [u.id, { ...u }])),
    routes: new Map(dataset.routes.map((r) => [r.id, { ...r }])),
    buildings: new Map(dataset.buildings.map((b) => [b.id, { ...b }])),
    assignments: dataset.assignments.map((a) => ({ ...a })),
    subscribers: new Map(dataset.subscribers.map((s) => [s.id, { ...s }])),
    subscriptions: new Map(
      dataset.subscriptions.map((s) => [
        s.id,
        { ...s, amperage: new Prisma.Decimal(s.amperage) },
      ]),
    ),
    tariffs: dataset.tariffs.map((t) => ({
      ...t,
      amperage: t.amperage ? new Prisma.Decimal(t.amperage) : null,
      ratePerKwh: new Prisma.Decimal(t.ratePerKwh),
      fixedFee: new Prisma.Decimal(t.fixedFee),
    })),
    meterReadings: dataset.meterReadings.map((m) => ({ ...m })),
    bills: [],
    payments: [],
    auditLogs: [],
    prismaClient: null as unknown as BillingCycleTestStore["prismaClient"],
    paymentRepository: null as unknown as PaymentRepository,
  };

  function takeSnapshot() {
    return {
      bills: store.bills.map((b) => ({ ...b })),
      payments: store.payments.map((p) => ({ ...p })),
      auditLogs: store.auditLogs.map((l) => ({ ...l })),
      billSeq,
      paymentSeq,
    };
  }

  function restoreSnapshot(snap: ReturnType<typeof takeSnapshot>) {
    store.bills.splice(0, store.bills.length, ...snap.bills);
    store.payments.splice(0, store.payments.length, ...snap.payments);
    store.auditLogs.splice(0, store.auditLogs.length, ...snap.auditLogs);
    billSeq = snap.billSeq;
    paymentSeq = snap.paymentSeq;
  }

  async function acquireBillLock(billId: string): Promise<() => void> {
    const previous = billLocks.get(billId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    const tail = previous.then(() => current);
    billLocks.set(billId, tail);
    await previous;
    return () => {
      release();
      if (billLocks.get(billId) === tail) {
        billLocks.delete(billId);
      }
    };
  }

  function findBillById(billId: string): StoredBill | undefined {
    return store.bills.find((b) => b.id === billId);
  }

  function toBillForPayment(bill: StoredBill): BillForPayment {
    const sub = store.subscriptions.get(bill.subscriptionId)!;
    const subscriber = store.subscribers.get(sub.subscriberId)!;
    const route = store.routes.get(subscriber.routeId)!;
    return {
      id: bill.id,
      billingMonth: bill.billingMonth,
      totalAmount: bill.totalAmount,
      currency: bill.currency,
      status: bill.status,
      subscription: {
        id: sub.id,
        subscriber: {
          id: subscriber.id,
          routeId: subscriber.routeId,
          userId: subscriber.userId,
          route: { id: route.id, isActive: route.isActive },
        },
      },
    };
  }

  function toPaymentWithContext(payment: StoredPayment): PaymentWithContext {
    const bill = findBillById(payment.billId);
    if (!bill) {
      throw new Error(`Missing bill ${payment.billId} in billing cycle store`);
    }
    const sub = store.subscriptions.get(bill.subscriptionId)!;
    const subscriber = store.subscribers.get(sub.subscriberId)!;
    const building = store.buildings.get(subscriber.buildingId)!;
    const route = store.routes.get(subscriber.routeId)!;
    const recordedBy = store.users.get(payment.recordedByUserId)!;

    return {
      ...payment,
      recordedBy: { id: recordedBy.id, fullName: recordedBy.fullName },
      bill: {
        id: bill.id,
        billingMonth: bill.billingMonth,
        totalAmount: bill.totalAmount,
        currency: bill.currency,
        status: bill.status,
        amperageSnapshot: bill.amperageSnapshot,
        previousReadingSnapshot: bill.previousReadingSnapshot,
        currentReadingSnapshot: bill.currentReadingSnapshot,
        consumptionKwh: bill.consumptionKwh,
        ratePerKwh: bill.ratePerKwh,
        energyCharge: bill.energyCharge,
        fixedFee: bill.fixedFee,
        subscription: {
          id: sub.id,
          amperage: sub.amperage,
          status: sub.status,
          subscriber: {
            id: subscriber.id,
            fullName: subscriber.fullName,
            address: subscriber.address,
            routeId: subscriber.routeId,
            userId: subscriber.userId,
            building: { id: building.id, name: building.name },
            route: { id: route.id, name: route.name },
          },
        },
      },
    };
  }

  const prismaClient: BillingCycleTestStore["prismaClient"] = {
    meterReading: {
      async findMany({ where }) {
        return store.meterReadings
          .filter((r) => r.billingMonth.getTime() === where.billingMonth.getTime())
          .map((r) => ({ id: r.id, subscriptionId: r.subscriptionId }));
      },
      async findUnique({ where }) {
        const reading = store.meterReadings.find((r) => r.id === where.id);
        if (!reading) return null;
        const subscription = store.subscriptions.get(reading.subscriptionId);
        if (!subscription) return null;
        return { ...reading, subscription: { ...subscription } };
      },
    },
    subscription: {
      async findMany({ where }) {
        const lteMs = where.startDate.lte.getTime();
        const gteCond = where.OR.find((c): c is { endDate: { gte: Date } } => "endDate" in c && c.endDate !== null);
        const gteMs = gteCond ? gteCond.endDate.gte.getTime() : 0;

        return Array.from(store.subscriptions.values())
          .filter((sub) => {
            if (!where.status.in.includes(sub.status)) return false;
            if (sub.startDate.getTime() > lteMs) return false;
            if (sub.endDate !== null && sub.endDate.getTime() < gteMs) return false;
            return true;
          })
          .map((sub) => ({ id: sub.id }));
      },
    },
    bill: {
      async findFirst({ where }) {
        const found = store.bills.find(
          (b) =>
            b.subscriptionId === where.subscriptionId &&
            b.billingMonth.getTime() === where.billingMonth.getTime(),
        );
        return found ? { id: found.id } : null;
      },
      async findMany({ where }) {
        return store.bills
          .filter((bill) => matchesBillWhere(store, bill, where))
          .sort((a, b) => {
            const monthDiff = b.billingMonth.getTime() - a.billingMonth.getTime();
            if (monthDiff !== 0) return monthDiff;
            return b.generatedAt.getTime() - a.generatedAt.getTime();
          })
          .map((bill) => {
            const sub = store.subscriptions.get(bill.subscriptionId)!;
            const subscriber = store.subscribers.get(sub.subscriberId)!;
            const route = store.routes.get(subscriber.routeId)!;
            return {
              ...bill,
              subscription: {
                id: sub.id,
                subscriber: {
                  id: subscriber.id,
                  fullName: subscriber.fullName,
                  address: subscriber.address,
                  route: { id: route.id, name: route.name },
                },
              },
              payments: store.payments
                .filter((p) => p.billId === bill.id)
                .map((p) => ({ amount: p.amount })),
            };
          });
      },
      async create({ data }) {
        billCreateCalls++;
        hooks.onBeforeBillCreate?.(billCreateCalls);

        if (
          store.bills.some(
            (b) =>
              b.subscriptionId === data.subscriptionId &&
              b.billingMonth.getTime() === data.billingMonth.getTime(),
          )
        ) {
          throw Object.assign(new Error("Unique constraint failed on (subscriptionId, billingMonth)"), {
            code: "P2002",
          });
        }
        if (store.bills.some((b) => b.meterReadingId === data.meterReadingId)) {
          throw Object.assign(new Error("Unique constraint failed on meterReadingId"), {
            code: "P2002",
          });
        }

        const seq = billSeq++;
        const created: StoredBill = {
          ...data,
          id: makeUuid("50000001", seq),
          generatedAt: new Date(Date.UTC(2026, 11, 1, 12, 0, Math.floor(seq / 60), seq % 60)),
        };
        store.bills.push(created);
        return created;
      },
    },
    tariff: {
      async findFirst({ where }) {
        return (
          store.tariffs.find(
            (t) =>
              t.isActive === where.isActive &&
              t.billingMonth.getTime() === where.billingMonth.getTime() &&
              t.amperage !== null &&
              t.amperage.equals(where.amperage),
          ) ?? null
        );
      },
    },
    auditLog: {
      async create({ data }) {
        auditCreateCalls++;
        hooks.onBeforeAuditCreate?.(auditCreateCalls, data.action);
        const log = { ...data };
        store.auditLogs.push(log);
        return log;
      },
    },
    userRouteAssignment: {
      async findMany({ where }) {
        return store.assignments
          .filter((a) => {
            if (a.userId !== where.userId) return false;
            if (where.isActive !== undefined && a.isActive !== where.isActive) return false;
            if (where.route?.isActive !== undefined) {
              const route = store.routes.get(a.routeId);
              if (!route || route.isActive !== where.route.isActive) return false;
            }
            return true;
          })
          .map((a) => ({ routeId: a.routeId }));
      },
    },
    async $transaction(work) {
      const snap = takeSnapshot();
      try {
        return await work(prismaClient);
      } catch (error) {
        restoreSnapshot(snap);
        throw error;
      }
    },
  };

  const paymentRepository: PaymentRepository = {
    async findActiveActor(userId): Promise<ActiveActorRecord | null> {
      const u = store.users.get(userId);
      if (!u) return null;
      return {
        id: u.id,
        role: u.role,
        isActive: u.isActive,
        subscriberIsActive: u.subscriberIsActive,
      };
    },
    async withBillLock(billId, work) {
      const release = await acquireBillLock(billId);
      const snap = takeSnapshot();
      try {
        if (!findBillById(billId)) {
          throw new PaymentNotFoundError("Bill not found.");
        }
        return await work(paymentRepository);
      } catch (error) {
        restoreSnapshot(snap);
        throw error;
      } finally {
        release();
      }
    },
    async findBillForPayment(billId) {
      if (hooks.yieldInsideLock) {
        await hooks.yieldInsideLock();
      }
      const bill = findBillById(billId);
      return bill ? toBillForPayment(bill) : null;
    },
    async findBillRouteId(billId) {
      const bill = findBillById(billId);
      if (!bill) return null;
      const sub = store.subscriptions.get(bill.subscriptionId);
      return sub ? store.subscribers.get(sub.subscriberId)?.routeId ?? null : null;
    },
    async findSubscriberRouteId(subscriberId) {
      return store.subscribers.get(subscriberId)?.routeId ?? null;
    },
    async findActiveAssignedRouteIds(userId) {
      return store.assignments
        .filter((a) => a.userId === userId && a.isActive && store.routes.get(a.routeId)?.isActive === true)
        .map((a) => a.routeId);
    },
    async sumPaymentsForBill(billId) {
      return store.payments
        .filter((p) => p.billId === billId)
        .reduce((acc, p) => acc.plus(p.amount), new Prisma.Decimal(0));
    },
    async findPaymentByIdempotencyKey(idempotencyKey) {
      const found = store.payments.find((p) => p.idempotencyKey === idempotencyKey);
      return found ? toPaymentWithContext(found) : null;
    },
    async createPayment(data: CreatePaymentRecordInput) {
      if (store.payments.some((p) => p.receiptNumber === data.receiptNumber)) {
        throw Object.assign(new Error("Unique constraint failed on receiptNumber"), { code: "P2002" });
      }
      if (store.payments.some((p) => p.idempotencyKey === data.idempotencyKey)) {
        throw Object.assign(new Error("Unique constraint failed on idempotencyKey"), { code: "P2002" });
      }
      const record: StoredPayment = {
        id: makeUuid("70000001", paymentSeq++),
        billId: data.billId,
        amount: data.amount,
        currency: data.currency,
        paymentDate: data.paymentDate,
        receiptNumber: data.receiptNumber,
        idempotencyKey: data.idempotencyKey,
        recordedByUserId: data.recordedByUserId,
        notes: data.notes,
        createdAt: data.paymentDate,
      };
      store.payments.push(record);
      return toPaymentWithContext(record);
    },
    async updateBillStatus(billId, expectedStatus, nextStatus) {
      hooks.onUpdateBillStatus?.();
      const idx = store.bills.findIndex((b) => b.id === billId && b.status === expectedStatus);
      if (idx === -1) return 0;
      store.bills[idx] = { ...store.bills[idx], status: nextStatus };
      return 1;
    },
    async createAuditLog(data: PaymentAuditInput) {
      hooks.onCreatePaymentAuditLog?.();
      store.auditLogs.push(data);
    },
    async findPayments(criteria: PaymentListCriteria) {
      return store.payments
        .filter((payment) => {
          const bill = findBillById(payment.billId);
          if (!bill) return false;
          const sub = store.subscriptions.get(bill.subscriptionId);
          const subscriber = sub ? store.subscribers.get(sub.subscriberId) : undefined;
          if (!subscriber) return false;

          if (criteria.billId !== undefined && payment.billId !== criteria.billId) return false;
          if (criteria.subscriberId !== undefined && subscriber.id !== criteria.subscriberId) return false;
          if (criteria.billingMonth !== undefined && bill.billingMonth.getTime() !== criteria.billingMonth.getTime()) return false;
          if (criteria.routeIds !== undefined && !criteria.routeIds.includes(subscriber.routeId)) return false;
          if (criteria.ownerUserId !== undefined && subscriber.userId !== criteria.ownerUserId) return false;
          return true;
        })
        .map((payment) => toPaymentWithContext(payment))
        .sort((a, b) => b.paymentDate.getTime() - a.paymentDate.getTime());
    },
    async findPaymentById(id) {
      const found = store.payments.find((p) => p.id === id);
      return found ? toPaymentWithContext(found) : null;
    },
  };

  store.prismaClient = prismaClient;
  store.paymentRepository = paymentRepository;
  return store;
}
