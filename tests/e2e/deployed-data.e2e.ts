import { expect, test, type Page } from "@playwright/test";

const remoteBaseUrl = process.env.E2E_BASE_URL?.trim() || "";
const demoPassword = process.env.DEMO_PASSWORD?.trim() || "";

const DEMO_ACCOUNTS = {
  operator: {
    email: "demo.operator@wattpay.test",
    homePath: "/admin",
  },
  collector: {
    email: "demo.collector@wattpay.test",
    homePath: "/collector",
  },
  subscriber: {
    email: "demo.subscriber@wattpay.test",
    homePath: "/portal",
  },
  reader: {
    email: "demo.reader@wattpay.test",
    homePath: "/reader",
  },
} as const;

const DEMO_BILLED_MONTHS = ["2026-09", "2026-10", "2026-11"] as const;
const DEMO_FLAGGED_MONTH = "2026-12";
const DEMO_PORTAL_SUBSCRIBER_NAME = "Karim Jaber";
const DEMO_FLAGGED_ROUTE_A_SUBSCRIBER = "Rana Mansour";
const RECEIPT_PATTERN = /^RCP-\d{6}-[0-9A-F]{8}$/;

function trackUnexpectedApiWrites(page: Page): string[] {
  const writes: string[] = [];

  page.on("request", (request) => {
    const method = request.method().toUpperCase();
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") {
      return;
    }

    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/") && !pathname.startsWith("/api/auth/")) {
      writes.push(`${method} ${pathname}`);
    }
  });

  return writes;
}

async function loginAsDemo(
  page: Page,
  roleKey: keyof typeof DEMO_ACCOUNTS,
): Promise<void> {
  const account = DEMO_ACCOUNTS[roleKey];

  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email address").fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(demoPassword);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(new RegExp(`${account.homePath}(?:\\?.*)?$`), {
    timeout: 30_000,
  });
}

async function selectDashboardMonthAndWait(
  page: Page,
  month: string,
): Promise<void> {
  const monthInput = page.getByLabel("Billing month");
  const currentValue = await monthInput.inputValue();

  if (currentValue !== month) {
    const responsePromise = page.waitForResponse(
      (response) =>
        response.request().method() === "GET" &&
        response.url().includes(`/api/dashboard?billingMonth=${month}-01`),
      { timeout: 30_000 },
    );
    await monthInput.fill(month);
    const response = await responsePromise;
    expect(response.status()).toBe(200);
  }

  await expect(page.getByText(`Billing month: ${month}`)).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("Loading collection summary...")).toBeHidden({
    timeout: 30_000,
  });
}

async function expectPositiveDashboardTotals(
  page: Page,
  month: string,
): Promise<void> {
  const summarySection = page.getByRole("region", {
    name: "Collection summary",
    exact: true,
  });

  await expect(summarySection).toBeVisible({ timeout: 30_000 });
  await expect(summarySection.getByText("Total billed")).toBeVisible();
  await expect(
    summarySection.getByText("Payments received during this month"),
  ).toBeVisible();
  await expect(summarySection.getByText("Outstanding balance")).toBeVisible();

  const normalizedText = (await summarySection.innerText()).replace(/\s+/g, " ");

  const patterns: Array<[string, RegExp]> = [
    ["Total billed", /Total billed\s+USD\s+([\d,]+(?:\.\d+)?)/],
    [
      "Payments received during this month",
      /Payments received during this month\s+USD\s+([\d,]+(?:\.\d+)?)/,
    ],
    ["Outstanding balance", /Outstanding balance\s+USD\s+([\d,]+(?:\.\d+)?)/],
  ];

  for (const [label, pattern] of patterns) {
    const match = normalizedText.match(pattern);
    expect(
      match,
      `Expected ${label} USD amount for demo billing month ${month}, got "${normalizedText}".`,
    ).toBeTruthy();

    const numericValue = Number(match![1].replace(/,/g, ""));
    expect(
      numericValue,
      `Expected ${label} to be > 0 for demo billing month ${month}.`,
    ).toBeGreaterThan(0);
  }
}

