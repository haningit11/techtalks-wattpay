// tests/authorization.test.ts
// Checks the permission rules (TDD 6.2) and the guards (TDD 5.3).

import { beforeEach, describe, it, expect, vi } from "vitest";
import { can, getScope, PERMISSIONS, ROLES, HOME_PAGE } from "../src/server/auth/permissions";
import {
  AuthError,
  requireUser,
  requireRole,
  requireRecordAccess,
  type SessionUser,
} from "../src/server/auth/guards";

const { db, authMock } = vi.hoisted(() => ({
  db: {
    user: { findUnique: vi.fn() },
    userRouteAssignment: { findMany: vi.fn() },
    bill: { findMany: vi.fn() },
    payment: { groupBy: vi.fn() },
    meterReading: { findMany: vi.fn(), count: vi.fn() },
    subscription: { findMany: vi.fn() },
  },
  authMock: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/auth", () => ({ auth: authMock }));

import { Prisma } from "@/generated/prisma/client";
import { POST as generateBills } from "@/app/api/bills/route";
import { getBill, listBills } from "@/server/services/billing.service";
import { getDashboard } from "@/server/services/dashboard.service";
import { getPaymentById, listPayments, recordPayment, type PaymentRepository, type PaymentWithContext } from "@/server/services/payment.service";
import type { Role } from "@/server/auth/permissions";

describe("Permission matrix (TDD 6.2)", () => {
  // --- Things that MUST be allowed ---
  it("Operator can generate bills and manage tariffs", () => {
    expect(can("OPERATOR", "bills:generate")).toBe(true);
    expect(can("OPERATOR", "tariffs:manage")).toBe(true);
  });

  it("Meter reader can submit readings, only on assigned routes", () => {
    expect(getScope("METER_READER", "readings:submit")).toBe("ASSIGNED_ROUTES");
  });

  it("Payment collector can record payments, only on assigned routes", () => {
    expect(getScope("PAYMENT_COLLECTOR", "payments:record")).toBe("ASSIGNED_ROUTES");
  });

  it("Subscriber can view only their OWN bills and payments", () => {
    expect(getScope("SUBSCRIBER", "bills:view")).toBe("OWN");
    expect(getScope("SUBSCRIBER", "payments:view")).toBe("OWN");
  });

  // --- Things that MUST be denied (T-13 rules) ---
  it("Collector cannot generate bills or edit readings", () => {
    expect(can("PAYMENT_COLLECTOR", "bills:generate")).toBe(false);
    expect(can("PAYMENT_COLLECTOR", "readings:submit")).toBe(false);
    expect(can("PAYMENT_COLLECTOR", "readings:review")).toBe(false);
  });

  it("Meter reader cannot record payments, manage tariffs or generate bills", () => {
    expect(can("METER_READER", "payments:record")).toBe(false);
    expect(can("METER_READER", "tariffs:manage")).toBe(false);
    expect(can("METER_READER", "bills:generate")).toBe(false);
  });

  it("Subscriber cannot open the dashboard or change anything", () => {
    const writeActions = [
      "users:manage", "setup:manage", "routes:assignStaff", "readings:submit",
      "readings:review", "tariffs:manage", "bills:generate", "payments:record",
    ] as const;
    expect(can("SUBSCRIBER", "dashboard:view")).toBe(false);
    for (const action of writeActions) {
      expect(can("SUBSCRIBER", action)).toBe(false);
    }
  });

  it("Operator cannot submit readings or record payments (staff do that)", () => {
    expect(can("OPERATOR", "readings:submit")).toBe(false);
    expect(can("OPERATOR", "payments:record")).toBe(false);
  });

  it("Nobody can edit or delete a recorded payment", () => {
    const actions = Object.keys(PERMISSIONS);
    expect(actions).not.toContain("payments:edit");
    expect(actions).not.toContain("payments:delete");
  });

  // --- Login redirect ---
  it("Every role has a home page to go to after login", () => {
    for (const role of ROLES) {
      expect(HOME_PAGE[role]).toMatch(/^\//);
    }
  });
});

// ---------------------------------------------------------------------------
// Guards (TDD 5.3) — fake users only, no database needed yet
// ---------------------------------------------------------------------------

const operator: SessionUser = { id: "u-operator", role: "OPERATOR", fullName: "Test Operator" };
const reader: SessionUser = { id: "u-reader", role: "METER_READER", fullName: "Test Reader" };
const collector: SessionUser = { id: "u-collector", role: "PAYMENT_COLLECTOR", fullName: "Test Collector" };
const s2: SessionUser = { id: "u-s2", role: "SUBSCRIBER", fullName: "Subscriber S2" };

// Records belonging to two subscribers on two different routes
const s2Record = { routeId: "route-A", ownerUserId: "u-s2" };
const s3Record = { routeId: "route-B", ownerUserId: "u-s3" };

// Helper: runs a guard and returns the error code it threw, or null if it allowed the action
function refusal(guard: () => unknown): string | null {
  try {
    guard();
    return null;
  } catch (error) {
    return error instanceof AuthError ? error.code : "UNEXPECTED_ERROR";
  }
}

describe("Guards (TDD 5.3)", () => {
  it("T-11: no session is refused with UNAUTHENTICATED (401)", () => {
    expect(refusal(() => requireUser(null))).toBe("UNAUTHENTICATED");
    expect(refusal(() => requireRole(undefined, "bills:view"))).toBe("UNAUTHENTICATED");
    expect(new AuthError("UNAUTHENTICATED").status).toBe(401);
  });

  it("T-13: wrong role is refused with FORBIDDEN (403)", () => {
    expect(refusal(() => requireRole(collector, "bills:generate"))).toBe("FORBIDDEN");
    expect(refusal(() => requireRole(reader, "payments:record"))).toBe("FORBIDDEN");
    expect(refusal(() => requireRole(s2, "dashboard:view"))).toBe("FORBIDDEN");
    expect(new AuthError("FORBIDDEN").status).toBe(403);
  });

  it("Allowed role gets its scope back", () => {
    expect(requireRole(operator, "bills:generate")).toBe("ALL");
    expect(requireRole(reader, "readings:submit")).toBe("ASSIGNED_ROUTES");
    expect(requireRole(s2, "bills:view")).toBe("OWN");
  });

  it("T-14: reader assigned only to Route A cannot submit for Route B", () => {
    const scope = requireRole(reader, "readings:submit");
    expect(refusal(() => requireRecordAccess(scope, reader, s3Record, ["route-A"]))).toBe("FORBIDDEN");
    expect(refusal(() => requireRecordAccess(scope, reader, s2Record, ["route-A"]))).toBeNull();
  });

  it("T-15: subscriber S2 cannot see S3's bill, and gets NOT_FOUND (404)", () => {
    const scope = requireRole(s2, "bills:view");
    expect(refusal(() => requireRecordAccess(scope, s2, s3Record))).toBe("NOT_FOUND");
    expect(refusal(() => requireRecordAccess(scope, s2, s2Record))).toBeNull();
    expect(new AuthError("NOT_FOUND").status).toBe(404);
  });

  it("Operator can access any subscriber's records", () => {
    const scope = requireRole(operator, "bills:view");
    expect(refusal(() => requireRecordAccess(scope, operator, s3Record))).toBeNull();
  });
});

// Independent route and ownership fixtures; no seed or cross-test data is used.
const ids = {
  operator: "11111111-1111-4111-8111-111111111111",
  reader: "22222222-2222-4222-8222-222222222222",
  collector: "33333333-3333-4333-8333-333333333333",
  subscriber: "44444444-4444-4444-8444-444444444444",
  otherSubscriber: "55555555-5555-4555-8555-555555555555",
  routeA: "66666666-6666-4666-8666-666666666666",
  routeB: "77777777-7777-4777-8777-777777777777",
  billA: "88888888-8888-4888-8888-888888888888",
  billB: "99999999-9999-4999-8999-999999999999",
  paymentA: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  paymentB: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
};

const actors: Record<Role, SessionUser> = {
  OPERATOR: { id: ids.operator, role: "OPERATOR", fullName: "Operator" },
  METER_READER: { id: ids.reader, role: "METER_READER", fullName: "Reader" },
  PAYMENT_COLLECTOR: { id: ids.collector, role: "PAYMENT_COLLECTOR", fullName: "Collector" },
  SUBSCRIBER: { id: ids.subscriber, role: "SUBSCRIBER", fullName: "Subscriber" },
};

const records = [
  { billId: ids.billA, paymentId: ids.paymentA, routeId: ids.routeA, ownerId: ids.subscriber },
  { billId: ids.billB, paymentId: ids.paymentB, routeId: ids.routeB, ownerId: ids.otherSubscriber },
];

function billFixture(record: typeof records[number]) {
  const decimal = (value: string) => new Prisma.Decimal(value);
  return {
    id: record.billId, billingMonth: new Date("2026-01-01T00:00:00Z"), status: "UNPAID", currency: "USD",
    totalAmount: decimal("55"), amperageSnapshot: decimal("5"), previousReadingSnapshot: decimal("0"),
    currentReadingSnapshot: decimal("100"), consumptionKwh: decimal("100"), ratePerKwh: decimal("0.45"),
    energyCharge: decimal("45"), fixedFee: decimal("10"), payments: [],
    subscription: { subscriber: { id: record.ownerId, fullName: "Fixture subscriber", address: "Fixture address", route: { id: record.routeId, name: "Fixture route" } } },
  };
}

type BillWhere = { AND: [{ subscription?: { subscriber: { routeId?: { in: string[] }; userId?: string } } }, { id?: string; subscription?: { subscriber: { routeId: string } } }] };

function makePaymentRepository(): PaymentRepository {
  const fixturePayments = records.map((record) => ({
    id: record.paymentId, billId: record.billId,
    bill: { subscription: { subscriber: { routeId: record.routeId, userId: record.ownerId } } },
  })) as unknown as PaymentWithContext[];
  return {
    findActiveActor: vi.fn(async (id: string) => {
      const actor = Object.values(actors).find((candidate) => candidate.id === id);
      return actor ? { id, role: actor.role, isActive: true, subscriberIsActive: actor.role === "SUBSCRIBER" ? true : null } : null;
    }),
    withBillLock: vi.fn(async (_id, work) => work(repository)),
    findBillForPayment: vi.fn(async () => null),
    findBillRouteId: vi.fn(async (id) => records.find((record) => record.billId === id)?.routeId ?? null),
    findSubscriberRouteId: vi.fn(async () => null),
    findActiveAssignedRouteIds: vi.fn(async () => [ids.routeA]),
    sumPaymentsForBill: vi.fn(), findPaymentByIdempotencyKey: vi.fn(), createPayment: vi.fn(),
    updateBillStatus: vi.fn(), createAuditLog: vi.fn(),
    findPayments: vi.fn(async (criteria) => fixturePayments.filter((payment) => {
      const subscriber = payment.bill.subscription.subscriber;
      return (!criteria.routeIds || criteria.routeIds.includes(subscriber.routeId)) &&
        (!criteria.ownerUserId || subscriber.userId === criteria.ownerUserId) &&
        (!criteria.billId || payment.billId === criteria.billId);
    })),
    findPaymentById: vi.fn(async (id) => fixturePayments.find((payment) => payment.id === id) ?? null),
  };
}

let repository: PaymentRepository;

beforeEach(() => {
  vi.resetAllMocks();
  repository = makePaymentRepository();
  db.userRouteAssignment.findMany.mockResolvedValue([{ routeId: ids.routeA }]);
  db.bill.findMany.mockImplementation(async ({ where }: { where: BillWhere }) => {
    const [scope, filter] = where.AND;
    const subscriber = scope.subscription?.subscriber;
    return records.filter((record) =>
      (!subscriber?.routeId || subscriber.routeId.in.includes(record.routeId)) &&
      (!subscriber?.userId || subscriber.userId === record.ownerId) &&
      (!filter.id || filter.id === record.billId) &&
      (!filter.subscription || filter.subscription.subscriber.routeId === record.routeId)
    ).map(billFixture);
  });
  db.payment.groupBy.mockResolvedValue([]);
  db.meterReading.count.mockResolvedValue(0);
  db.meterReading.findMany.mockResolvedValue([]);
  db.subscription.findMany.mockResolvedValue([]);
});

describe("Service and route authorization boundaries", () => {
  const matrix: Array<{ role: Role; generate: boolean; bills: boolean; record: boolean; payments: boolean; dashboard: boolean }> = [
    { role: "OPERATOR", generate: true, bills: true, record: false, payments: true, dashboard: true },
    { role: "METER_READER", generate: false, bills: false, record: false, payments: false, dashboard: false },
    { role: "PAYMENT_COLLECTOR", generate: false, bills: true, record: true, payments: true, dashboard: false },
    { role: "SUBSCRIBER", generate: false, bills: true, record: false, payments: true, dashboard: false },
  ];

  it.each(matrix)("enforces the five permissions for $role", async ({ role, generate, bills, record, payments, dashboard }) => {
    const actor = actors[role];
    authMock.mockResolvedValue({ user: actor });
    db.user.findUnique.mockResolvedValue({ ...actor, isActive: true, subscriberProfile: { isActive: true } });
    const result = await generateBills(new Request("http://localhost/api/bills", { method: "POST", body: JSON.stringify({ billingMonth: "2026-01-01" }) }));
    expect(result.status).toBe(generate ? 200 : 403);
    expect(db.meterReading.findMany).toHaveBeenCalledTimes(generate ? 1 : 0);

    if (bills) expect(await listBills({}, actor)).toHaveLength(role === "OPERATOR" ? 2 : 1);
    else await expect(listBills({}, actor)).rejects.toMatchObject({ code: "NOT_FOUND" });

    const request = { billId: ids.billA, amount: "10.00", idempotencyKey: "test-authorization-key" };
    // The allowed actor reaches the bill lookup; the missing bill stops before any mutation.
    await expect(recordPayment(actor, request, { repository })).rejects.toMatchObject(record ? { name: "PaymentNotFoundError" } : { code: "FORBIDDEN" });
    expect(repository.withBillLock).toHaveBeenCalledTimes(record ? 1 : 0);
    expect(repository.createPayment).not.toHaveBeenCalled();
    if (!record) {
      expect(repository.updateBillStatus).not.toHaveBeenCalled();
      expect(repository.createAuditLog).not.toHaveBeenCalled();
    }

    if (payments) expect(await listPayments(actor, {}, { repository })).toHaveLength(role === "OPERATOR" ? 2 : 1);
    else await expect(listPayments(actor, {}, { repository })).rejects.toMatchObject({ code: "FORBIDDEN" });

    db.bill.findMany.mockResolvedValue([]);
    if (dashboard) expect((await getDashboard(actor, new Date("2026-01-01T00:00:00Z"))).billCounts.total).toBe(0);
    else await expect(getDashboard(actor, new Date("2026-01-01T00:00:00Z"))).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("restricts a collector to route A for bills and payments", async () => {
    const actor = actors.PAYMENT_COLLECTOR;
    expect((await listBills({}, actor)).map((bill) => bill.id)).toEqual([ids.billA]);
    expect(await listBills({ routeId: ids.routeB }, actor)).toEqual([]);
    expect((await getBill(ids.billA, actor)).id).toBe(ids.billA);
    await expect(getBill(ids.billB, actor)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await listPayments(actor, {}, { repository })).map((payment) => payment.id)).toEqual([ids.paymentA]);
    await expect(listPayments(actor, { routeId: ids.routeB }, { repository })).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect((await getPaymentById(actor, ids.paymentA, { repository })).id).toBe(ids.paymentA);
    await expect(getPaymentById(actor, ids.paymentB, { repository })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("forbids a route A collector from recording a payment for a route B bill", async () => {
    const paymentRepository = makePaymentRepository();
    vi.spyOn(paymentRepository, "withBillLock").mockImplementation(async (_billId, work) => work(paymentRepository));
    vi.spyOn(paymentRepository, "findBillForPayment").mockResolvedValue({
      id: ids.billB,
      billingMonth: new Date("2026-01-01T00:00:00Z"),
      totalAmount: new Prisma.Decimal("55.00"),
      currency: "USD",
      status: "UNPAID",
      subscription: {
        id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
        subscriber: {
          id: ids.otherSubscriber,
          routeId: ids.routeB,
          userId: ids.otherSubscriber,
          route: { id: ids.routeB, isActive: true },
        },
      },
    });

    await expect(recordPayment(actors.PAYMENT_COLLECTOR, {
      billId: ids.billB, amount: "10.00", idempotencyKey: "route-b-payment-key",
    }, { repository: paymentRepository })).rejects.toMatchObject({ code: "FORBIDDEN", status: 403 });

    expect(paymentRepository.findBillForPayment).toHaveBeenCalledWith(ids.billB);
    expect(paymentRepository.findActiveAssignedRouteIds).toHaveBeenCalledWith(ids.collector);
    expect(paymentRepository.createPayment).not.toHaveBeenCalled();
    expect(paymentRepository.updateBillStatus).not.toHaveBeenCalled();
    expect(paymentRepository.createAuditLog).not.toHaveBeenCalled();
  });

  it("prevents a subscriber from retrieving another subscriber's bill or payment", async () => {
    const actor = actors.SUBSCRIBER;
    expect((await getBill(ids.billA, actor)).id).toBe(ids.billA);
    await expect(getBill(ids.billB, actor)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await getPaymentById(actor, ids.paymentA, { repository })).id).toBe(ids.paymentA);
    await expect(getPaymentById(actor, ids.paymentB, { repository })).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
