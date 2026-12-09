import { expect, test } from "@playwright/test";
import { loginAs, setupE2EData, teardownE2EData } from "./fixtures";

const hasRemoteBaseUrl = Boolean(process.env.E2E_BASE_URL?.trim());

test.describe.serial("E2E auth smoke — four fixture roles", () => {
  test.skip(
    hasRemoteBaseUrl,
    "Auth smoke fixture tests only run against the local E2E database, not E2E_BASE_URL.",
  );

  test.beforeAll(async () => {
    await setupE2EData();
  });

  test.afterAll(async () => {
    await teardownE2EData();
  });

  test("operator signs in and lands on /admin", async ({ page }) => {
    await loginAs(page, "operator");
    await expect(
      page.getByRole("heading", { name: "Collection dashboard" }),
    ).toBeVisible();
  });

  test("meter reader signs in and lands on /reader", async ({ page }) => {
    await loginAs(page, "reader");
    await expect(
      page.getByRole("heading", { name: "Meter Reader Workspace" }),
    ).toBeVisible();
  });

  test("payment collector signs in and lands on /collector", async ({ page }) => {
    await loginAs(page, "collector");
    await expect(
      page.getByRole("heading", { name: "Payment Collector Workspace" }),
    ).toBeVisible();
  });

  test("subscriber signs in and lands on /portal", async ({ page }) => {
    await loginAs(page, "subscriber");
    await expect(page.getByRole("heading", { name: "My Portal" })).toBeVisible();
  });
});
