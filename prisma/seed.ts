/*
 * WattPay seed (owner: Aya). Run: npx prisma db seed
 *
 * NORMAL RUN (any development database)
 *   Creates the Sprint 1 accounts, S1-S5, Routes A and B and the November tariffs.
 *   Needs SEED_DEMO_PASSWORD in .env. No bills or payments are created.
 *
 * DEMO RUN (only the demo Neon branch used by the Vercel production deployment)
 *   Also adds the demo accounts, Route C, 55 more subscribers (60 in total),
 *   Sep/Oct/Nov history through the real billing and payment services, December
 *   readings, and ends with the reconciliation check.
 *   Needs in .env (values are never committed):
 *     ALLOW_DEMO_SEED=true
 *     DEMO_DATABASE_HOST=<the ep-... address of the demo branch>
 *     DEMO_PASSWORD=<at least 12 characters>
 *     SEED_DEMO_PASSWORD=<at least 12 characters, for the Sprint 1 accounts>
 *     DATABASE_URL and DIRECT_URL both pointing to the demo branch
 *   Safety: it refuses to run if a link points to another host or database name,
 *   if the seed and the app services are not connected to the same database, or if
 *   any user's email is not @wattpay.local or @wattpay.test. All checks run before
 *   any write. In demo mode, existing S1-S5 and Sprint 1 accounts are never updated.
 *
 * RE-SEED STEPS (fresh demo database)
 *   1. Neon: reset the demo branch from its parent (an empty, migrated branch).
 *   2. npx prisma migrate status   -> "Database schema is up to date"
 *   3. npx prisma db seed
 *   4. Expected output ends with:
 *        "WattPay demo history completed!"
 *        "Reconciliation: 0 mismatches. The dashboard matches the bills and payments."
 *   Running it again on a complete demo database changes nothing: it prints
 *   "Demo data is already complete, so nothing was changed." and the reconciliation.
 *   If a run stopped halfway (e.g. lost connection), just run it again: it finishes
 *   the missing parts without duplicating anything.
 *   Never run prisma migrate reset or prisma db push on this database.
 */

import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "../src/generated/prisma/client";

// The app's own Prisma client and the REAL services (Sprint 4 task 2.1):
// demo bills and payments go through the same code the website uses.
import { prisma as appPrisma } from "../src/lib/prisma";
import { generateMonthlyBills } from "../src/server/services/billing.service";
import { recordPayment } from "../src/server/services/payment.service";
import type { SessionUser } from "../src/server/auth/guards";
import type { Role } from "../src/server/auth/permissions";
import { getDashboard } from "../src/server/services/dashboard.service";

// ================================================
// DATABASE CONNECTION
// ================================================

const connectionString = process.env.DIRECT_URL;

if (!connectionString) {
  throw new Error("DIRECT_URL is missing.");
}

// ================================================
// DEMO PASSWORD VALIDATION
// ================================================

function getDemoPassword(): string {
  const password = process.env.SEED_DEMO_PASSWORD;

  if (!password || password.length < 12) {
    throw new Error(
      "SEED_DEMO_PASSWORD must contain at least 12 characters."
    );
  }

  return password;
}

// ================================================
// PRISMA CLIENT
// ================================================

const adapter = new PrismaPg({
  connectionString,
  max: 1,
  connectionTimeoutMillis: 15000,
  idleTimeoutMillis: 30000,
});

const prisma = new PrismaClient({ adapter });

// ================================================
// STABLE DEMO IDS
// ================================================

const ids = {
  operator: "00000000-0000-4000-8000-000000000001",
  reader: "00000000-0000-4000-8000-000000000002",
  collector: "00000000-0000-4000-8000-000000000003",
  subscriberUser: "00000000-0000-4000-8000-000000000004",

  buildingA: "10000000-0000-4000-8000-000000000001",
  buildingB: "10000000-0000-4000-8000-000000000002",

  routeA: "20000000-0000-4000-8000-000000000001",
  routeB: "20000000-0000-4000-8000-000000000002",

  subscribers: [
    "30000000-0000-4000-8000-000000000001",
    "30000000-0000-4000-8000-000000000002",
    "30000000-0000-4000-8000-000000000003",
    "30000000-0000-4000-8000-000000000004",
    "30000000-0000-4000-8000-000000000005",
  ],

  subscriptions: [
    "40000000-0000-4000-8000-000000000001",
    "40000000-0000-4000-8000-000000000002",
    "40000000-0000-4000-8000-000000000003",
    "40000000-0000-4000-8000-000000000004",
    "40000000-0000-4000-8000-000000000005",
  ],

  readings: [
    "50000000-0000-4000-8000-000000000001",
    "50000000-0000-4000-8000-000000000002",
    "50000000-0000-4000-8000-000000000003",
    "50000000-0000-4000-8000-000000000004",
    "50000000-0000-4000-8000-000000000005",
  ],

  tariff: "60000000-0000-4000-8000-000000000001",
  tariff10A: "60000000-0000-4000-8000-000000000002",

  assignments: [
    "70000000-0000-4000-8000-000000000001",
    "70000000-0000-4000-8000-000000000002",
    "70000000-0000-4000-8000-000000000003",
    "70000000-0000-4000-8000-000000000004",
  ],

  // ---- Demo history (task 2.1) ----
  buildingC: "10000000-0000-4000-8000-000000000003",
  routeC: "20000000-0000-4000-8000-000000000003",
  demoOperator: "01000000-0000-4000-8000-000000000001",
  demoReader: "01000000-0000-4000-8000-000000000002",
  demoCollector: "01000000-0000-4000-8000-000000000003",
  demoSubscriber: "01000000-0000-4000-8000-000000000004",
  demoAssignments: [
    "71000000-0000-4000-8000-000000000001",
    "71000000-0000-4000-8000-000000000002",
    "71000000-0000-4000-8000-000000000003",
    "71000000-0000-4000-8000-000000000004",
    "71000000-0000-4000-8000-000000000005",
  ],
};

// ================================================
// MAIN SEED FUNCTION
// ================================================

