import { beforeEach, describe, expect, it, vi } from "vitest";

/* ---------- Fake database and fake login ---------- */
const { prismaMock, authMock } = vi.hoisted(() => {
  const prismaMock = {
    subscriber: { findMany: vi.fn(), findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    building: { findUnique: vi.fn() },
    collectionRoute: { findUnique: vi.fn() },
    user: { findUnique: vi.fn() },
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

import { createSubscriberSchema, updateSubscriberSchema } from "@/lib/validators/subscriber.schema";
import {
  createSubscriber,
  getSubscriber,
  listSubscribers,
  updateSubscriber,
} from "@/server/services/subscriber.service";
import { POST as createSubscriberApi } from "@/app/api/subscribers/route";

/* ---------- Fake records ---------- */
const OPERATOR_ID = "11111111-1111-4111-8111-111111111111";
const READER_ID = "22222222-2222-4222-8222-222222222222";
const BUILDING_ID = "33333333-3333-4333-8333-333333333333";
const ROUTE_ID = "44444444-4444-4444-8444-444444444444";
const SUBSCRIBER_ID = "55555555-5555-4555-8555-555555555555";

const validSubscriber = {
  fullName: "Subscriber S1",
  phoneNumber: "+96170000001",
  address: "Unit 1, Building Al-Nour",
  buildingId: BUILDING_ID,
  routeId: ROUTE_ID,
};

// The building and an active route exist
function placesExist() {
  prismaMock.building.findUnique.mockResolvedValueOnce({ id: BUILDING_ID });
  prismaMock.collectionRoute.findUnique.mockResolvedValueOnce({ id: ROUTE_ID, isActive: true });
}

beforeEach(() => {
  vi.clearAllMocks();
});

/* ---------- 1. Validation ---------- */
describe("Subscriber validation", () => {
  it("accepts a valid subscriber", () => {
    expect(createSubscriberSchema.safeParse(validSubscriber).success).toBe(true);
  });

  it("rejects a missing name and an invalid building ID", () => {
    expect(createSubscriberSchema.safeParse({ ...validSubscriber, fullName: "  " }).success).toBe(false);
    expect(createSubscriberSchema.safeParse({ ...validSubscriber, buildingId: "abc" }).success).toBe(false);
  });

  it("rejects a phone number longer than 30 characters", () => {
    const result = createSubscriberSchema.safeParse({ ...validSubscriber, phoneNumber: "1".repeat(31) });
    expect(result.success).toBe(false);
  });

  it("rejects an empty update", () => {
    expect(updateSubscriberSchema.safeParse({}).success).toBe(false);
  });
});

/* ---------- 2. Service ---------- */
describe("Subscriber service", () => {
  it("creates a subscriber and writes an audit entry", async () => {
    placesExist();
    prismaMock.subscriber.create.mockResolvedValueOnce({ id: SUBSCRIBER_ID, fullName: "Subscriber S1", isActive: true });

    const subscriber = await createSubscriber(validSubscriber, OPERATOR_ID);

    expect(subscriber.id).toBe(SUBSCRIBER_ID);
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: "SUBSCRIBER_CREATED", userId: OPERATOR_ID }),
      }),
    );
  });

  it("rejects a building that does not exist", async () => {
    prismaMock.building.findUnique.mockResolvedValueOnce(null);
    await expect(createSubscriber(validSubscriber, OPERATOR_ID)).rejects.toMatchObject({ code: "INVALID" });
    expect(prismaMock.subscriber.create).not.toHaveBeenCalled();
  });

  it("rejects an inactive route", async () => {
    prismaMock.building.findUnique.mockResolvedValueOnce({ id: BUILDING_ID });
    prismaMock.collectionRoute.findUnique.mockResolvedValueOnce({ id: ROUTE_ID, isActive: false });
    await expect(createSubscriber(validSubscriber, OPERATOR_ID)).rejects.toMatchObject({ code: "INVALID" });
    expect(prismaMock.subscriber.create).not.toHaveBeenCalled();
  });

  it("returns NOT_FOUND for a subscriber that does not exist", async () => {
    prismaMock.subscriber.findUnique.mockResolvedValueOnce(null);
    await expect(getSubscriber(SUBSCRIBER_ID)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("filters the list by route", async () => {
    prismaMock.subscriber.findMany.mockResolvedValueOnce([]);
    await listSubscribers({ routeId: ROUTE_ID });
    expect(prismaMock.subscriber.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { buildingId: undefined, routeId: ROUTE_ID } }),
    );
  });

  it("deactivates a subscriber instead of deleting it", async () => {
    prismaMock.subscriber.findUnique.mockResolvedValueOnce({ id: SUBSCRIBER_ID, isActive: true });
    prismaMock.subscriber.update.mockResolvedValueOnce({ id: SUBSCRIBER_ID, isActive: false });

    const subscriber = await updateSubscriber(SUBSCRIBER_ID, { isActive: false }, OPERATOR_ID);

    expect(subscriber.isActive).toBe(false);
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: "SUBSCRIBER_DEACTIVATED" }) }),
    );
  });
});

