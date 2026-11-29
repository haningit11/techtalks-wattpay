import { afterEach, describe, expect, it, vi } from "vitest";
import { completeOnboarding, emptyOnboardingValues, submitOnboarding, validateOnboarding } from "@/components/features/subscribers/onboarding-client";
import { subscriberRequest } from "@/components/features/subscribers/subscriber-client";

const values = {
  customer: { fullName: "Jane", phoneNumber: "123", address: "Main", buildingId: "123e4567-e89b-42d3-a456-426614174000", routeId: "123e4567-e89b-42d3-a456-426614174001" },
  subscription: { amperage: "15.00", startDate: "2026-01-10" },
  account: { email: "jane@example.com", password: "secret", confirmPassword: "secret" },
};
const tariffs = { month: "2026-01-01", state: { kind: "ready" as const, options: [{ id: "t", amperage: "15.00" }] } };
const callbacks = () => ({ onValidation: vi.fn(), onLoading: vi.fn(), onError: vi.fn(), onSuccess: vi.fn().mockResolvedValue(undefined) });
const ok = (data: unknown) => ({ ok: true, json: async () => ({ success: true, data }) });
afterEach(() => vi.unstubAllGlobals());

describe("onboarding submission", () => {
  it("posts only the allowed fields and refreshes after success", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(ok({ subscriber: { id: "1" } })).mockResolvedValueOnce(ok([{ id: "1" }]));
    vi.stubGlobal("fetch", fetchMock);
    const handlers = callbacks();
    let form = structuredClone(values);
    let open = true;
    let notice = "";
    handlers.onSuccess.mockImplementation(() => completeOnboarding({
      reset: () => { form = emptyOnboardingValues(); },
      close: () => { open = false; },
      notify: () => { notice = "Registered"; },
      refresh: async () => { await subscriberRequest("/api/subscribers"); },
    }));
    await submitOnboarding(values, tariffs, { current: false }, handlers);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/subscribers/onboard");
    const options = fetchMock.mock.calls[0][1];
    expect(options.method).toBe("POST");
    expect(JSON.parse(options.body)).toEqual({ ...values.customer, ...values.subscription, email: values.account.email, password: values.account.password });
    expect(JSON.parse(options.body)).not.toHaveProperty("confirmPassword");
    expect(fetchMock.mock.calls[1][0]).toBe("/api/subscribers");
    expect(handlers.onSuccess).toHaveBeenCalledOnce();
    expect(form.account).toEqual({ email: "", password: "", confirmPassword: "" });
    expect(form.customer.fullName).toBe(""); expect(form.subscription.startDate).toBe(""); expect(open).toBe(false); expect(notice).toBe("Registered");
    expect(handlers.onLoading.mock.calls).toEqual([[true], [false]]);
  });
  it.each(["This email is already in use.", "This subscriber already has an active subscription."])("preserves values and reports the server error: %s", async (message) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, json: async () => ({ success: false, error: { code: "CONFLICT", message } }) }));
    const handlers = callbacks(); const original = structuredClone(values);
    await submitOnboarding(values, tariffs, { current: false }, handlers);
    expect(handlers.onError).toHaveBeenLastCalledWith(message); expect(handlers.onSuccess).not.toHaveBeenCalled(); expect(values).toEqual(original);
  });
  it("blocks invalid customer and account data", async () => {
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    const handlers = callbacks();
    await submitOnboarding({ ...values, customer: { ...values.customer, fullName: " " }, account: { ...values.account, email: "bad", confirmPassword: "wrong" } }, tariffs, { current: false }, handlers);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(handlers.onValidation).toHaveBeenCalledWith(expect.objectContaining({ customer: expect.objectContaining({ fullName: expect.any(String) }), account: expect.objectContaining({ email: expect.any(String), confirmPassword: expect.any(String) }) }));
  });
  it("rejects invalid dates, missing, stale, or unavailable tariff choices", () => {
    expect(validateOnboarding({ ...values, subscription: { amperage: "", startDate: "2026-02-30" } }, tariffs).subscription).toEqual({ startDate: expect.any(String), amperage: expect.any(String) });
    expect(validateOnboarding(values, { ...tariffs, month: "2026-02-01" }).subscription.amperage).toBeTruthy();
    expect(validateOnboarding(values, { month: tariffs.month, state: { kind: "loading" } }).subscription.amperage).toBeTruthy();
    expect(validateOnboarding({ ...values, subscription: { ...values.subscription, amperage: "20" } }, tariffs).subscription.amperage).toBeTruthy();
  });
  it("prevents a second request while the first is pending", async () => {
    let resolve!: (response: ReturnType<typeof ok>) => void;
    const fetchMock = vi.fn().mockImplementation(() => new Promise((done) => { resolve = done; })); vi.stubGlobal("fetch", fetchMock);
    const handlers = callbacks(); const lock = { current: false };
    const first = submitOnboarding(values, tariffs, lock, handlers);
    await submitOnboarding(values, tariffs, lock, handlers);
    expect(fetchMock).toHaveBeenCalledOnce(); expect(lock.current).toBe(true);
    resolve(ok({})); await first; expect(lock.current).toBe(false);
  });
});