async function main() {
  // 0. Demo history only runs when explicitly allowed, and only on the demo database.
  //    Without ALLOW_DEMO_SEED=true this seed behaves exactly like before.
  const withDemoHistory = process.env.ALLOW_DEMO_SEED === "true";
  if (withDemoHistory) {
    assertDemoDatabaseUrls(); // checked BEFORE touching any database
  }

  // 1. Hash the shared development password.
  const passwordHash = await bcrypt.hash(getDemoPassword(), 12);

  // 2. Verify database connection.
  const databaseCheck = await prisma.$queryRaw<
    Array<{ database: string; schema: string }>
  >`
    SELECT
      current_database() AS database,
      current_schema() AS schema
  `;

  console.log("Seed database connection verified:", databaseCheck[0]);

  if (withDemoHistory) {
    await assertSameLiveDatabase(); // both clients really in the same database
    await assertOnlyDemoUsers(); // checked BEFORE writing anything
    await assertOnlyDemoReadingsToBill(); // nothing else would be billed by the seed

    // Safe to run twice: the demo data counts as "already there" only when EVERY
    // expected piece exists (accounts, subscribers, bills and payments).
    // A run that failed halfway is NOT complete: the next run finishes it.
    const progress = await demoSeedProgress();
    if (progress === "complete") {
      console.log("\nDemo data is already complete, so nothing was changed.");
      console.log("For a fresh demo database: reset the demo Neon branch, then run the seed again.");
      await runReconciliation();
      return;
    }
    if (progress === "partial") {
      console.log("\nFound incomplete demo data from an earlier run that stopped. Finishing it now.");
    }
  }

  // In demo mode, S1-S5 and the four original accounts are only CREATED if missing,
  // never updated, so a retry after an interrupted run cannot change them.
  // (Normal development runs keep the original Sprint 1 behaviour.)
  const preserveCoreRecords = withDemoHistory;

  // ==============================================
  // 3. REUSE FOUR EXISTING DEMO ACCOUNTS
  // ==============================================

  const users = [
    {
      id: ids.operator,
      fullName: "WattPay Demo Operator",
      email: "operator@wattpay.local",
      role: "OPERATOR" as const,
    },
    {
      id: ids.reader,
      fullName: "WattPay Demo Reader",
      email: "reader@wattpay.local",
      role: "METER_READER" as const,
    },
    {
      id: ids.collector,
      fullName: "WattPay Demo Collector",
      email: "collector@wattpay.local",
      role: "PAYMENT_COLLECTOR" as const,
    },
    {
      id: ids.subscriberUser,
      fullName: "Subscriber S2",
      email: "s2@wattpay.local",
      role: "SUBSCRIBER" as const,
    },
  ];

  for (const user of users) {
    await prisma.user.upsert({
      where: { id: user.id },
      // Demo mode never overwrites existing core records (create only if missing)
      update: preserveCoreRecords ? {} : { passwordHash },
      create: {
        ...user,
        passwordHash,
        isActive: true,
      },
    });
  }

  // ==============================================
  // 4. CREATE TWO BUILDINGS
  // ==============================================

  await prisma.building.upsert({
    where: { id: ids.buildingA },
    update: {},
    create: {
      id: ids.buildingA,
      name: "Building Al-Nour",
      address: "Demo Address A - Lebanon",
      description: "Synthetic WattPay demo building for Route A",
    },
  });

  await prisma.building.upsert({
    where: { id: ids.buildingB },
    update: {},
    create: {
      id: ids.buildingB,
      name: "Building Al-Majd",
      address: "Demo Address B - Lebanon",
      description: "Synthetic WattPay demo building for Route B",
    },
  });

  // ==============================================
  // 5. CREATE TWO COLLECTION ROUTES
  // ==============================================

  await prisma.collectionRoute.upsert({
    where: { id: ids.routeA },
    update: {},
    create: {
      id: ids.routeA,
      name: "Route A",
      description: "Building Al-Nour demo route",
      isActive: true,
    },
  });

  await prisma.collectionRoute.upsert({
    where: { id: ids.routeB },
    update: {},
    create: {
      id: ids.routeB,
      name: "Route B",
      description: "Building Al-Majd demo route",
      isActive: true,
    },
  });

  // ==============================================
  // 6. ASSIGN READER AND COLLECTOR TO BOTH ROUTES
  // ==============================================

  const assignments = [
    {
      id: ids.assignments[0],
      userId: ids.reader,
      routeId: ids.routeA,
    },
    {
      id: ids.assignments[1],
      userId: ids.collector,
      routeId: ids.routeA,
    },
    {
      id: ids.assignments[2],
      userId: ids.reader,
      routeId: ids.routeB,
    },
    {
      id: ids.assignments[3],
      userId: ids.collector,
      routeId: ids.routeB,
    },
  ];

  for (const assignment of assignments) {
    await prisma.userRouteAssignment.upsert({
      where: {
        userId_routeId: {
          userId: assignment.userId,
          routeId: assignment.routeId,
        },
      },
      update: preserveCoreRecords ? {} : { isActive: true },
      create: {
        ...assignment,
        isActive: true,
      },
    });
  }

  // ==============================================
  // 7. CREATE FOUR ACTIVE SUBSCRIBERS AND ONE
  //    INACTIVE HISTORICAL SUBSCRIBER
  // ==============================================

  const subscriberData = [
    {
      name: "Subscriber S1",
      phone: "+96170000001",
      amperage: "10.00",
      previous: "1200.000",
      buildingId: ids.buildingA,
      routeId: ids.routeA,
      active: true,
    },
    {
      name: "Subscriber S2",
      phone: "+96170000002",
      amperage: "5.00",
      previous: "2000.000",
      buildingId: ids.buildingA,
      routeId: ids.routeA,
      active: true,
    },
    {
      name: "Subscriber S3",
      phone: "+96170000003",
      amperage: "10.00",
      previous: "500.000",
      buildingId: ids.buildingB,
      routeId: ids.routeB,
      active: true,
    },
    {
      name: "Subscriber S4",
      phone: "+96170000004",
      amperage: "5.00",
      previous: "3100.000",
      buildingId: ids.buildingB,
      routeId: ids.routeB,
      active: true,
    },
    {
      name: "Subscriber S5",
      phone: "+96170000005",
      amperage: "5.00",
      previous: "900.000",
      buildingId: ids.buildingA,
      routeId: ids.routeA,
      active: false,
    },
  ];

  const october = new Date("2026-10-01T00:00:00.000Z");

  for (let i = 0; i < subscriberData.length; i++) {
    const data = subscriberData[i];

    const subscriberId = ids.subscribers[i];
    const subscriptionId = ids.subscriptions[i];
    const readingId = ids.readings[i];

    // Only S2 has a subscriber portal login.
    const userId = i === 1 ? ids.subscriberUser : null;

    await prisma.subscriber.upsert({
      where: { id: subscriberId },
      update: preserveCoreRecords
        ? {}
        : {
            fullName: data.name,
            phoneNumber: data.phone,
            address: `Unit ${i + 1}, ${data.buildingId === ids.buildingA ? "Building Al-Nour" : "Building Al-Majd"}`,
            buildingId: data.buildingId,
            routeId: data.routeId,
            userId,
            isActive: data.active,
          },
      create: {
        id: subscriberId,
        fullName: data.name,
        phoneNumber: data.phone,
        address: `Unit ${i + 1}, ${data.buildingId === ids.buildingA ? "Building Al-Nour" : "Building Al-Majd"}`,
        buildingId: data.buildingId,
        routeId: data.routeId,
        userId,
        isActive: data.active,
      },
    });

    await prisma.subscription.upsert({
      where: { id: subscriptionId },
      update: preserveCoreRecords
        ? {}
        : {
            subscriberId,
            amperage: data.amperage,
            status: data.active ? "ACTIVE" : "INACTIVE",
          },
      create: {
        id: subscriptionId,
        subscriberId,
        amperage: data.amperage,
        startDate: new Date("2026-01-01T00:00:00.000Z"),
        status: data.active ? "ACTIVE" : "INACTIVE",
      },
    });

    // Keep the existing October baseline reading.
    await prisma.meterReading.upsert({
      where: { id: readingId },
      update: {},
      create: {
        id: readingId,
        subscriptionId,
        billingMonth: october,
        previousReadingValue: null,
        submittedValue: data.previous,
        approvedValue: data.previous,
        consumptionKwh: null,
        status: "BASELINE",
        submittedByUserId: ids.operator,
      },
    });
  }

  // ==============================================
  // 8. CREATE NOVEMBER TARIFFS
  // ==============================================

  const november = new Date("2026-11-01T00:00:00.000Z");

  await prisma.tariff.upsert({
    where: { id: ids.tariff },
    update: {},
    create: {
      id: ids.tariff,
      name: "Standard November 2026",
      billingMonth: november,
      ratePerKwh: "0.4500",
      fixedFee: "10.00",
      currency: "USD",
      amperage: "5.00",
      isActive: true,
      createdByUserId: ids.operator,
    },
  });

  await prisma.tariff.upsert({
    where: { id: ids.tariff10A },
    update: {},
    create: {
      id: ids.tariff10A,
      name: "10A November 2026",
      billingMonth: november,
      ratePerKwh: "0.5000",
      fixedFee: "15.00",
      currency: "USD",
      amperage: "10.00",
      isActive: true,
      createdByUserId: ids.operator,
    },
  });

  // ==============================================
  // 9. SUMMARY
  // ==============================================

  console.log("\nWattPay development seed completed!");

  console.log("Demo accounts: 4 (existing accounts reused)");
  console.log("Buildings: 2");
  console.log("Collection routes: 2");
  console.log("Reader assignments: 2");
  console.log("Collector assignments: 2");
  console.log("Active subscribers: 4");
  console.log("Inactive subscribers: 1");
  console.log("Subscriber portal accounts: 1");
  console.log("Subscriptions: 4 active, 1 inactive");
  console.log("October baseline readings: 5");
  console.log("November tariffs: 2");

  // ==============================================
  // 10. DEMO HISTORY (only on the demo database)
  // ==============================================

  if (withDemoHistory) {
    await seedDemoHistory();
  } else {
    console.log("\nNo bills or payments were created.");
    console.log("Demo history skipped (it only runs with ALLOW_DEMO_SEED=true on the demo database).");
  }
}

