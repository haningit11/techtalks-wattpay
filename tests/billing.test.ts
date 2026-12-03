import { beforeEach, describe, expect, it, vi } from "vitest";

/* ---------- Fake database and fake login ---------- */
const { prismaMock, authMock } = vi.hoisted(() => {
  const prismaMock = {
    meterReading: { findMany: vi.fn(), findUnique: vi.fn() },
    subscription: { findMany: vi.fn() },
    bill: { findMany: vi.fn(), findFirst: vi.fn(), create: vi.fn() },
    tariff: { findFirst: vi.fn() },
    user: { findUnique: vi.fn() },
    userRouteAssignment: { findMany: vi.fn() },
    auditLog: { create: vi.fn() },
    $transaction: vi.fn(),
  };
  prismaMock.$transaction.mockImplementation(
    async (fn: (tx: typeof prismaMock) => unknown) => fn(prismaMock),
  );
  return { prismaMock, authMock: vi.fn() };
});

vi.mock("@/lib/prisma", () => ({ prisma: prismaMock }));
vi.mock("@/auth", () => ({ auth: authMock }));

import { Prisma } from "@/generated/prisma/client";
import { generateBillsSchema } from "@/lib/validators/bill.schema";
import { generateMonthlyBills, listBills } from "@/server/services/billing.service";
import { GET as listBillsApi, POST as generateBillsApi } from "@/app/api/bills/route";
import { GET as getBillApi } from "@/app/api/bills/[id]/route";

/* ---------- Fake records (numbers from the PRD acceptance test) ---------- */
const D = (value: string) => new Prisma.Decimal(value);

const OPERATOR_ID = "11111111-1111-4111-8111-111111111111";
const COLLECTOR_ID = "22222222-2222-4222-8222-222222222222";
const SUBSCRIBER_USER_ID = "33333333-3333-4333-8333-333333333333";
const ROUTE_ID = "44444444-4444-4444-8444-444444444444";
const SUB_ID = "55555555-5555-4555-8555-555555555555";
const BILL_ID = "66666666-6666-4666-8666-666666666666";

const tariff = { id: "t1", ratePerKwh: D("0.4500"), fixedFee: D("10.00"), currency: "USD" };

type FakeReading = ReturnType<typeof reading>;

function reading(overrides: Record<string, unknown> = {}) {
  return {
    id: "r1",
    subscriptionId: SUB_ID,
    billingMonth: new Date("2026-11-01T00:00:00.000Z"),
    status: "ACCEPTED",
    previousReadingValue: D("2000.000"),
    submittedValue: D("2080.000"),
    approvedValue: null as Prisma.Decimal | null,
    subscription: {
      amperage: D("5.00"),
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      endDate: null as Date | null,
    },
    ...overrides,
  };
}

// The month's readings: listed first, then read again (by ID) inside each transaction
function useReadings(...list: FakeReading[]) {
  prismaMock.meterReading.findMany.mockResolvedValueOnce(
    list.map((item) => ({ id: item.id, subscriptionId: item.subscriptionId })),
  );
  prismaMock.meterReading.findUnique.mockImplementation(
    async ({ where }: { where: { id: string } }) => list.find((item) => item.id === where.id) ?? null,
  );
}

// What was saved in the first created bill
function savedBill() {
  return prismaMock.bill.create.mock.calls[0][0].data;
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.bill.findMany.mockResolvedValue([]);
  prismaMock.bill.findFirst.mockResolvedValue(null); // by default: not billed yet
  prismaMock.subscription.findMany.mockResolvedValue([]); // by default: no active subscriptions to check
  prismaMock.meterReading.findUnique.mockResolvedValue(null);
});

/* ---------- 1. Validation ---------- */
describe("Bill validation", () => {
  it("accepts a first-of-month billing month", () => {
    expect(generateBillsSchema.safeParse({ billingMonth: "2026-11-01" }).success).toBe(true);
  });

  it("rejects a date that is not the 1st of the month", () => {
    expect(generateBillsSchema.safeParse({ billingMonth: "2026-11-15" }).success).toBe(false);
  });

  it("rejects totals sent by the browser", () => {
    const result = generateBillsSchema.safeParse({ billingMonth: "2026-11-01", totalAmount: "0" });
    expect(result.success).toBe(false);
  });
});

