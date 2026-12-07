import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "../src/generated/prisma/client";

// The app's own Prisma client and the REAL services (Sprint 4 task 2.1):
// demo bills and payments go through the same code the website uses.
import { prisma as appPrisma } from "../src/lib/prisma";
import { generateMonthlyBills } from "../src/server/services/billing.service";
import { PaymentConflictError, recordPayment } from "../src/server/services/payment.service";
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
  assignmentsC: [
    "70000000-0000-4000-8000-000000000005",
    "70000000-0000-4000-8000-000000000006",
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
    await assertOnlyDemoUsers(); // checked BEFORE writing anything

    // Safe to run twice: if the demo data is already there, change NOTHING and say so.
    // (Only the read-only reconciliation check runs.)
    const alreadySeeded = await prisma.subscriber.findUnique({
      where: { id: demoId("31000000", 1) },
      select: { id: true },
    });
    if (alreadySeeded) {
      console.log("\nDemo data already exists, so nothing was changed.");
      console.log("For a fresh demo database: reset the demo Neon branch, then run the seed again.");
      await runReconciliation();
      return;
    }
  }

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
      update: {
        passwordHash,
      },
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
      update: {
        isActive: true,
      },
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
      update: {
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
      update: {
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

function hostOf(name: "DIRECT_URL" | "DATABASE_URL"): string {
  const url = process.env[name];
  if (!url) {
    throw new Error(`${name} is missing.`);
  }
  try {
    return normalizeHost(new URL(url).hostname);
  } catch {
    throw new Error(`${name} is not a valid database link.`);
  }
}

// Check 1 + 2: the flag is on AND both links point to the dedicated demo database.
// (The seed writes with DIRECT_URL; the real services write with DATABASE_URL, so both are checked.)
function assertDemoDatabaseUrls(): void {
  const expected = process.env.DEMO_DATABASE_HOST;
  if (!expected) {
    throw new Error(
      "Refusing to seed demo history: DEMO_DATABASE_HOST is missing in .env.",
    );
  }

  const demoHost = normalizeHost(expected);
  for (const name of ["DIRECT_URL", "DATABASE_URL"] as const) {
    if (hostOf(name) !== demoHost) {
      throw new Error(
        `Refusing to seed demo history: ${name} does not point to the demo database (DEMO_DATABASE_HOST).`,
      );
    }
  }
}

// Check 3: a database with real people in it is never touched.
// Every demo account uses an @wattpay.local email, so those are allowed.
async function assertOnlyDemoUsers(): Promise<void> {
  const otherUsers = await prisma.user.count({
    where: { NOT: { email: { endsWith: "@wattpay.local" } } },
  });

  if (otherUsers > 0) {
    throw new Error(
      `Refusing to seed demo history: this database has ${otherUsers} user(s) without an @wattpay.local email, so it may contain real data.`,
    );
  }
}

// ================================================
// DEMO HISTORY: SETTINGS
// ================================================

const DEMO_SUBSCRIBER_COUNT = 55; // + S1-S5 = 60 subscribers
const BASELINE_MONTH = "2026-08-01"; // starting meter values, never billed
const HISTORY_MONTHS = ["2026-09-01", "2026-10-01", "2026-11-01"]; // billed + paid
const CURRENT_MONTH = "2026-12-01"; // some readings only, billed live in the demo
const READING_MONTHS = [BASELINE_MONTH, ...HISTORY_MONTHS, CURRENT_MONTH];
const SUBSCRIPTION_END = new Date("2026-10-31T00:00:00.000Z");

// The real payment service needs a signed-in collector, so we use the demo one.
const demoCollector: SessionUser = {
  id: ids.collector,
  role: "PAYMENT_COLLECTOR",
  fullName: "WattPay Demo Collector",
};

const FIRST_NAMES = ["Ali", "Maya", "Hassan", "Rana", "Karim", "Nour", "Omar", "Lina", "Fadi", "Sara", "Ziad", "Hiba"];
const LAST_NAMES = ["Haddad", "Khoury", "Saleh", "Mansour", "Nassar", "Farah", "Aoun", "Chahine", "Daher", "Jaber", "Rahal"];

// New tariffs (November already exists above and is NOT changed).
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

// Fixed IDs, so running the seed again never creates copies.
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

type PaymentPlan = "FULL" | "SPLIT" | "PARTIAL" | "UNPAID";

// Older months are mostly paid; November (most recent) has the most unpaid bills.
function paymentPlan(subscriberIndex: number, historyIndex: number): PaymentPlan {
  const slot = (subscriberIndex * 7 + historyIndex * 3) % 10;
  if (historyIndex === 0) return slot < 7 ? "FULL" : slot === 7 ? "SPLIT" : slot === 8 ? "PARTIAL" : "UNPAID";
  if (historyIndex === 1) return slot < 6 ? "FULL" : slot === 6 ? "SPLIT" : slot < 9 ? "PARTIAL" : "UNPAID";
  return slot < 4 ? "FULL" : slot < 6 ? "PARTIAL" : "UNPAID";
}

// The dashboard counts "collected" by paymentDate, so a bill is paid in its own
// billing month (day 5-18, the second half of a split 7 days later).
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

  // ---- 1. Third building, Route C, and its reader + collector ----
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

  const routeCAssignments = [
    { id: ids.assignmentsC[0], userId: ids.reader, routeId: ids.routeC },
    { id: ids.assignmentsC[1], userId: ids.collector, routeId: ids.routeC },
  ];

  for (const assignment of routeCAssignments) {
    await prisma.userRouteAssignment.upsert({
      where: { userId_routeId: { userId: assignment.userId, routeId: assignment.routeId } },
      update: { isActive: true },
      create: { ...assignment, isActive: true },
    });
  }

  // ---- 2. Tariffs for September, October and December ----
  // If a tariff for that month + amperage already exists (e.g. made in the app), keep it.
  for (const tariff of DEMO_TARIFFS) {
    const existing = await prisma.tariff.findFirst({
      where: { billingMonth: monthDate(tariff.month), amperage: tariff.amperage },
      select: { id: true },
    });
    if (existing) continue;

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
        createdByUserId: ids.operator,
      },
    });
  }

  // ---- 3. 55 subscribers, their subscriptions and their readings ----
  const demoSubscribers = buildDemoSubscribers();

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
        userId: null,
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
        startDate: monthDate(BASELINE_MONTH),
        endDate: sub.ended ? SUBSCRIPTION_END : null,
        status: sub.ended ? "ENDED" : "ACTIVE",
      },
    });

    // August: the starting value (BASELINE readings are never billed)
    let meterValue = new Prisma.Decimal(1000 + sub.index * 137);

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
        submittedByUserId: ids.reader,
      },
    });

    // September to December
    for (let m = 1; m < READING_MONTHS.length; m++) {
      const month = READING_MONTHS[m];
      const isCurrentMonth = month === CURRENT_MONTH;

      // Ended subscriptions stop after October
      if (sub.ended && monthDate(month) > SUBSCRIPTION_END) break;

      const consumption = monthlyConsumption(sub.index, m, sub.amperage);

      if (isCurrentMonth) {
        // December: 7 in 10 read and accepted, 1 in 10 flagged, 2 in 10 not read yet
        const slot = sub.index % 10;
        if (slot >= 8) continue;

        if (slot === 7) {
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
              submittedByUserId: ids.reader,
            },
          });
          continue;
        }
      }

      const nextValue = meterValue.plus(consumption);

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
          submittedByUserId: ids.reader,
        },
      });

      meterValue = nextValue;
    }
  }

  console.log(`Demo subscribers: ${demoSubscribers.length} (60 with S1-S5), Route C added`);

  // ---- 4. Bills (REAL billing service) and payments (REAL payment service) ----
  const indexBySubscription = new Map(demoSubscribers.map((sub) => [sub.subscriptionId, sub.index]));
  const demoSubscriptionIds = demoSubscribers.map((sub) => sub.subscriptionId);
  const paymentCounts = { created: 0, replayed: 0, skipped: 0 };

  for (let h = 0; h < HISTORY_MONTHS.length; h++) {
    const month = HISTORY_MONTHS[h];

    await assertCoreScenarioUntouched(month);

    const summary = await generateMonthlyBills(month, ids.operator);
    console.log(
      `Bills ${month}: ${summary.created.length} created, ${summary.alreadyBilled.length} already billed, ${summary.skipped.length} skipped ${describeSkips(summary.skipped)}`,
    );

    const bills = await prisma.bill.findMany({
      where: { billingMonth: monthDate(month), subscriptionId: { in: demoSubscriptionIds } },
      select: { id: true, subscriptionId: true, totalAmount: true },
    });

    for (const bill of bills) {
      const subscriberIndex = indexBySubscription.get(bill.subscriptionId);
      if (subscriberIndex === undefined) continue;

      const plan = paymentPlan(subscriberIndex, h);
      if (plan === "UNPAID") continue;

      const total = new Prisma.Decimal(bill.totalAmount);
      const half = total.div(2).toDecimalPlaces(2, Prisma.Decimal.ROUND_DOWN);
      const firstAmount = plan === "FULL" ? total : half;

      // Fixed idempotency keys: running the seed again replays instead of paying twice
      countPayment(
        paymentCounts,
        await payBill(bill.id, firstAmount, `demo-seed-${bill.id}-1`, paymentDateFor(month, subscriberIndex)),
      );

      if (plan === "SPLIT") {
        countPayment(
          paymentCounts,
          await payBill(bill.id, total.minus(half), `demo-seed-${bill.id}-2`, paymentDateFor(month, subscriberIndex, 7)),
        );
      }
    }
  }

  console.log(
    `Payments: ${paymentCounts.created} created, ${paymentCounts.replayed} already there, ${paymentCounts.skipped} skipped`,
  );
  console.log("December: readings only (no bills), ready to generate live in the demo.");
  console.log("\nWattPay demo history completed!");

  await runReconciliation();
}