// ================================================
// DEMO HISTORY: SAFETY CHECKS
// ================================================

// Neon gives every branch its own address ("ep-...").
// The pooled link has "-pooler" in it, so we remove that to compare both links.
function normalizeHost(host: string): string {
  return host.trim().toLowerCase().replace("-pooler.", ".");
}

type DatabaseTarget = { host: string; database: string };

// Reads the host AND the database name (the part after the last "/") of a link.
function targetOf(name: "DIRECT_URL" | "DATABASE_URL"): DatabaseTarget {
  const url = process.env[name];
  if (!url) {
    throw new Error(`${name} is missing.`);
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${name} is not a valid database link.`);
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!database) {
    throw new Error(`${name} has no database name.`);
  }
  return { host: normalizeHost(parsed.hostname), database };
}

// Check 1 + 2: the flag is on, both links point to the demo host,
// and both links use the SAME database name.
// (The seed writes with DIRECT_URL; the real services write with DATABASE_URL.)
function assertDemoDatabaseUrls(): void {
  const expected = process.env.DEMO_DATABASE_HOST;
  if (!expected) {
    throw new Error(
      "Refusing to seed demo history: DEMO_DATABASE_HOST is missing in .env.",
    );
  }

  const demoHost = normalizeHost(expected);
  const direct = targetOf("DIRECT_URL");
  const pooled = targetOf("DATABASE_URL");

  for (const [name, target] of [["DIRECT_URL", direct], ["DATABASE_URL", pooled]] as const) {
    if (target.host !== demoHost) {
      throw new Error(
        `Refusing to seed demo history: ${name} does not point to the demo database (DEMO_DATABASE_HOST).`,
      );
    }
  }

  if (direct.database !== pooled.database) {
    throw new Error(
      "Refusing to seed demo history: DIRECT_URL and DATABASE_URL use different database names.",
    );
  }

  getDemoAccountPassword(); // fail early if DEMO_PASSWORD is missing
}

// Check 2b: ask BOTH live connections which database they are really in.
// The seed's client and the app client used by the real services must agree,
// and must match the database name in the links. Read-only.
async function assertSameLiveDatabase(): Promise<void> {
  const expectedDatabase = targetOf("DIRECT_URL").database;
  const [seedSide] = await prisma.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
  const [appSide] = await appPrisma.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;

  if (seedSide?.database !== expectedDatabase || appSide?.database !== expectedDatabase) {
    throw new Error(
      "Refusing to seed demo history: the seed and the app services are not connected to the same demo database.",
    );
  }
}

// Check 3: a database with real people in it is never touched.
// Sprint 1 accounts use @wattpay.local and the demo accounts use @wattpay.test.
async function assertOnlyDemoUsers(): Promise<void> {
  const otherUsers = await prisma.user.count({
    where: {
      NOT: {
        OR: [{ email: { endsWith: "@wattpay.local" } }, { email: { endsWith: "@wattpay.test" } }],
      },
    },
  });

  if (otherUsers > 0) {
    throw new Error(
      `Refusing to seed demo history: this database has ${otherUsers} user(s) without a @wattpay.local or @wattpay.test email, so it may contain real data.`,
    );
  }

  // Subscribers do not always have a login, so the email check above cannot see them.
  // Only S1-S5 and the seed's own demo subscribers may exist in the demo database.
  const knownSubscriberIds = [
    ...ids.subscribers,
    ...buildDemoSubscribers().map((sub) => sub.subscriberId),
  ];
  const otherSubscribers = await prisma.subscriber.count({
    where: { id: { notIn: knownSubscriberIds } },
  });

  if (otherSubscribers > 0) {
    throw new Error(
      `Refusing to seed demo history: this database has ${otherSubscribers} subscriber(s) that are not S1-S5 or demo subscribers ` +
        "(with or without a login), so it may contain real data. Reset the demo branch first.",
    );
  }
}

// The four demo accounts (guide section 12) use their own password, never committed.
function getDemoAccountPassword(): string {
  const password = process.env.DEMO_PASSWORD;
  if (!password || password.length < 12) {
    throw new Error("DEMO_PASSWORD must contain at least 12 characters.");
  }
  return password;
}

// ================================================
// DEMO HISTORY: SETTINGS
// ================================================

const DEMO_SUBSCRIBER_COUNT = 55; // + S1-S5 = 60 subscribers. Stretch goal: about 300.
const BASELINE_MONTH = "2026-08-01"; // starting meter values, never billed
const HISTORY_MONTHS = ["2026-09-01", "2026-10-01", "2026-11-01"]; // billed + paid
const CURRENT_MONTH = "2026-12-01"; // readings only, billed live in the demo
const READING_MONTHS = [BASELINE_MONTH, ...HISTORY_MONTHS, CURRENT_MONTH];
const SUBSCRIPTION_END = new Date("2026-10-31T00:00:00.000Z");
const DEMO_PORTAL_SUBSCRIBER_INDEX = 4; // the subscriber linked to demo.subscriber

// Demo accounts (guide section 12)
const demoAccounts = [
  { id: ids.demoOperator, fullName: "Demo Operator", email: "demo.operator@wattpay.test", role: "OPERATOR" as const },
  { id: ids.demoReader, fullName: "Demo Meter Reader", email: "demo.reader@wattpay.test", role: "METER_READER" as const },
  { id: ids.demoCollector, fullName: "Demo Collector", email: "demo.collector@wattpay.test", role: "PAYMENT_COLLECTOR" as const },
  { id: ids.demoSubscriber, fullName: "Demo Subscriber", email: "demo.subscriber@wattpay.test", role: "SUBSCRIBER" as const },
];

// The real payment service needs a signed-in collector assigned to the bill's route.
// demo.collector has Routes A and C only (so route scope is visible in the demo);
// Route B bills are paid by the Sprint 1 collector, who already has Routes A and B.
const demoCollectorUser: SessionUser = {
  id: ids.demoCollector,
  role: "PAYMENT_COLLECTOR",
  fullName: "Demo Collector",
};
const sprint1CollectorUser: SessionUser = {
  id: ids.collector,
  role: "PAYMENT_COLLECTOR",
  fullName: "WattPay Demo Collector",
};

const FIRST_NAMES = ["Ali", "Maya", "Hassan", "Rana", "Karim", "Nour", "Omar", "Lina", "Fadi", "Sara", "Ziad", "Hiba"];
const LAST_NAMES = ["Haddad", "Khoury", "Saleh", "Mansour", "Nassar", "Farah", "Aoun", "Chahine", "Daher", "Jaber", "Rahal"];

// New tariffs (November already exists above and is NOT changed).
// The rate changes every month, so bills of different months show different rates.
const DEMO_TARIFFS = [
  { id: "61000000-0000-4000-8000-000000000001", month: "2026-09-01", label: "September 2026", amperage: "5.00", rate: "0.4200", fee: "10.00" },
  { id: "61000000-0000-4000-8000-000000000002", month: "2026-09-01", label: "September 2026", amperage: "10.00", rate: "0.4800", fee: "15.00" },
  { id: "61000000-0000-4000-8000-000000000003", month: "2026-10-01", label: "October 2026", amperage: "5.00", rate: "0.4400", fee: "10.00" },
  { id: "61000000-0000-4000-8000-000000000004", month: "2026-10-01", label: "October 2026", amperage: "10.00", rate: "0.4900", fee: "15.00" },
  { id: "61000000-0000-4000-8000-000000000005", month: "2026-12-01", label: "December 2026", amperage: "5.00", rate: "0.4600", fee: "10.00" },
  { id: "61000000-0000-4000-8000-000000000006", month: "2026-12-01", label: "December 2026", amperage: "10.00", rate: "0.5200", fee: "15.00" },
];

// ================================================
// DEMO HISTORY: SMALL HELPERS
// ================================================

function monthDate(month: string): Date {
  return new Date(`${month}T00:00:00.000Z`);
}

// Fixed IDs, so the data is the same every time and easy to recognise.
function demoId(prefix: string, n: number): string {
  return `${prefix}-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

function readingId(subscriberIndex: number, monthIndex: number): string {
  return demoId(`51${monthIndex}00000`, subscriberIndex + 1);
}

type DemoSubscriber = {
  index: number;
  subscriberId: string;
  subscriptionId: string;
  fullName: string;
  phone: string;
  amperage: "5.00" | "10.00";
  buildingId: string;
  buildingName: string;
  routeId: string;
  ended: boolean; // ENDED after October: billed for Sep + Oct only
  joinedInDecember: boolean; // new subscriber with no bill yet (empty states)
};

// Subscribers take turns between the 3 routes (A, B, C, A, B, C...),
// so the split stays even whatever DEMO_SUBSCRIBER_COUNT is.
const DEMO_ROUTES = [
  { buildingId: ids.buildingA, buildingName: "Building Al-Nour", routeId: ids.routeA },
  { buildingId: ids.buildingB, buildingName: "Building Al-Majd", routeId: ids.routeB },
  { buildingId: ids.buildingC, buildingName: "Building Al-Salam", routeId: ids.routeC },
];

function buildDemoSubscribers(): DemoSubscriber[] {
  const list: DemoSubscriber[] = [];

  for (let i = 0; i < DEMO_SUBSCRIBER_COUNT; i++) {
    const onRoute = DEMO_ROUTES[i % DEMO_ROUTES.length];

    list.push({
      index: i,
      subscriberId: demoId("31000000", i + 1),
      subscriptionId: demoId("41000000", i + 1),
      fullName: `${FIRST_NAMES[i % FIRST_NAMES.length]} ${LAST_NAMES[(i * 5) % LAST_NAMES.length]}`,
      phone: `+9617101${String(i + 1).padStart(4, "0")}`,
      amperage: i % 3 === 0 ? "10.00" : "5.00",
      ended: i % 25 === 12, // about 1 in 25 subscriptions ended after October
      joinedInDecember: i % 25 === 20, // about 1 in 25 joined this month
      ...onRoute,
    });
  }

  return list;
}

// Believable monthly kWh: 10A homes use more than 5A homes.
function monthlyConsumption(subscriberIndex: number, monthIndex: number, amperage: string): Prisma.Decimal {
  const base = amperage === "10.00" ? 180 : 95;
  const spread = (subscriberIndex * 37 + monthIndex * 53) % 60;
  const tenths = (subscriberIndex * 7 + monthIndex * 3) % 10;
  return new Prisma.Decimal(`${base + spread}.${tenths}`);
}

// FULL = one payment for everything; SPLIT = two payments that complete the bill;
// PARTIAL = one partial payment; TWO_PARTIALS = two partial payments, still not complete.
type PaymentPlan = "FULL" | "SPLIT" | "PARTIAL" | "TWO_PARTIALS" | "UNPAID";

// Older months are mostly paid; November (most recent) has the most unpaid bills.
function paymentPlan(subscriberIndex: number, historyIndex: number): PaymentPlan {
  const slot = (subscriberIndex * 7 + historyIndex * 3) % 10;
  if (historyIndex === 0) return slot < 7 ? "FULL" : slot === 7 ? "SPLIT" : slot === 8 ? "PARTIAL" : "UNPAID";
  if (historyIndex === 1) {
    return slot < 6 ? "FULL" : slot === 6 ? "SPLIT" : slot === 7 ? "TWO_PARTIALS" : slot === 8 ? "PARTIAL" : "UNPAID";
  }
  return slot < 4 ? "FULL" : slot === 4 ? "TWO_PARTIALS" : slot === 5 ? "PARTIAL" : "UNPAID";
}

// The dashboard counts "collected" by paymentDate, so a bill is paid in its own
// billing month (day 5-18, the second payment 7 days later).
// This way each month's dashboard shows its own collections, and nothing is in the future.
function paymentDateFor(month: string, subscriberIndex: number, extraDays = 0): Date {
  const start = monthDate(month);
  const day = 5 + ((subscriberIndex * 5) % 14) + extraDays;
  return new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), day, 10, 0, 0));
}