/* ---------- 2. Generation ---------- */
describe("Bill generation", () => {
  it("bills an ACCEPTED reading correctly (PRD S2: 80 kWh → $46.00)", async () => {
    useReadings(reading());
    prismaMock.tariff.findFirst.mockResolvedValueOnce(tariff);
    prismaMock.bill.create.mockResolvedValueOnce({ id: BILL_ID });

    const summary = await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(summary.created).toEqual([{ billId: BILL_ID, subscriptionId: SUB_ID }]);
    const bill = savedBill();
    expect(bill.consumptionKwh.toFixed(3)).toBe("80.000");
    expect(bill.energyCharge.toFixed(2)).toBe("36.00");
    expect(bill.totalAmount.toFixed(2)).toBe("46.00");
    expect(bill.status).toBe("UNPAID");
    expect(bill.generatedByUserId).toBe(OPERATOR_ID);
    expect(prismaMock.auditLog.create).toHaveBeenCalled();
  });

  it("re-reads the reading inside a Serializable transaction (review point 1)", async () => {
    useReadings(reading());
    prismaMock.tariff.findFirst.mockResolvedValueOnce(tariff);
    prismaMock.bill.create.mockResolvedValueOnce({ id: BILL_ID });

    await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(prismaMock.meterReading.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "r1" } }),
    );
    expect(prismaMock.$transaction).toHaveBeenCalledWith(
      expect.any(Function),
      { isolationLevel: "Serializable" },
    );
  });

  it("uses approvedValue for a RESOLVED reading (PRD S5: 850 corrected to 950 → $32.50)", async () => {
    useReadings(
      reading({ status: "RESOLVED", previousReadingValue: D("900.000"), submittedValue: D("850.000"), approvedValue: D("950.000") }),
    );
    prismaMock.tariff.findFirst.mockResolvedValueOnce(tariff);
    prismaMock.bill.create.mockResolvedValueOnce({ id: BILL_ID });

    await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(savedBill().currentReadingSnapshot.toFixed(3)).toBe("950.000");
    expect(savedBill().totalAmount.toFixed(2)).toBe("32.50");
  });

  it("rounds the energy charge to 2 decimals (33.333 kWh × 0.45 = 14.99985 → 15.00)", async () => {
    useReadings(reading({ previousReadingValue: D("0.000"), submittedValue: D("33.333") }));
    prismaMock.tariff.findFirst.mockResolvedValueOnce(tariff);
    prismaMock.bill.create.mockResolvedValueOnce({ id: BILL_ID });

    await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(savedBill().energyCharge.toFixed(2)).toBe("15.00");
    expect(savedBill().totalAmount.toFixed(2)).toBe("25.00");
  });

  it("skips FLAGGED and BASELINE readings", async () => {
    useReadings(
      reading({ id: "ra", subscriptionId: "a", status: "FLAGGED" }),
      reading({ id: "rb", subscriptionId: "b", status: "BASELINE" }),
    );

    const summary = await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(summary.skipped).toEqual([
      { subscriptionId: "a", reason: "READING_FLAGGED" },
      { subscriptionId: "b", reason: "NOT_BILLABLE" },
    ]);
    expect(prismaMock.bill.create).not.toHaveBeenCalled();
  });

  it("reports active subscriptions with no reading as NO_READING (review point 2)", async () => {
    useReadings(reading());
    prismaMock.subscription.findMany.mockResolvedValueOnce([{ id: SUB_ID }, { id: "no-reading-sub" }]);
    prismaMock.tariff.findFirst.mockResolvedValueOnce(tariff);
    prismaMock.bill.create.mockResolvedValueOnce({ id: BILL_ID });

    const summary = await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(summary.skipped).toEqual([{ subscriptionId: "no-reading-sub", reason: "NO_READING" }]);
    expect(summary.created).toHaveLength(1);
  });

  it("only counts subscriptions that were running during the billing month", async () => {
    useReadings();

    await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(prismaMock.subscription.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          status: { in: ["ACTIVE", "ENDED"] },
          startDate: { lte: new Date("2026-11-30T00:00:00.000Z") },
          OR: [{ endDate: null }, { endDate: { gte: new Date("2026-11-01T00:00:00.000Z") } }],
        },
      }),
    );
  });

  it("does not bill a subscription whose service ended before the month", async () => {
    useReadings(
      reading({
        subscription: {
          amperage: D("5.00"),
          startDate: new Date("2026-01-01T00:00:00.000Z"),
          endDate: new Date("2026-10-31T00:00:00.000Z"),
        },
      }),
    );

    const summary = await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(summary.skipped).toEqual([{ subscriptionId: SUB_ID, reason: "OUTSIDE_SERVICE_PERIOD" }]);
    expect(prismaMock.bill.create).not.toHaveBeenCalled();
  });

  it("still bills a subscription that ended after the month (historical billing)", async () => {
    useReadings(
      reading({
        subscription: {
          amperage: D("5.00"),
          startDate: new Date("2026-01-01T00:00:00.000Z"),
          endDate: new Date("2026-12-15T00:00:00.000Z"),
        },
      }),
    );
    prismaMock.tariff.findFirst.mockResolvedValueOnce(tariff);
    prismaMock.bill.create.mockResolvedValueOnce({ id: BILL_ID });

    const summary = await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(summary.created).toEqual([{ billId: BILL_ID, subscriptionId: SUB_ID }]);
  });

  it("does not bill a reading from a different month", async () => {
    useReadings(reading({ billingMonth: new Date("2026-10-01T00:00:00.000Z") }));

    const summary = await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(summary.skipped).toEqual([{ subscriptionId: SUB_ID, reason: "WRONG_MONTH" }]);
    expect(prismaMock.bill.create).not.toHaveBeenCalled();
  });

  it("reports NO_TARIFF when no tariff matches", async () => {
    useReadings(reading());
    prismaMock.tariff.findFirst.mockResolvedValueOnce(null);

    const summary = await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(summary.skipped).toEqual([{ subscriptionId: SUB_ID, reason: "NO_TARIFF" }]);
    expect(prismaMock.bill.create).not.toHaveBeenCalled();
  });

  it("running the same month twice creates no duplicate", async () => {
    useReadings(reading());
    prismaMock.bill.findFirst.mockResolvedValueOnce({ id: BILL_ID });

    const summary = await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(summary.alreadyBilled).toEqual([{ subscriptionId: SUB_ID }]);
    expect(prismaMock.bill.create).not.toHaveBeenCalled();
  });

  it("two generations at the same moment: the database blocks the second (P2002)", async () => {
    useReadings(reading());
    prismaMock.tariff.findFirst.mockResolvedValueOnce(tariff);
    prismaMock.bill.create.mockRejectedValueOnce(Object.assign(new Error("Unique"), { code: "P2002" }));

    const summary = await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(summary.created).toEqual([]);
    expect(summary.alreadyBilled).toEqual([{ subscriptionId: SUB_ID }]);
  });

  it("data changed during generation (P2034): skipped with CONCURRENT_UPDATE, no bill", async () => {
    useReadings(reading());
    prismaMock.tariff.findFirst.mockResolvedValueOnce(tariff);
    prismaMock.bill.create.mockRejectedValueOnce(Object.assign(new Error("Conflict"), { code: "P2034" }));

    const summary = await generateMonthlyBills("2026-11-01", OPERATOR_ID);

    expect(summary.created).toEqual([]);
    expect(summary.skipped).toEqual([{ subscriptionId: SUB_ID, reason: "CONCURRENT_UPDATE" }]);
  });
});

