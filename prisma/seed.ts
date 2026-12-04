
import "dotenv/config";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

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
};

// ================================================
// MAIN SEED FUNCTION
// ================================================

async function main() {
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

  console.log("\nNo bills or payments were created.");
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
  });