// ================================================
// DEMO HISTORY: MAIN PART
// ================================================

async function seedDemoHistory(): Promise<void> {
  console.log("\nSeeding demo history...");

  // ---- 1. The four demo accounts (section 12) ----
  const demoPasswordHash = await bcrypt.hash(getDemoAccountPassword(), 12);
  for (const account of demoAccounts) {
    await prisma.user.upsert({
      where: { id: account.id },
      update: {},
      create: { ...account, passwordHash: demoPasswordHash, isActive: true },
    });
  }

  // ---- 2. Third building and Route C ----
  await prisma.building.upsert({
    where: { id: ids.buildingC },
    update: {},
    create: {
      id: ids.buildingC,
      name: "Building Al-Salam",
      address: "Demo Address C - Lebanon",
      description: "Synthetic WattPay demo building for Route C",
    },
  });

  await prisma.collectionRoute.upsert({
    where: { id: ids.routeC },
    update: {},
    create: {
      id: ids.routeC,
      name: "Route C",
      description: "Building Al-Salam demo route",
      isActive: true,
    },
  });

  // ---- 3. Route assignments ----
  // demo.reader reads every route; demo.collector has A and C but NOT B (scope is visible).
  // The Sprint 1 accounts keep exactly their Sprint 1 assignments.
  const demoAssignments = [
    { id: ids.demoAssignments[0], userId: ids.demoReader, routeId: ids.routeA },
    { id: ids.demoAssignments[1], userId: ids.demoReader, routeId: ids.routeB },
    { id: ids.demoAssignments[2], userId: ids.demoReader, routeId: ids.routeC },
    { id: ids.demoAssignments[3], userId: ids.demoCollector, routeId: ids.routeA },
    { id: ids.demoAssignments[4], userId: ids.demoCollector, routeId: ids.routeC },
  ];
  for (const assignment of demoAssignments) {
    await prisma.userRouteAssignment.upsert({
      where: { userId_routeId: { userId: assignment.userId, routeId: assignment.routeId } },
      update: {},
      create: { ...assignment, isActive: true },
    });
  }

  // ---- 4. Tariffs for September, October and December ----
  // If a tariff for that month + amperage already exists (e.g. made in the app), keep it.
  for (const tariff of DEMO_TARIFFS) {
    const existing = await prisma.tariff.findFirst({
      where: { billingMonth: monthDate(tariff.month), amperage: tariff.amperage },
      select: { id: true, isActive: true },
    });
    if (existing) {
      if (!existing.isActive) {
        throw new Error(
          `Stopped: the ${tariff.amperage}A tariff for ${tariff.label} already exists but is inactive, ` +
            "so billing would skip it. Activate it in the app or reset the demo branch.",
        );
      }
      continue;
    }

    await prisma.tariff.create({
      data: {
        id: tariff.id,
        name: `${tariff.amperage === "5.00" ? "Standard" : "10A"} ${tariff.label}`,
        billingMonth: monthDate(tariff.month),
        ratePerKwh: tariff.rate,
        fixedFee: tariff.fee,
        currency: "USD",
        amperage: tariff.amperage,
        isActive: true,
        createdByUserId: ids.demoOperator,
      },
    });
  }

  await assertActiveHistoryTariffs(); // includes the November tariffs from the first part

  // ---- 5. Subscribers, subscriptions and readings ----
  const demoSubscribers = buildDemoSubscribers();
  const counts = { accepted: 0, resolved: 0, flagged: 0, notReadYet: 0 };

  for (const sub of demoSubscribers) {
    await prisma.subscriber.upsert({
      where: { id: sub.subscriberId },
      update: {},
      create: {
        id: sub.subscriberId,
        fullName: sub.fullName,
        phoneNumber: sub.phone,
        address: `Apartment ${1 + (sub.index % 6)}${String.fromCharCode(65 + (sub.index % 4))}, ${sub.buildingName}`,
        buildingId: sub.buildingId,
        routeId: sub.routeId,
        userId: sub.index === DEMO_PORTAL_SUBSCRIBER_INDEX ? ids.demoSubscriber : null,
        isActive: !sub.ended,
      },
    });

    await prisma.subscription.upsert({
      where: { id: sub.subscriptionId },
      update: {},
      create: {
        id: sub.subscriptionId,
        subscriberId: sub.subscriberId,
        amperage: sub.amperage,
        startDate: monthDate(sub.joinedInDecember ? CURRENT_MONTH : BASELINE_MONTH),
        endDate: sub.ended ? SUBSCRIPTION_END : null,
        status: sub.ended ? "ENDED" : "ACTIVE",
      },
    });

    // Meter values only go up: each month adds that month's consumption.
    let meterValue = new Prisma.Decimal(1000 + sub.index * 137);

    // New subscriber: only a December starting value, so they have no bill yet.
    if (sub.joinedInDecember) {
      await prisma.meterReading.upsert({
        where: { id: readingId(sub.index, READING_MONTHS.length - 1) },
        update: {},
        create: {
          id: readingId(sub.index, READING_MONTHS.length - 1),
          subscriptionId: sub.subscriptionId,
          billingMonth: monthDate(CURRENT_MONTH),
          previousReadingValue: null,
          submittedValue: meterValue,
          approvedValue: meterValue,
          consumptionKwh: null,
          status: "BASELINE",
          submittedByUserId: ids.demoReader,
        },
      });
      continue;
    }

    // August: the starting value (BASELINE readings are never billed)
    await prisma.meterReading.upsert({
      where: { id: readingId(sub.index, 0) },
      update: {},
      create: {
        id: readingId(sub.index, 0),
        subscriptionId: sub.subscriptionId,
        billingMonth: monthDate(BASELINE_MONTH),
        previousReadingValue: null,
        submittedValue: meterValue,
        approvedValue: meterValue,
        consumptionKwh: null,
        status: "BASELINE",
        submittedByUserId: ids.demoReader,
      },
    });

    // September to December
    for (let m = 1; m < READING_MONTHS.length; m++) {
      const month = READING_MONTHS[m];

      // Ended subscriptions stop after October
      if (sub.ended && monthDate(month) > SUBSCRIPTION_END) break;

      const consumption = monthlyConsumption(sub.index, m, sub.amperage);
      const nextValue = meterValue.plus(consumption);

      if (month === CURRENT_MONTH) {
        // December: 6 in 10 accepted, 1 resolved, 1 flagged (unresolved), 2 not read yet
        const slot = sub.index % 10;

        if (slot >= 8) {
          counts.notReadYet += 1;
          continue;
        }

        if (slot === 7) {
          // Unresolved flag: excluded from billing until the Operator reviews it
          await prisma.meterReading.upsert({
            where: { id: readingId(sub.index, m) },
            update: {},
            create: {
              id: readingId(sub.index, m),
              subscriptionId: sub.subscriptionId,
              billingMonth: monthDate(month),
              previousReadingValue: meterValue,
              submittedValue: meterValue.plus(consumption.mul(4)),
              approvedValue: null,
              consumptionKwh: null,
              status: "FLAGGED",
              flagReason: "Consumption is much higher than usual. Please re-check the meter.",
              submittedByUserId: ids.demoReader,
            },
          });
          counts.flagged += 1;
          continue;
        }

        if (slot === 6) {
          // Resolved flag: the typed value was too low, the Operator kept both values
          await prisma.meterReading.upsert({
            where: { id: readingId(sub.index, m) },
            update: {},
            create: {
              id: readingId(sub.index, m),
              subscriptionId: sub.subscriptionId,
              billingMonth: monthDate(month),
              previousReadingValue: meterValue,
              submittedValue: meterValue.minus(50),
              approvedValue: nextValue,
              consumptionKwh: consumption,
              status: "RESOLVED",
              flagReason: "Reading is lower than the previous reading.",
              reviewedByUserId: ids.demoOperator,
              reviewedAt: new Date(Date.UTC(2026, 11, 3 + (sub.index % 3), 11, 0, 0)),
              reviewNote: "Meter re-checked on site; corrected reading confirmed.",
              submittedByUserId: ids.demoReader,
            },
          });
          counts.resolved += 1;
          meterValue = nextValue;
          continue;
        }
      }

      await prisma.meterReading.upsert({
        where: { id: readingId(sub.index, m) },
        update: {},
        create: {
          id: readingId(sub.index, m),
          subscriptionId: sub.subscriptionId,
          billingMonth: monthDate(month),
          previousReadingValue: meterValue,
          submittedValue: nextValue,
          approvedValue: nextValue,
          consumptionKwh: consumption,
          status: "ACCEPTED",
          submittedByUserId: ids.demoReader,
        },
      });
      if (month === CURRENT_MONTH) counts.accepted += 1;
      meterValue = nextValue;
    }
  }

  console.log(`Demo accounts: ${demoAccounts.length} (@wattpay.test)`);
  console.log(`Demo subscribers: ${demoSubscribers.length} (60 with S1-S5) on Routes A, B and C`);
  console.log(
    `December readings: ${counts.accepted} accepted, ${counts.resolved} resolved, ${counts.flagged} flagged, ${counts.notReadYet} not read yet`,
  );

  // ---- 6. Bills (REAL billing service) and payments (REAL payment service) ----
  const subscriberByIdOfSubscription = new Map(demoSubscribers.map((sub) => [sub.subscriptionId, sub]));
  const demoSubscriptionIds = demoSubscribers.map((sub) => sub.subscriptionId);
  let paymentsCreated = 0;

  for (let h = 0; h < HISTORY_MONTHS.length; h++) {
    const month = HISTORY_MONTHS[h];

    await assertOnlyDemoReadingsToBill(); // checked again right before billing

    const summary = await generateMonthlyBills(month, ids.demoOperator);
    console.log(
      `Bills ${month}: ${summary.created.length} created, ${summary.alreadyBilled.length} already billed, ${summary.skipped.length} skipped ${describeSkips(summary.skipped)}`,
    );

    // The expected demo bills must really exist before we go on
    const demoBillCount = await prisma.bill.count({
      where: { billingMonth: monthDate(month), subscriptionId: { in: demoSubscriptionIds } },
    });
    if (demoBillCount !== expectedDemoBills(month)) {
      throw new Error(
        `Expected ${expectedDemoBills(month)} demo bills for ${month} but found ${demoBillCount}. ` +
          "Check the skipped reasons above. Running the seed again finishes the missing parts.",
      );
    }

    const bills = await prisma.bill.findMany({
      where: { billingMonth: monthDate(month), subscriptionId: { in: demoSubscriptionIds } },
      select: { id: true, subscriptionId: true, totalAmount: true },
    });

    for (const bill of bills) {
      const sub = subscriberByIdOfSubscription.get(bill.subscriptionId);
      if (!sub) continue;

      const plan = paymentPlan(sub.index, h);
      if (plan === "UNPAID") continue;

      const collector = sub.routeId === ids.routeB ? sprint1CollectorUser : demoCollectorUser;
      const total = new Prisma.Decimal(bill.totalAmount);
      const half = total.div(2).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
      const third = total.div(3).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);

      const amounts =
        plan === "FULL" ? [total]
        : plan === "SPLIT" ? [half, total.minus(half)]
        : plan === "PARTIAL" ? [half]
        : [third, third]; // TWO_PARTIALS

      for (let p = 0; p < amounts.length; p++) {
        await payBill(
          collector,
          bill.id,
          amounts[p],
          `demo-seed-${bill.id}-${p + 1}`,
          paymentDateFor(month, sub.index, p * 7),
        );
        paymentsCreated += 1;
      }
    }
  }

  console.log(`Payments: ${paymentsCreated} recorded with receipts (already-recorded ones are replayed, never doubled)`);
  console.log("December: readings only (no bills), ready to generate live in the demo.");
  console.log("\nWattPay demo history completed!");

  await runReconciliation();
}