/* ---------- 3. Who can see which bills ---------- */
describe("Bill listing scope", () => {
  it("a Collector only sees bills on their active routes", async () => {
    prismaMock.userRouteAssignment.findMany.mockResolvedValueOnce([{ routeId: ROUTE_ID }]);

    await listBills({}, { id: COLLECTOR_ID, role: "PAYMENT_COLLECTOR" });

    const where = prismaMock.bill.findMany.mock.calls[0][0].where;
    expect(where.AND[0]).toEqual({ subscription: { subscriber: { routeId: { in: [ROUTE_ID] } } } });
  });

  it("a Subscriber only sees their own bills", async () => {
    await listBills({}, { id: SUBSCRIBER_USER_ID, role: "SUBSCRIBER" });

    const where = prismaMock.bill.findMany.mock.calls[0][0].where;
    expect(where.AND[0]).toEqual({ subscription: { subscriber: { userId: SUBSCRIBER_USER_ID } } });
  });
});

/* ---------- 4. API ---------- */
describe("Bill API", () => {
  function signInAs(id: string, role: string) {
    authMock.mockResolvedValueOnce({ user: { id } });
    prismaMock.user.findUnique.mockResolvedValueOnce({ id, role, isActive: true, subscriberProfile: { isActive: true } });
  }

  const generateRequest = () =>
    new Request("http://localhost/api/bills", {
      method: "POST",
      body: JSON.stringify({ billingMonth: "2026-11-01" }),
    });

  it("returns 401 when nobody is signed in", async () => {
    authMock.mockResolvedValueOnce(null);
    expect((await generateBillsApi(generateRequest())).status).toBe(401);
  });

  it("returns 403 when a Collector tries to generate bills", async () => {
    signInAs(COLLECTOR_ID, "PAYMENT_COLLECTOR");
    expect((await generateBillsApi(generateRequest())).status).toBe(403);
    expect(prismaMock.bill.create).not.toHaveBeenCalled();
  });

  it("returns 201 when an Operator generates bills", async () => {
    signInAs(OPERATOR_ID, "OPERATOR");
    useReadings(reading());
    prismaMock.tariff.findFirst.mockResolvedValueOnce(tariff);
    prismaMock.bill.create.mockResolvedValueOnce({ id: BILL_ID });

    expect((await generateBillsApi(generateRequest())).status).toBe(201);
  });

  it("returns 400 for duplicate query parameters (review point 3)", async () => {
    signInAs(OPERATOR_ID, "OPERATOR");
    const response = await listBillsApi(new Request("http://localhost/api/bills?status=PAID&status=UNPAID"));
    expect(response.status).toBe(400);
    expect(prismaMock.bill.findMany).not.toHaveBeenCalled();
  });

  it("returns 404 when a Subscriber opens someone else's bill", async () => {
    signInAs(SUBSCRIBER_USER_ID, "SUBSCRIBER");
    const response = await getBillApi(new Request(`http://localhost/api/bills/${BILL_ID}`), {
      params: Promise.resolve({ id: BILL_ID }),
    });
    expect(response.status).toBe(404);
  });
});