// ================================================
// RECONCILIATION CHECK (task 2.2)
// ================================================
// Recounts every bill and payment straight from the database and compares the
// result with the REAL dashboard service. Read-only: it never changes data.
// It also checks each bill on its own (status, money maths, original rate).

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
        energyCharge: true,
        fixedFee: true,
        consumptionKwh: true,
        ratePerKwh: true,
        tariff: { select: { ratePerKwh: true, fixedFee: true } },
        meterReading: { select: { status: true } },
        payments: { select: { amount: true, currency: true } },
      },
    });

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
      addMoney(outstanding, bill.currency, Prisma.Decimal.max(bill.totalAmount.minus(paid), 0));

      // The status must match the money actually paid
      const expectedStatus = paid.isZero() ? "UNPAID" : paid.gte(bill.totalAmount) ? "PAID" : "PARTIALLY_PAID";
      if (bill.status !== expectedStatus) {
        mismatches.push(`${label}: status is ${bill.status} but payments say ${expectedStatus}`);
      }
      if (paid.gt(bill.totalAmount)) mismatches.push(`${label}: paid more than its total`);

      // The money maths must follow the tariff formula
      if (!bill.energyCharge.plus(bill.fixedFee).eq(bill.totalAmount)) {
        mismatches.push(`${label}: energy charge + fixed fee is not the total`);
      }
      if (!bill.consumptionKwh.mul(bill.ratePerKwh).toDecimalPlaces(2).eq(bill.energyCharge)) {
        mismatches.push(`${label}: consumption x rate is not the energy charge`);
      }

      // Old bills keep their original rate (the tariff they were made with)
      if (!bill.ratePerKwh.eq(bill.tariff.ratePerKwh) || !bill.fixedFee.eq(bill.tariff.fixedFee)) {
        mismatches.push(`${label}: rate or fixed fee differs from its tariff`);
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

    // ---- 2. What the real dashboard service says ----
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

  if (mismatches.length === 0) {
    console.log("Reconciliation: 0 mismatches. The dashboard matches the bills and payments.");
    return;
  }

  console.error(`Reconciliation: ${mismatches.length} mismatch(es):`);
  for (const mismatch of mismatches) console.error(`  - ${mismatch}`);
  process.exitCode = 1;
}