// generateMonthlyBills bills EVERY accepted/resolved reading of a month, not only the
// demo subscribers. So before billing, make sure no OTHER subscription (S1-S5 or anything
// created in the app) has a billable reading that is not billed yet in the history months.
// If one exists, stop instead of billing it. Read-only.
async function assertOnlyDemoReadingsToBill(): Promise<void> {
  const demoSubscriptionIds = buildDemoSubscribers().map((sub) => sub.subscriptionId);

  for (const month of HISTORY_MONTHS) {
    const otherReadings = await prisma.meterReading.findMany({
      where: {
        billingMonth: monthDate(month),
        status: { in: ["ACCEPTED", "RESOLVED"] },
        subscriptionId: { notIn: demoSubscriptionIds },
      },
      select: { id: true },
    });
    if (otherReadings.length === 0) continue;

    const billed = await prisma.bill.count({
      where: { meterReadingId: { in: otherReadings.map((reading) => reading.id) } },
    });

    if (billed < otherReadings.length) {
      throw new Error(
        `Stopped before billing ${month}: ${otherReadings.length - billed} accepted reading(s) of ` +
          "subscriptions that are not demo subscribers (for example S1-S5) are not billed yet. " +
          "The demo seed only bills its own demo subscribers, so nothing was billed.",
      );
    }
  }
}