test.describe.serial("Deployed demo data verification (read-only)", () => {
  test.skip(
    !remoteBaseUrl,
    "Deployed-data verification only runs when E2E_BASE_URL is set.",
  );

  test.beforeAll(() => {
    if (!demoPassword) {
      throw new Error("DEMO_PASSWORD is required when E2E_BASE_URL is set.");
    }
  });

  test("operator sees populated demo dashboard months and admin screens", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const unexpectedWrites = trackUnexpectedApiWrites(page);

    await loginAsDemo(page, "operator");

    await expect(
      page.getByRole("heading", { name: "Collection dashboard" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Loading collection summary...")).toBeHidden({
      timeout: 30_000,
    });

    for (const month of DEMO_BILLED_MONTHS) {
      await selectDashboardMonthAndWait(page, month);
      await expectPositiveDashboardTotals(page, month);
    }

    await selectDashboardMonthAndWait(page, DEMO_FLAGGED_MONTH);
    await expect(
      page.getByText(/[1-9]\d*\s+unresolved flagged readings?/i),
    ).toBeVisible({ timeout: 15_000 });

    await page.goto("/admin/routes");
    await expect(
      page.getByRole("heading", { name: "Buildings & routes" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByRole("cell", { name: "Building Al-Nour", exact: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("cell", { name: "Building Al-Majd", exact: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("cell", { name: "Building Al-Salam", exact: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("cell", { name: "Route A", exact: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("cell", { name: "Route B", exact: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByRole("cell", { name: "Route C", exact: true }).first(),
    ).toBeVisible();

    await page.goto("/admin/subscribers");
    await expect(
      page.getByRole("heading", { name: "Subscriber Management" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByRole("button", {
        name: `View details for ${DEMO_PORTAL_SUBSCRIBER_NAME}`,
      }),
    ).toBeVisible({ timeout: 30_000 });

    await page.goto("/admin/tariffs");
    await expect(
      page.getByRole("heading", { name: "Tariff Management" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Loading tariffs...")).toBeHidden({
      timeout: 30_000,
    });
    const tariffMonthInput = page.getByLabel("Billing month");
    if ((await tariffMonthInput.inputValue()) !== "2026-11") {
      const tariffResponsePromise = page.waitForResponse(
        (response) =>
          response.request().method() === "GET" &&
          response.url().includes("/api/tariffs?billingMonth=2026-11-01"),
        { timeout: 30_000 },
      );
      await tariffMonthInput.fill("2026-11");
      const tariffResponse = await tariffResponsePromise;
      expect(tariffResponse.status()).toBe(200);
    }
    await expect(
      page.getByText(/[1-9]\d*\s+tariffs?\s+shown/i),
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole("button", { name: "View Standard November 2026" }),
    ).toBeVisible();

    await page.goto("/admin/bills?month=2026-11");
    await expect(
      page.getByRole("heading", { name: "Bills", exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText(/Showing [1-9]\d*\s+bills?/i)).toBeVisible({
      timeout: 30_000,
    });
    await expect(
      page.getByRole("row", {
        name: new RegExp(DEMO_PORTAL_SUBSCRIBER_NAME, "i"),
      }),
    ).toBeVisible();

    await page.goto("/admin/readings");
    await expect(
      page.getByRole("heading", { name: "Flagged readings" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByText(/[1-9]\d*\s+readings?\s+awaiting review/i),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByRole("button", {
        name: new RegExp(`Review reading for ${DEMO_FLAGGED_ROUTE_A_SUBSCRIBER}`, "i"),
      }),
    ).toBeVisible();

    expect(unexpectedWrites, "Operator check must remain read-only.").toEqual([]);
  });

  test("payment collector sees unpaid and partially paid bills on assigned routes only", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const unexpectedWrites = trackUnexpectedApiWrites(page);

    await loginAsDemo(page, "collector");

    await expect(
      page.getByRole("heading", { name: "Payment Collector Workspace" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      page.getByText("Loading your assigned bills and payment history..."),
    ).toBeHidden({ timeout: 30_000 });

    await expect(page.getByText("2 assigned routes")).toBeVisible();
    const routeCard = (routeName: string) =>
      page.getByRole("button", {
        name: new RegExp(`${routeName}\\s+Subscribers with available bills`, "i"),
      });
    await expect(routeCard("Route A")).toBeVisible();
    await expect(routeCard("Route C")).toBeVisible();
    await expect(page.getByRole("button", { name: /Route B/i })).toHaveCount(0);

    const searchBox = page.getByRole("searchbox", {
      name: "Search subscribers in selected route",
    });

    await routeCard("Route A").click();
    await searchBox.fill("Ali Haddad");
    await page
      .getByRole("button", { name: /Ali Haddad.*Subscriber ID/i })
      .click();
    await expect(
      page.getByRole("button", { name: /November 2026.*\bunpaid\b/i }),
    ).toBeVisible();

    await searchBox.fill("Ali Rahal");
    await page
      .getByRole("button", { name: /Ali Rahal.*Subscriber ID/i })
      .click();
    await expect(
      page.getByRole("button", { name: /partially paid/i }).first(),
    ).toBeVisible();

    await searchBox.fill(DEMO_PORTAL_SUBSCRIBER_NAME);
    await expect(page.getByText("No subscribers found")).toBeVisible();

    await searchBox.fill("");
    await routeCard("Route C").click();
    await expect(
      page.getByRole("heading", { name: "Route C" }),
    ).toBeVisible();

    await searchBox.fill("Hassan Rahal");
    await page
      .getByRole("button", { name: /Hassan Rahal.*Subscriber ID/i })
      .click();
    await expect(
      page.getByRole("button", { name: /partially paid/i }).first(),
    ).toBeVisible();

    await searchBox.fill(DEMO_PORTAL_SUBSCRIBER_NAME);
    await expect(page.getByText("No subscribers found")).toBeVisible();

    const billsRes = await page.request.get("/api/bills");
    expect(billsRes.status()).toBe(200);
    const billsJson = (await billsRes.json()) as {
      success: boolean;
      data: Array<{
        status: string;
        route: { name: string } | null;
      }>;
    };
    expect(billsJson.success).toBe(true);
    expect(billsJson.data.length).toBeGreaterThan(0);

    for (const bill of billsJson.data) {
      expect(["Route A", "Route C"]).toContain(bill.route?.name);
    }

    const statuses = new Set(billsJson.data.map((bill) => bill.status));
    expect(statuses.has("UNPAID")).toBe(true);
    expect(statuses.has("PARTIALLY_PAID")).toBe(true);

    expect(unexpectedWrites, "Collector check must remain read-only.").toEqual([]);
  });

  test("subscriber sees only their own bills, payments, and receipts", async ({
    page,
  }) => {
    const unexpectedWrites = trackUnexpectedApiWrites(page);

    await loginAsDemo(page, "subscriber");

    await expect(page.getByRole("heading", { name: "My Portal" })).toBeVisible({
      timeout: 30_000,
    });

    const billHistory = page.getByRole("region", {
      name: "Bill history",
      exact: true,
    });
    await expect(
      billHistory.getByRole("heading", { name: "November 2026" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(
      billHistory.getByRole("heading", { name: "October 2026" }),
    ).toBeVisible();
    await expect(
      billHistory.getByRole("heading", { name: "September 2026" }),
    ).toBeVisible();
    await expect(billHistory.getByText("Route B").first()).toBeVisible();
    await expect(billHistory.getByText("Route A")).toHaveCount(0);
    await expect(billHistory.getByText("Route C")).toHaveCount(0);

    const paymentHistory = page.getByRole("region", {
      name: "Payment history",
      exact: true,
    });
    await expect(
      paymentHistory.getByText(/Receipt:\s*RCP-\d{6}-[0-9A-F]{8}/).first(),
    ).toBeVisible({ timeout: 30_000 });
    expect(await paymentHistory.getByRole("article").count()).toBeGreaterThanOrEqual(4);

    await expect(
      page.getByRole("button", {
        name: /Record Payment|Generate bills|Submit Reading/i,
      }),
    ).toHaveCount(0);

    const ownBillsRes = await page.request.get("/api/bills");
    expect(ownBillsRes.status()).toBe(200);
    const ownBillsJson = (await ownBillsRes.json()) as {
      success: boolean;
      data: Array<{
        id: string;
        subscriber: { fullName: string };
      }>;
    };
    expect(ownBillsJson.success).toBe(true);
    expect(ownBillsJson.data.length).toBeGreaterThanOrEqual(3);
    for (const bill of ownBillsJson.data) {
      expect(bill.subscriber.fullName).toBe(DEMO_PORTAL_SUBSCRIBER_NAME);
    }

    const ownBillIds = new Set(ownBillsJson.data.map((bill) => bill.id));

    const ownPaymentsRes = await page.request.get("/api/payments");
    expect(ownPaymentsRes.status()).toBe(200);
    const ownPaymentsJson = (await ownPaymentsRes.json()) as {
      success: boolean;
      data: Array<{
        billId: string;
        receiptNumber: string;
      }>;
    };
    expect(ownPaymentsJson.success).toBe(true);
    expect(ownPaymentsJson.data.length).toBeGreaterThanOrEqual(4);
    for (const payment of ownPaymentsJson.data) {
      expect(ownBillIds.has(payment.billId)).toBe(true);
      expect(payment.receiptNumber).toMatch(RECEIPT_PATTERN);
    }

    expect(unexpectedWrites, "Subscriber check must remain read-only.").toEqual([]);
  });

  test("meter reader sees assigned routes with readings and a flagged reading", async ({
    page,
  }) => {
    const unexpectedWrites = trackUnexpectedApiWrites(page);

    await loginAsDemo(page, "reader");

    await expect(
      page.getByRole("heading", { name: "Meter Reader Workspace" }),
    ).toBeVisible({ timeout: 30_000 });

    await expect(page.getByRole("button", { name: /Route A/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Route B/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Route C/i })).toBeVisible();

    await page.getByLabel("Billing Month").fill(DEMO_FLAGGED_MONTH);
    await expect(page.getByText("Route progress (Dec 2026)")).toBeVisible();

    await page.getByRole("button", { name: /Route A/i }).click();
    await expect(page.getByText(/[1-9]\d*\s+done/i).first()).toBeVisible();
    await expect(page.getByText(/[1-9]\d*\s+needs review/i)).toBeVisible();

    await page
      .getByRole("searchbox", { name: "Search subscribers" })
      .fill(DEMO_FLAGGED_ROUTE_A_SUBSCRIBER);
    await page
      .getByRole("button", {
        name: new RegExp(DEMO_FLAGGED_ROUTE_A_SUBSCRIBER, "i"),
      })
      .click();

    await expect(page.getByText("Needs review").first()).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Reading History" }),
    ).toBeVisible();
    await expect(page.getByText(/[1-9]\d*\s+records?/i)).toBeVisible();

    await expect(
      page.getByText("Dec 2026", { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible();
    await expect(
      page.getByText("Flagged", { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible();
    await expect(
      page
        .getByText("Pending review", { exact: true })
        .filter({ visible: true })
        .first(),
    ).toBeVisible();

    expect(unexpectedWrites, "Meter reader check must remain read-only.").toEqual(
      [],
    );
  });
});
