/* @vitest-environment jsdom */

import { createElement } from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import LoginPage from "@/app/(auth)/login/page";

const { useSearchParamsMock } = vi.hoisted(() => ({ useSearchParamsMock: vi.fn() }));
vi.mock("next/navigation", () => ({ useSearchParams: useSearchParamsMock }));
vi.mock("@/server/auth/actions", () => ({ loginAction: vi.fn() }));
vi.mock("@/styles/login.css", () => ({}));

describe("login signed-out notice", () => {
  afterEach(() => {
    cleanup();
    vi.resetAllMocks();
  });

  it("shows the notice when the logout marker is present", () => {
    useSearchParamsMock.mockReturnValue(new URLSearchParams("signedOut=1"));
    render(createElement(LoginPage));
    expect(screen.getByRole("status").textContent).toBe("You have been signed out.");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeTruthy();
  });

  it.each(["", "signedOut=0", "signedOut=other"])("does not show the notice for %s", (query) => {
    useSearchParamsMock.mockReturnValue(new URLSearchParams(query));
    render(createElement(LoginPage));
    expect(screen.queryByText("You have been signed out.")).toBeNull();
  });
});