// How many bills a finished run must have for the demo subscribers in one history month
function expectedDemoBills(month: string): number {
  return buildDemoSubscribers().filter(
    (sub) => !sub.joinedInDecember && !(sub.ended && monthDate(month) > SUBSCRIPTION_END),
  ).length;
}

// Billing only uses ACTIVE tariffs: every history month needs an active 5A and 10A tariff
async function assertActiveHistoryTariffs(): Promise<void> {
  for (const month of HISTORY_MONTHS) {
    for (const amperage of ["5.00", "10.00"]) {
      const active = await prisma.tariff.findFirst({
        where: { billingMonth: monthDate(month), amperage, isActive: true },
        select: { id: true },
      });
      if (!active) {
        throw new Error(
          `Stopped before billing: there is no ACTIVE ${amperage}A tariff for ${month}, ` +
            "so those bills would be skipped. Activate it in the app or reset the demo branch.",
        );
      }
    }
  }
}

// "none" = no demo data yet, "complete" = every expected piece exists,
// "partial" = an earlier run stopped halfway (the next run finishes it).
async function demoSeedProgress(): Promise<"none" | "partial" | "complete"> {
  const demoSubscribers = buildDemoSubscribers();
  const subscriptionIds = demoSubscribers.map((sub) => sub.subscriptionId);

  const [accounts, subscribers, bills] = await Promise.all([
    prisma.user.count({ where: { id: { in: demoAccounts.map((account) => account.id) } } }),
    prisma.subscriber.count({ where: { id: { in: demoSubscribers.map((sub) => sub.subscriberId) } } }),
    prisma.bill.findMany({
      where: {
        subscriptionId: { in: subscriptionIds },
        billingMonth: { in: HISTORY_MONTHS.map(monthDate) },
      },
      select: { id: true, subscriptionId: true, billingMonth: true },
    }),
  ]);

  if (accounts === 0 && subscribers === 0) return "none";

  // What a finished run leaves behind: one bill per billable month, and the planned payments
  let expectedBills = 0;
  let expectedPayments = 0;
  for (const sub of demoSubscribers) {
    if (sub.joinedInDecember) continue;
    HISTORY_MONTHS.forEach((month, h) => {
      if (sub.ended && monthDate(month) > SUBSCRIPTION_END) return;
      expectedBills += 1;
      const plan = paymentPlan(sub.index, h);
      expectedPayments += plan === "FULL" || plan === "PARTIAL" ? 1 : plan === "UNPAID" ? 0 : 2;
    });
  }

  const payments = await prisma.payment.count({
    where: { billId: { in: bills.map((bill) => bill.id) }, idempotencyKey: { startsWith: "demo-seed-" } },
  });

  const complete =
    accounts === demoAccounts.length &&
    subscribers === demoSubscribers.length &&
    bills.length === expectedBills &&
    payments === expectedPayments;

  return complete ? "complete" : "partial";
}

