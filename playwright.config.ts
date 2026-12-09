import "dotenv/config";
import { defineConfig, devices } from "@playwright/test";

const e2eBaseUrl = process.env.E2E_BASE_URL?.trim();
const e2eDatabaseUrl = process.env.E2E_DATABASE_URL?.trim();
const port = Number(process.env.E2E_PORT || 3100);
const localBaseUrl = `http://127.0.0.1:${port}`;

if (!e2eBaseUrl && !e2eDatabaseUrl) {
  throw new Error(
    "E2E_DATABASE_URL is required when E2E_BASE_URL is not set. Refusing to run Playwright without an explicit E2E database URL.",
  );
}

function buildWebServerEnv(databaseUrl: string, baseUrl: string): Record<string, string> {
  const env: Record<string, string> = {};

  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") {
      env[key] = value;
    }
  }

  return {
    ...env,
    DATABASE_URL: databaseUrl,
    DIRECT_URL: databaseUrl,
    AUTH_TRUST_HOST: "true",
    AUTH_URL: baseUrl,
    AUTH_SECRET:
      process.env.AUTH_SECRET ||
      "e2e-test-auth-secret-minimum-32-chars-wattpay",
  };
}

const resolvedBaseUrl = e2eBaseUrl || localBaseUrl;

export default defineConfig({
  testDir: "./tests/e2e",
  // Keep *.e2e.ts distinct from Vitest's default *.test.ts / *.spec.ts discovery.
  testMatch: "**/*.e2e.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  reporter: [
    ["list"],
    ["html", { open: "never", outputFolder: "playwright-report" }],
  ],
  use: {
    baseURL: resolvedBaseUrl,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: {
        ...devices["Desktop Chrome"],
      },
    },
    {
      name: "phone",
      use: {
        ...devices["Pixel 5"],
      },
    },
  ],
  webServer: e2eBaseUrl
    ? undefined
    : {
        command: process.env.CI
          ? `npx next start --hostname 127.0.0.1 --port ${port}`
          : `npx next dev --hostname 127.0.0.1 --port ${port}`,
        url: `${localBaseUrl}/login`,
        reuseExistingServer: false,
        timeout: 120_000,
        env: buildWebServerEnv(e2eDatabaseUrl as string, localBaseUrl),
      },
});
