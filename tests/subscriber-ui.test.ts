import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import SubscriberForm, { validateSubscriber } from "@/components/features/subscribers/SubscriberForm";
import SubscriberTable from "@/components/features/subscribers/SubscriberTable";
import SubscriberDetails from "@/components/features/subscribers/SubscriberDetails";
import { subscriberRequest } from "@/components/features/subscribers/subscriber-client";

const customer = { fullName: "Jane", phoneNumber: "123", address: "Main street", buildingId: "123e4567-e89b-42d3-a456-426614174000", routeId: "123e4567-e89b-42d3-a456-426614174001" };
const subscriber = { ...customer, id: "1", userId: null, isActive: true, building: { id: customer.buildingId, name: "Tower" }, route: { id: customer.routeId, name: "North", isActive: true } };
const places = { kind: "ready" as const, buildings: [subscriber.building], routes: [subscriber.route, { id: "2", name: "Old", isActive: false }] };
afterEach(() => vi.unstubAllGlobals());
describe("subscriber management UI", () => {
  it("renders controlled values, active options, errors and disabled state", () => {
    const html = renderToStaticMarkup(createElement(SubscriberForm, { value: customer, onChange: vi.fn(), places, errors: { fullName: "Required" }, disabled: true }));
    expect(html).toContain('value="Jane"'); expect(html).toContain("Tower"); expect(html).toContain("North"); expect(html).not.toContain(">Old<"); expect(html).toContain('aria-invalid="true"'); expect(html).toContain("Required"); expect(html).toContain("disabled");
  });
  it("validates required values and database lengths", () => {
    expect(validateSubscriber({ ...customer, fullName: " ", phoneNumber: "x".repeat(31), address: "x".repeat(256), buildingId: "" })).toMatchObject({ fullName: expect.any(String), phoneNumber: expect.any(String), address: expect.any(String), buildingId: expect.any(String) });
    expect(validateSubscriber(customer)).toEqual({});
  });
  it("renders records, actions and loading and empty states", () => {
    const props = { subscribers: [subscriber], loading: false, busyId: null, onView: vi.fn(), onEdit: vi.fn(), onDeactivate: vi.fn(), onAccount: vi.fn() };
    const html = renderToStaticMarkup(createElement(SubscriberTable, props));
    for (const text of ["Jane", "123", "Main street", "Tower", "North", "Active", "Deactivate Jane"]) expect(html).toContain(text);
    expect(renderToStaticMarkup(createElement(SubscriberTable, { ...props, loading: true }))).toContain("Loading subscribers");
    expect(renderToStaticMarkup(createElement(SubscriberTable, { ...props, subscribers: [] }))).toContain("No subscribers yet");
    expect(renderToStaticMarkup(createElement(SubscriberTable, { ...props, subscribers: [{ ...subscriber, isActive: false }] }))).toContain("Reactivate Jane");
  });
  it("shows details and only supplied account and subscription data", () => {
    const html = renderToStaticMarkup(createElement(SubscriberDetails, { subscriber, subscriptions: { kind: "ready", data: [{ id: "s", amperage: "15.00", status: "ACTIVE", startDate: "2026-01-01", endDate: null }] }, onClose: vi.fn() }));
    expect(html).toContain('aria-labelledby="subscriber-details-title"'); expect(html).toContain("Not linked"); expect(html).toContain("15.00 A");
  });
  it("sends deactivation payload and surfaces API errors", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: true, json: async () => ({ success: true, data: {} }) }).mockResolvedValueOnce({ ok: false, json: async () => ({ success: false, error: { message: "Denied" } }) });
    vi.stubGlobal("fetch", fetchMock);
    await subscriberRequest("/api/subscribers/1", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ isActive: false }) });
    expect(fetchMock).toHaveBeenCalledWith("/api/subscribers/1", expect.objectContaining({ method: "PATCH", body: '{"isActive":false}' }));
    await expect(subscriberRequest("/api/subscribers/1")).rejects.toThrow("Denied");
  });
});