async function payBill(
  collector: SessionUser,
  billId: string,
  amount: Prisma.Decimal,
  idempotencyKey: string,
  paidAt: Date,
): Promise<void> {
  await recordPayment(
    collector,
    { billId, amount: amount.toFixed(2), idempotencyKey, notes: "Demo seed payment" },
    { now: () => paidAt }, // gives the payment its date inside the billing month
  );
}

function describeSkips(skipped: { reason: string }[]): string {
  if (skipped.length === 0) return "";
  const byReason = new Map<string, number>();
  for (const item of skipped) {
    byReason.set(item.reason, (byReason.get(item.reason) ?? 0) + 1);
  }
  return `(${[...byReason].map(([reason, count]) => `${reason}: ${count}`).join(", ")})`;
}

// ================================================
// RECONCILIATION CHECK (task 2.2)
// ================================================
// Recounts every bill and payment straight from the database and compares the
// result with the REAL dashboard service. Read-only: it never changes data.
// It also checks each bill on its own (balance, status, snapshots, money maths,
// original rate) and that every receipt number is unique.

type MoneyByCurrency = Map<string, Prisma.Decimal>;

function addMoney(totals: MoneyByCurrency, currency: string, amount: Prisma.Decimal): void {
  totals.set(currency, (totals.get(currency) ?? new Prisma.Decimal(0)).plus(amount));
}

// Turns the totals into "USD 123.45" text so they compare the same way as the dashboard
function moneyText(totals: MoneyByCurrency): string {
  return [...totals]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([currency, amount]) => `${currency} ${amount.toFixed(2, Prisma.Decimal.ROUND_HALF_UP)}`)
    .join(", ");
}

function dashboardMoneyText(amounts: { currency: string; amount: string }[]): string {
  return [...amounts]
    .sort((a, b) => a.currency.localeCompare(b.currency))
    .map((item) => `${item.currency} ${item.amount}`)
    .join(", ");
}

