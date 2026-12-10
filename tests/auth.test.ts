import bcrypt from "bcryptjs";
import { decode, encode, getToken } from "next-auth/jwt";
import { describe, expect, it, vi } from "vitest";
import type { UserRole } from "@/generated/prisma/enums";
import {
  authorizeCredentials,
  loginSchema,
  SESSION_MAX_AGE_SECONDS,
  type StoredAuthUser,
} from "@/server/auth/credentials";
import {
  evaluateProtectedProxyRequest,
  NO_STORE_CACHE_CONTROL,
} from "@/server/auth/proxy";
import { loginAction, logoutAction } from "@/server/auth/actions";
import { AuthError, CredentialsSignin } from "next-auth";
import { signIn } from "@/auth";
import { getRoleHomePage } from "@/server/auth/routes";

const { mockSignOut } = vi.hoisted(() => ({
  mockSignOut: vi.fn(async () => undefined),
}));

vi.mock("next-auth", () => ({
  AuthError: class MockAuthError extends Error {
    type = "Configuration";
  },
  CredentialsSignin: class MockCredentialsSignin extends Error {},
}));

vi.mock("@/auth", () => ({
  signIn: vi.fn(),
  signOut: mockSignOut,
}));

const TEST_PASSWORD = "WattPayTestPassword!2026";
const TEST_HASH = bcrypt.hashSync(TEST_PASSWORD, 4);

function makeSeedUser(role: UserRole, overrides: Partial<StoredAuthUser> = {}): StoredAuthUser {
  return {
    id: `user-${role.toLowerCase()}`,
    fullName: `Test ${role}`,
    passwordHash: TEST_HASH,
    role,
    isActive: true,
    subscriberProfile: role === "SUBSCRIBER" ? { isActive: true } : null,
    ...overrides,
  };
}

describe("Authentication logic (TDD T-07 to T-10, T-16, T-17)", () => {
  it("T-07: authenticates all four roles and resolves their home routes", async () => {
    const cases: Array<[UserRole, string]> = [
      ["OPERATOR", "/admin"],
      ["METER_READER", "/reader"],
      ["PAYMENT_COLLECTOR", "/collector"],
      ["SUBSCRIBER", "/portal"],
    ];

    for (const [role, expectedPath] of cases) {
      const storedUser = makeSeedUser(role);
      const findUserByEmail = vi.fn(async () => storedUser);

      const authenticated = await authorizeCredentials(
        { email: `  ${role}@WattPay.Test  `, password: TEST_PASSWORD },
        { findUserByEmail },
      );

      expect(findUserByEmail).toHaveBeenCalledWith(`${role.toLowerCase()}@wattpay.test`);
      expect(authenticated).toEqual({
        id: storedUser.id,
        role,
        fullName: storedUser.fullName,
      });
      expect(authenticated).not.toHaveProperty("passwordHash");
      expect(getRoleHomePage(role)).toBe(expectedPath);
    }
  });

  it("T-08: rejects wrong password and unknown email without leaking secrets", async () => {
    const knownUser = makeSeedUser("OPERATOR");
    const logFailure = vi.fn();
    const compareSpy = vi.fn((plain: string, hash: string) => bcrypt.compare(plain, hash));

    const wrongPasswordResult = await authorizeCredentials(
      { email: "operator@wattpay.test", password: "wrong-password" },
      {
        findUserByEmail: async () => knownUser,
        comparePassword: compareSpy,
        logFailure,
      },
    );

    const unknownUserResult = await authorizeCredentials(
      { email: "nobody@wattpay.test", password: TEST_PASSWORD },
      {
        findUserByEmail: async () => null,
        comparePassword: compareSpy,
        logFailure,
      },
    );

    expect(wrongPasswordResult).toBeNull();
    expect(unknownUserResult).toBeNull();
    // Dummy hash comparison runs even when user does not exist.
    expect(compareSpy).toHaveBeenCalledTimes(2);
    expect(logFailure).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(logFailure.mock.calls)).not.toContain(TEST_PASSWORD);
    expect(JSON.stringify(logFailure.mock.calls)).not.toContain("wrong-password");
  });

  it("T-09: validates malformed inputs via Zod without querying the database", async () => {
    const invalidInputs = [
      { email: "", password: TEST_PASSWORD, expectedField: "email" as const },
      { email: "aya@", password: TEST_PASSWORD, expectedField: "email" as const },
      { email: "operator@wattpay.test", password: "", expectedField: "password" as const },
      {
        email: `${"a".repeat(245)}@wattpay.test`,
        password: TEST_PASSWORD,
        expectedField: "email" as const,
      },
    ];

    const findUserByEmail = vi.fn();

    for (const input of invalidInputs) {
      const parsed = loginSchema.safeParse({ email: input.email, password: input.password });
      expect(parsed.success).toBe(false);
      if (!parsed.success) {
        expect(parsed.error.flatten().fieldErrors[input.expectedField]?.length).toBeGreaterThan(0);
      }

      const result = await authorizeCredentials(
        { email: input.email, password: input.password },
        { findUserByEmail },
      );
      expect(result).toBeNull();
    }

    expect(findUserByEmail).not.toHaveBeenCalled();
  });

  it("T-10: rejects deactivated users even when password matches", async () => {
    const inactiveUser = makeSeedUser("METER_READER", { isActive: false });
    const logFailure = vi.fn();

    const result = await authorizeCredentials(
      { email: "reader@wattpay.test", password: TEST_PASSWORD },
      {
        findUserByEmail: async () => inactiveUser,
        logFailure,
      },
    );

    expect(result).toBeNull();
    expect(logFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "reader@wattpay.test",
        reason: "inactive_account",
      }),
    );
  });

  it("T-16: bcrypt hashes start with $2 and do not match plaintext", async () => {
    const hash = await bcrypt.hash(TEST_PASSWORD, 12);
    expect(hash.startsWith("$2")).toBe(true);
    expect(hash).not.toContain(TEST_PASSWORD);
    await expect(bcrypt.compare(TEST_PASSWORD, hash)).resolves.toBe(true);
  });

  it("T-17: enforces an 8-hour session lifetime and rejects expired JWT tokens", async () => {
    expect(SESSION_MAX_AGE_SECONDS).toBe(8 * 60 * 60);

    const secret = "test-secret-for-unit-verification-only";
    const salt = "authjs.session-token";
    // Expire well past Auth.js's 15-second clockTolerance window.
    const expiredToken = await encode({
      secret,
      salt,
      maxAge: -60,
      token: {
        sub: "user-operator",
        id: "user-operator",
        role: "OPERATOR",
        fullName: "Test Operator",
      },
    });

    await expect(
      decode({
        secret,
        salt,
        token: expiredToken,
      }),
    ).rejects.toThrow();

    const tokenFromExpiredCookie = await getToken({
      secret,
      cookieName: salt,
      req: {
        headers: {
          cookie: `${salt}=${expiredToken}`,
        },
      },
    });

    expect(tokenFromExpiredCookie).toBeNull();
  });
});