// Hanin's S1-S5 demo scenario must not change. The billing service bills EVERY accepted
// reading of the month, so if S1-S5 have accepted readings that are not billed yet,
// stop instead of billing them.
async function assertCoreScenarioUntouched(month: string): Promise<void> {
  const coreReadings = await prisma.meterReading.findMany({
    where: {
      billingMonth: monthDate(month),
      subscriptionId: { in: ids.subscriptions },
      status: { in: ["ACCEPTED", "RESOLVED"] },
    },
    select: { id: true },
  });
  if (coreReadings.length === 0) return;

  const billed = await prisma.bill.count({
    where: { meterReadingId: { in: coreReadings.map((reading) => reading.id) } },
  });

  if (billed < coreReadings.length) {
    throw new Error(
      `Stopped before billing ${month}: S1-S5 have accepted readings that are not billed yet. ` +
        "The demo seed must not change the S1-S5 demo scenario.",
    );
  }
}

async function payBill(
  billId: string,
  amount: Prisma.Decimal,
  idempotencyKey: string,
  paidAt: Date,
): Promise<"created" | "replayed" | "skipped"> {
  try {
    const result = await recordPayment(
      demoCollector,
      { billId, amount: amount.toFixed(2), idempotencyKey, notes: "Demo seed payment" },
      { now: () => paidAt }, // gives the payment its past date
    );
    return result.replayed ? "replayed" : "created";
  } catch (error) {
    // e.g. someone paid this bill by hand during practice: skip it, don't crash the seed
    if (error instanceof PaymentConflictError) {
      console.warn(`  Skipped payment ${idempotencyKey}: ${error.message}`);
      return "skipped";
    }
    throw error;
  }
}

function countPayment(
  counts: { created: number; replayed: number; skipped: number },
  outcome: "created" | "replayed" | "skipped",
): void {
  counts[outcome] += 1;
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