async function runReconciliation(): Promise<void> {
  console.log("\nReconciliation check:");
  const operator = { id: ids.operator, role: "OPERATOR" as Role };
  const mismatches: string[] = [];
  let tariffChangedLater = 0;
  const demoSubscriptionIds = buildDemoSubscribers().map((sub) => sub.subscriptionId);

  // Every payment must have its own receipt number
  const receipts = await prisma.payment.findMany({ select: { receiptNumber: true } });
  const seenReceipts = new Set<string>();
  for (const { receiptNumber } of receipts) {
    if (!receiptNumber) mismatches.push("a payment has no receipt number");
    else if (seenReceipts.has(receiptNumber)) mismatches.push(`receipt number ${receiptNumber} is used twice`);
    else seenReceipts.add(receiptNumber);
  }

  for (const month of [...HISTORY_MONTHS, CURRENT_MONTH]) {
    const start = monthDate(month);
    const end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
    const range = { gte: start, lt: end };

    // ---- 1. Our own count, straight from the database ----
    const bills = await prisma.bill.findMany({
      where: { billingMonth: range },
      select: {
        id: true,
        status: true,
        currency: true,
        totalAmount: true,
        amperageSnapshot: true,
        previousReadingSnapshot: true,
        currentReadingSnapshot: true,
        energyCharge: true,
        fixedFee: true,
        consumptionKwh: true,
        ratePerKwh: true,
        tariff: { select: { ratePerKwh: true, fixedFee: true } }, // only for the info line
        meterReading: { select: { status: true } },
        payments: { select: { amount: true, currency: true } },
      },
    });

    // The expected demo bills must exist (otherwise "0 mismatches" would mean nothing)
    if (HISTORY_MONTHS.includes(month)) {
      const demoBillCount = await prisma.bill.count({
        where: { billingMonth: range, subscriptionId: { in: demoSubscriptionIds } },
      });
      if (demoBillCount !== expectedDemoBills(month)) {
        mismatches.push(`${month}: expected ${expectedDemoBills(month)} demo bills, found ${demoBillCount}`);
      }
    }

    const counts = { total: bills.length, UNPAID: 0, PARTIALLY_PAID: 0, PAID: 0 };
    const billed: MoneyByCurrency = new Map();
    const outstanding: MoneyByCurrency = new Map();

    for (const bill of bills) {
      const label = `${month} bill ${bill.id}`;
      counts[bill.status] += 1;
      addMoney(billed, bill.currency, bill.totalAmount);

      let paid = new Prisma.Decimal(0);
      for (const payment of bill.payments) {
        if (payment.currency !== bill.currency) mismatches.push(`${label}: payment currency differs from bill currency`);
        paid = paid.plus(payment.amount);
      }

      // Outstanding = total - payments, and never below zero
      const balance = bill.totalAmount.minus(paid);
      if (balance.isNegative()) mismatches.push(`${label}: outstanding is below zero (paid more than the total)`);
      addMoney(outstanding, bill.currency, Prisma.Decimal.max(balance, 0));

      // The status must match the money actually paid
      const expectedStatus = paid.isZero() ? "UNPAID" : paid.gte(bill.totalAmount) ? "PAID" : "PARTIALLY_PAID";
      if (bill.status !== expectedStatus) {
        mismatches.push(`${label}: status is ${bill.status} but payments say ${expectedStatus}`);
      }

      // Complete snapshots: amperage set, and current - previous = consumption
      if (!bill.amperageSnapshot.gt(0)) mismatches.push(`${label}: amperage snapshot is missing`);
      if (!bill.currentReadingSnapshot.minus(bill.previousReadingSnapshot).eq(bill.consumptionKwh)) {
        mismatches.push(`${label}: reading snapshots do not match the consumption`);
      }

      // The money maths must follow the tariff formula
      if (!bill.energyCharge.plus(bill.fixedFee).eq(bill.totalAmount)) {
        mismatches.push(`${label}: energy charge + fixed fee is not the total`);
      }
      if (!bill.consumptionKwh.mul(bill.ratePerKwh).toDecimalPlaces(2).eq(bill.energyCharge)) {
        mismatches.push(`${label}: consumption x rate is not the energy charge`);
      }

      // Historical snapshots: every check above uses the bill's OWN saved rate and fee,
      // never today's tariff. If a tariff is edited later, old bills must keep their
      // original values, so a different current tariff is NOT a mismatch (info only).
      if (!bill.ratePerKwh.eq(bill.tariff.ratePerKwh) || !bill.fixedFee.eq(bill.tariff.fixedFee)) {
        tariffChangedLater += 1;
      }

      // Flagged (unresolved) readings must never be billed
      if (bill.meterReading.status !== "ACCEPTED" && bill.meterReading.status !== "RESOLVED") {
        mismatches.push(`${label}: billed a ${bill.meterReading.status} reading`);
      }
    }

    const collected: MoneyByCurrency = new Map();
    const paymentsThisMonth = await prisma.payment.findMany({
      where: { paymentDate: range },
      select: { amount: true, currency: true },
    });
    for (const payment of paymentsThisMonth) addMoney(collected, payment.currency, payment.amount);

    const flagged = await prisma.meterReading.count({ where: { billingMonth: range, status: "FLAGGED" } });

    // ---- 2. What the real dashboard service says (read-only) ----
    const dashboard = await getDashboard(operator, start);

    // ---- 3. Compare ----
    for (const key of ["total", "UNPAID", "PARTIALLY_PAID", "PAID"] as const) {
      if (dashboard.billCounts[key] !== counts[key]) {
        mismatches.push(`${month}: ${key} bills: dashboard ${dashboard.billCounts[key]}, database ${counts[key]}`);
      }
    }
    const moneyChecks = [
      ["billed", dashboardMoneyText(dashboard.billedByCurrency), moneyText(billed)],
      ["collected", dashboardMoneyText(dashboard.collectedByCurrency), moneyText(collected)],
      ["outstanding", dashboardMoneyText(dashboard.outstandingByCurrency), moneyText(outstanding)],
    ] as const;
    for (const [name, fromDashboard, fromDatabase] of moneyChecks) {
      if (fromDashboard !== fromDatabase) {
        mismatches.push(`${month}: ${name}: dashboard "${fromDashboard}", database "${fromDatabase}"`);
      }
    }
    if (dashboard.unresolvedFlaggedReadings !== flagged) {
      mismatches.push(`${month}: flagged readings: dashboard ${dashboard.unresolvedFlaggedReadings}, database ${flagged}`);
    }

    console.log(
      `  ${month}: ${counts.total} bills (${counts.PAID} paid, ${counts.PARTIALLY_PAID} partly paid, ${counts.UNPAID} unpaid), ` +
        `billed ${moneyText(billed) || "0"}, collected ${moneyText(collected) || "0"}, ` +
        `outstanding ${moneyText(outstanding) || "0"}, flagged readings ${flagged}`,
    );
  }

  if (tariffChangedLater > 0) {
    console.log(`  Info: ${tariffChangedLater} bill(s) keep their original rate although their tariff was changed later (expected).`);
  }

  if (mismatches.length === 0) {
    console.log("Reconciliation: 0 mismatches. The dashboard matches the bills and payments.");
    return;
  }

  console.error(`Reconciliation: ${mismatches.length} mismatch(es):`);
  for (const mismatch of mismatches) console.error(`  - ${mismatch}`);
  process.exitCode = 1;
}

// ================================================
// EXECUTION AND CLEANUP
// ================================================

main()
  .catch((error) => {
    console.error("WattPay seed failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    await appPrisma.$disconnect();
  });