describe("Sign-out and cache-control behavior (SCRUM-39, TDD API-02 / T-12)", () => {
  it("T-12: redirects signed-out requests on protected areas to /login with no-store headers", async () => {
    const protectedPaths = ["/admin", "/reader", "/collector", "/portal"];

    for (const pathname of protectedPaths) {
      const decision = await evaluateProtectedProxyRequest(`http://localhost:3000${pathname}`, {
        getSessionUser: async () => null,
      });

      expect(decision).toEqual({
        action: "redirect",
        location: "http://localhost:3000/login",
        cacheControl: NO_STORE_CACHE_CONTROL,
      });
    }
  });

  it("sets strict no-store cache headers on authenticated protected requests", async () => {
    const decision = await evaluateProtectedProxyRequest("http://localhost:3000/collector", {
      getSessionUser: async () => ({ id: "user-collector" }),
    });

    expect(decision).toEqual({
      action: "next",
      cacheControl: NO_STORE_CACHE_CONTROL,
    });
  });

  it("logoutAction delegates to Auth.js signOut and redirects to login with a signed-out notice", async () => {
    mockSignOut.mockClear();

    await logoutAction();

    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(mockSignOut).toHaveBeenCalledWith({ redirectTo: "/login?signedOut=1" });
  });
});


describe("Login action messages", () => {
  function form(email: string, password: string) {
    const data = new FormData();
    data.set("email", email);
    data.set("password", password);
    return data;
  }

  it("reports empty and malformed fields without attempting sign-in", async () => {
    vi.mocked(signIn).mockClear();
    const empty = await loginAction({}, form("", ""));
    expect(empty.fieldErrors?.email).toBeTruthy();
    expect(empty.fieldErrors?.password).toBeTruthy();
    const invalid = await loginAction({}, form("invalid", "password"));
    expect(invalid.fieldErrors?.email).toBeTruthy();
    expect(signIn).not.toHaveBeenCalled();
  });

  it("returns a safe message for invalid or inactive credentials", async () => {
    vi.mocked(signIn).mockRejectedValueOnce(new CredentialsSignin());
    const result = await loginAction({}, form("user@example.com", "password"));
    expect(result.error).toContain("Invalid email or password");
    expect(result.error).toContain("inactive");
  });

  it("returns a friendly message for authentication service failures", async () => {
    vi.mocked(signIn).mockRejectedValueOnce(new AuthError());
    const result = await loginAction({}, form("user@example.com", "password"));
    expect(result.error).toBe("Sign-in is temporarily unavailable. Please try again.");
  });
});

it("rejects inactive or unlinked subscriber profiles and inactive users", async () => {
  for (const overrides of [{ subscriberProfile: null }, { subscriberProfile: { isActive: false } }, { isActive: false }]) {
    const result = await authorizeCredentials({ email: "s@example.com", password: TEST_PASSWORD }, { findUserByEmail: async () => makeSeedUser("SUBSCRIBER", overrides), logFailure: vi.fn() });
    expect(result).toBeNull();
  }
});