/* ---------- 3. API authorization ---------- */
describe("Subscriber API", () => {
  const request = () =>
    new Request("http://localhost/api/subscribers", {
      method: "POST",
      body: JSON.stringify(validSubscriber),
    });

  it("returns 401 when nobody is signed in", async () => {
    authMock.mockResolvedValueOnce(null);
    const response = await createSubscriberApi(request());
    expect(response.status).toBe(401);
  });

  it("returns 403 when a Meter Reader tries to register a subscriber", async () => {
    authMock.mockResolvedValueOnce({ user: { id: READER_ID } });
    prismaMock.user.findUnique.mockResolvedValueOnce({ id: READER_ID, role: "METER_READER", isActive: true });
    const response = await createSubscriberApi(request());
    expect(response.status).toBe(403);
    expect(prismaMock.subscriber.create).not.toHaveBeenCalled();
  });

  it("returns 201 when an Operator registers a subscriber", async () => {
    authMock.mockResolvedValueOnce({ user: { id: OPERATOR_ID } });
    prismaMock.user.findUnique.mockResolvedValueOnce({ id: OPERATOR_ID, role: "OPERATOR", isActive: true });
    placesExist();
    prismaMock.subscriber.create.mockResolvedValueOnce({ id: SUBSCRIBER_ID, fullName: "Subscriber S1", isActive: true });
    const response = await createSubscriberApi(request());
    expect(response.status).toBe(201);
  });
});
it("reactivates only with valid existing places and leaves linked user untouched", async () => {
  prismaMock.subscriber.findUnique.mockResolvedValueOnce({ id: SUBSCRIBER_ID, isActive: false, buildingId: BUILDING_ID, routeId: ROUTE_ID });
  placesExist();
  prismaMock.subscriber.update.mockResolvedValueOnce({ id: SUBSCRIBER_ID, isActive: true });
  await updateSubscriber(SUBSCRIBER_ID, { isActive: true }, OPERATOR_ID);
  expect(prismaMock.subscriber.update).toHaveBeenCalledWith({ where: { id: SUBSCRIBER_ID }, data: { isActive: true } });
  expect(prismaMock.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ action: "SUBSCRIBER_REACTIVATED" }) }));
});

it("rejects reactivation with a missing building or inactive route", async () => {
  const existing = { id: SUBSCRIBER_ID, isActive: false, buildingId: BUILDING_ID, routeId: ROUTE_ID };
  prismaMock.subscriber.findUnique.mockResolvedValueOnce(existing);
  prismaMock.building.findUnique.mockResolvedValueOnce(null);
  await expect(updateSubscriber(SUBSCRIBER_ID, { isActive: true }, OPERATOR_ID)).rejects.toMatchObject({ code: "INVALID" });
  prismaMock.subscriber.findUnique.mockResolvedValueOnce(existing);
  prismaMock.building.findUnique.mockResolvedValueOnce({ id: BUILDING_ID });
  prismaMock.collectionRoute.findUnique.mockResolvedValueOnce({ id: ROUTE_ID, isActive: false });
  await expect(updateSubscriber(SUBSCRIBER_ID, { isActive: true }, OPERATOR_ID)).rejects.toMatchObject({ code: "INVALID" });
  expect(prismaMock.subscriber.update).not.toHaveBeenCalled();
});
