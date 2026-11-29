import { afterEach, describe, expect, it, vi } from "vitest";
import { Children, createElement, isValidElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SubscriptionForm, { loadSubscriptionTariffs, subscriptionBillingMonth, type TariffOptionsState } from "@/components/features/subscribers/SubscriptionForm";
import SubscriberAccountForm, { validateSubscriberAccount } from "@/components/features/subscribers/SubscriberAccountForm";

const subscription = { amperage: "15.50", startDate: "2026-01-22" };
const ready: TariffOptionsState = { kind: "ready", options: [{ id: "a", amperage: "15.50" }, { id: "b", amperage: "20" }] };
const account = { email: "subscriber@example.com", password: "secret", confirmPassword: "secret" };
afterEach(() => vi.unstubAllGlobals());

describe("subscriber onboarding sections", () => {
  it("renders controlled decimal options, values, errors and disabled state without a form", () => {
    const html = renderToStaticMarkup(createElement(SubscriptionForm, {
      value: subscription, onChange: vi.fn(), tariffs: ready,
      errors: { amperage: "Check the amperage" }, disabled: true,
    }));
    expect(html).toContain("<select");
    expect(html).toContain('value="15.50" selected');
    expect(html).toContain('value="2026-01-22"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("Check the amperage");
    expect(html).toContain("disabled");
    expect(html).not.toContain("<form");
    expect(html).not.toContain('type="submit"');
  });

  it.each([
    [{ kind: "idle" } as TariffOptionsState, "Choose a start date"],
    [{ kind: "loading" } as TariffOptionsState, "Loading amperage options"],
    [{ kind: "error", message: "Unable to load tariffs" } as TariffOptionsState, "Unable to load tariffs"],
    [{ kind: "ready", options: [] } as TariffOptionsState, "No active tariffs"],
  ])("shows tariff state and disables selection", (tariffs, message) => {
    const html = renderToStaticMarkup(createElement(SubscriptionForm, { value: subscription, onChange: vi.fn(), tariffs }));
    expect(html).toContain(message);
    expect(html).toMatch(/<select[^>]*disabled/);
  });

  it("reports controlled changes and clears amperage only when the month changes", () => {
    const onChange = vi.fn();
    const tree = SubscriptionForm({ value: subscription, onChange, tariffs: ready });
    function find(node: ReactNode, id: string): Record<string, unknown> | undefined {
      if (!isValidElement(node)) return undefined;
      const props = node.props as Record<string, unknown>;
      if (props.id === id) return props;
      for (const child of Children.toArray(props.children as ReactNode)) {
        const match = find(child, id);
        if (match) return match;
      }
      return undefined;
    }
    const changeDate = find(tree, "subscription-start-date")?.onChange as (event: { target: { value: string } }) => void;
    const changeAmperage = find(tree, "subscription-amperage")?.onChange as (event: { target: { value: string } }) => void;
    changeAmperage({ target: { value: "20" } });
    expect(onChange).toHaveBeenLastCalledWith({ ...subscription, amperage: "20" });
    changeDate({ target: { value: "2026-01-30" } });
    expect(onChange).toHaveBeenLastCalledWith({ ...subscription, startDate: "2026-01-30" });
    changeDate({ target: { value: "2026-02-01" } });
    expect(onChange).toHaveBeenLastCalledWith({ startDate: "2026-02-01", amperage: "" });
  });

  it("requests active options for the selected start month and preserves decimal strings", async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [{ id: "a", amperage: "15.50" }] }) });
    vi.stubGlobal("fetch", fetchMock);
    const signal = new AbortController().signal;
    const january = subscriptionBillingMonth("2026-01-22");
    const february = subscriptionBillingMonth("2026-02-03");
    expect(january).toBe("2026-01-01");
    expect(february).toBe("2026-02-01");
    expect(subscriptionBillingMonth("")).toBeNull();
    expect(await loadSubscriptionTariffs(january!, signal)).toEqual([{ id: "a", amperage: "15.50" }]);
    await loadSubscriptionTariffs(february!, signal);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/tariffs?billingMonth=2026-01-01&isActive=true");
    expect(fetchMock.mock.calls[1][0]).toBe("/api/tariffs?billingMonth=2026-02-01&isActive=true");
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ signal, cache: "no-store" });
  });

  it("renders controlled account fields, errors, autocomplete and disabled state without a form", () => {
    const html = renderToStaticMarkup(createElement(SubscriberAccountForm, {
      value: account, onChange: vi.fn(), disabled: true, errors: { email: "Check email", confirmPassword: "Passwords do not match." },
    }));
    expect(html).toContain('value="subscriber@example.com"');
    expect(html).toContain('type="email"');
    expect(html.match(/type="password"/g)).toHaveLength(2);
    expect(html.match(/autoComplete="new-password"/g)).toHaveLength(2);
    expect(html).toMatch(/<input[^>]*id="subscriber-account-email"[^>]*maxLength="254"/);
    expect(html.match(/maxLength="128"/g)).toHaveLength(2);
    expect(html).toContain("Passwords do not match.");
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain("disabled");
    expect(html).not.toContain("<form");
    expect(html).not.toContain('type="submit"');
  });

  it("enforces the credential length limits at their boundaries", () => {
    const email254 = `${"a".repeat(64)}@${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(57)}.com`;
    const password128 = "x".repeat(128);
    expect(email254).toHaveLength(254);
    expect(validateSubscriberAccount({ email: email254, password: password128, confirmPassword: password128 })).toEqual({});
    expect(validateSubscriberAccount({ ...account, email: `${email254}m` }).email).toBe("Enter a valid email address.");
    const longPassword = "x".repeat(129);
    expect(validateSubscriberAccount({ ...account, password: longPassword, confirmPassword: longPassword })).toEqual({
      password: "Password must be 128 characters or fewer.",
      confirmPassword: "Password must be 128 characters or fewer.",
    });
  });

  it("validates email, required passwords and matching confirmation without exposing values", () => {
    expect(validateSubscriberAccount(account)).toEqual({});
    expect(validateSubscriberAccount({ email: "bad", password: "", confirmPassword: "" })).toEqual({
      email: "Enter a valid email address.", password: "Enter an initial password.", confirmPassword: "Confirm the initial password.",
    });
    const errors = validateSubscriberAccount({ ...account, confirmPassword: "different" });
    expect(errors.confirmPassword).toBe("Passwords do not match.");
    expect(JSON.stringify(errors)).not.toContain(account.password);
  });
});
