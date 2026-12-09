import "dotenv/config";
import { createRequire } from "node:module";
import path from "node:path";
import bcrypt from "bcryptjs";
import { PrismaPg } from "@prisma/adapter-pg";
import { expect, type Page } from "@playwright/test";
import { register } from "tsx/cjs/api";
import type { PrismaClient } from "../../src/generated/prisma/client";
import {
  ReadingStatus,
  SubscriptionStatus,
  UserRole,
} from "../../src/generated/prisma/enums";

export const E2E_EMAIL_PREFIX = "e2e.";
export const E2E_NAME_PREFIX = "E2E ";
export const E2E_PASSWORD =
  process.env.E2E_TEST_PASSWORD?.trim() || "WattPayE2E!2026";

export const E2E_ROUTE_NAME = "E2E Route Alpha";
export const E2E_BUILDING_NAME = "E2E Building One";
export const E2E_TARIFF_NAME = "E2E 25A Tariff";
export const E2E_AMPERAGE = "25.00";
export const E2E_RATE_PER_KWH = "0.2500";
export const E2E_FIXED_FEE = "15.00";
export const E2E_CURRENCY = "USD";
export const E2E_BASELINE_READING_SUB1 = "100.000";
export const E2E_BASELINE_READING_SUB2 = "200.000";

export const E2E_ACCOUNTS = {
  operator: {
    email: "e2e.operator@wattpay.test",
    password: E2E_PASSWORD,
    fullName: "E2E Operator",
    role: UserRole.OPERATOR,
    homePath: "/admin",
  },
  reader: {
    email: "e2e.reader@wattpay.test",
    password: E2E_PASSWORD,
    fullName: "E2E Meter Reader",
    role: UserRole.METER_READER,
    homePath: "/reader",
  },
  collector: {
    email: "e2e.collector@wattpay.test",
    password: E2E_PASSWORD,
    fullName: "E2E Payment Collector",
    role: UserRole.PAYMENT_COLLECTOR,
    homePath: "/collector",
  },
  subscriber: {
    email: "e2e.subscriber@wattpay.test",
    password: E2E_PASSWORD,
    fullName: "E2E Subscriber One",
    role: UserRole.SUBSCRIBER,
    homePath: "/portal",
  },
  subscriber2: {
    email: "e2e.subscriber2@wattpay.test",
    password: E2E_PASSWORD,
    fullName: "E2E Subscriber Two",
    role: UserRole.SUBSCRIBER,
    homePath: "/portal",
  },
} as const;

export type E2EAccountKey = keyof typeof E2E_ACCOUNTS;

export interface E2EFixtureSubscriber {
  userId: string;
  subscriberId: string;
  subscriptionId: string;
  fullName: string;
  baselineReadingId: string;
  baselineValue: string;
}

export interface E2EFixtureContext {
  routeId: string;
  buildingId: string;
  tariffId: string;
  billingMonth: string;
  baselineMonth: string;
  accounts: Record<E2EAccountKey, { id: string; email: string; homePath: string }>;
  subscribers: {
    primary: E2EFixtureSubscriber;
    secondary: E2EFixtureSubscriber;
  };
}

type GeneratedPrismaModule = typeof import("../../src/generated/prisma/client");

const requireFromFixture = createRequire(
  path.join(process.cwd(), "tests", "e2e", "fixtures.ts"),
);

let cachedPrismaClientConstructor: GeneratedPrismaModule["PrismaClient"] | null =
  null;

function getGeneratedPrismaClientConstructor(): GeneratedPrismaModule["PrismaClient"] {
  if (cachedPrismaClientConstructor) {
    return cachedPrismaClientConstructor;
  }

  // Prisma 7 generates ESM client.ts with import.meta.url, which Playwright's
  // CJS loader cannot evaluate directly unless loaded through tsx's CJS hook.
  const unregister = register();
  try {
    const generatedModule = requireFromFixture(
      "../../src/generated/prisma/client.ts",
    ) as GeneratedPrismaModule;
    cachedPrismaClientConstructor = generatedModule.PrismaClient;
    return cachedPrismaClientConstructor;
  } finally {
    unregister();
  }
}

export function createE2EPrismaClient(): PrismaClient {
  const connectionString = process.env.E2E_DATABASE_URL?.trim();

  if (!connectionString) {
    throw new Error(
      "E2E_DATABASE_URL is required for E2E fixtures. Never fall back to DATABASE_URL or DIRECT_URL.",
    );
  }

  const adapter = new PrismaPg({
    connectionString,
    max: 1,
  });

  const GeneratedPrismaClient = getGeneratedPrismaClientConstructor();
  return new GeneratedPrismaClient({ adapter });
}

export function getE2EBillingMonths(referenceDate = new Date()) {
  const year = referenceDate.getUTCFullYear();
  const monthIndex = referenceDate.getUTCMonth();
  const billingMonthDate = new Date(Date.UTC(year, monthIndex, 1));
  const baselineMonthDate = new Date(Date.UTC(year, monthIndex - 1, 1));

  return {
    billingMonth: billingMonthDate.toISOString().slice(0, 7),
    billingMonthDate,
    baselineMonth: baselineMonthDate.toISOString().slice(0, 7),
    baselineMonthDate,
  };
}

/**
 * Deletes only rows belonging to the self-contained E2E fixture dataset in
 * dependency order (respecting `onDelete: Restrict`).
 */
export async function cleanupE2EData(prisma: PrismaClient): Promise<void> {
  const e2eUsers = await prisma.user.findMany({
    where: { email: { startsWith: E2E_EMAIL_PREFIX } },
    select: { id: true },
  });
  const e2eUserIds = e2eUsers.map((user) => user.id);

  const e2eRoutes = await prisma.collectionRoute.findMany({
    where: { name: { startsWith: E2E_NAME_PREFIX } },
    select: { id: true },
  });
  const e2eRouteIds = e2eRoutes.map((route) => route.id);

  const e2eBuildings = await prisma.building.findMany({
    where: { name: { startsWith: E2E_NAME_PREFIX } },
    select: { id: true },
  });
  const e2eBuildingIds = e2eBuildings.map((building) => building.id);

  const tariffOr = [
    { name: { startsWith: E2E_NAME_PREFIX } },
    ...(e2eUserIds.length > 0 ? [{ createdByUserId: { in: e2eUserIds } }] : []),
  ];
  const e2eTariffs = await prisma.tariff.findMany({
    where: { OR: tariffOr },
    select: { id: true },
  });
  const e2eTariffIds = e2eTariffs.map((tariff) => tariff.id);

  const subscriberOr = [
    { fullName: { startsWith: E2E_NAME_PREFIX } },
    ...(e2eUserIds.length > 0 ? [{ userId: { in: e2eUserIds } }] : []),
    ...(e2eRouteIds.length > 0 ? [{ routeId: { in: e2eRouteIds } }] : []),
    ...(e2eBuildingIds.length > 0 ? [{ buildingId: { in: e2eBuildingIds } }] : []),
  ];
  const e2eSubscribers = await prisma.subscriber.findMany({
    where: { OR: subscriberOr },
    select: { id: true },
  });
  const e2eSubscriberIds = e2eSubscribers.map((subscriber) => subscriber.id);

  const e2eSubscriptions =
    e2eSubscriberIds.length > 0
      ? await prisma.subscription.findMany({
          where: { subscriberId: { in: e2eSubscriberIds } },
          select: { id: true },
        })
      : [];
  const e2eSubscriptionIds = e2eSubscriptions.map((subscription) => subscription.id);

  const readingOr = [
    ...(e2eSubscriptionIds.length > 0
      ? [{ subscriptionId: { in: e2eSubscriptionIds } }]
      : []),
    ...(e2eUserIds.length > 0 ? [{ submittedByUserId: { in: e2eUserIds } }] : []),
    ...(e2eUserIds.length > 0 ? [{ reviewedByUserId: { in: e2eUserIds } }] : []),
  ];
  const e2eReadings =
    readingOr.length > 0
      ? await prisma.meterReading.findMany({
          where: { OR: readingOr },
          select: { id: true },
        })
      : [];
  const e2eReadingIds = e2eReadings.map((reading) => reading.id);

  const billOr = [
    ...(e2eSubscriptionIds.length > 0
      ? [{ subscriptionId: { in: e2eSubscriptionIds } }]
      : []),
    ...(e2eReadingIds.length > 0 ? [{ meterReadingId: { in: e2eReadingIds } }] : []),
    ...(e2eTariffIds.length > 0 ? [{ tariffId: { in: e2eTariffIds } }] : []),
    ...(e2eUserIds.length > 0 ? [{ generatedByUserId: { in: e2eUserIds } }] : []),
  ];
  const e2eBills =
    billOr.length > 0
      ? await prisma.bill.findMany({
          where: { OR: billOr },
          select: { id: true },
        })
      : [];
  const e2eBillIds = e2eBills.map((bill) => bill.id);

  const paymentOr = [
    ...(e2eBillIds.length > 0 ? [{ billId: { in: e2eBillIds } }] : []),
    ...(e2eUserIds.length > 0 ? [{ recordedByUserId: { in: e2eUserIds } }] : []),
  ];
  const e2ePayments =
    paymentOr.length > 0
      ? await prisma.payment.findMany({
          where: { OR: paymentOr },
          select: { id: true },
        })
      : [];
  const e2ePaymentIds = e2ePayments.map((payment) => payment.id);

  const assignmentOr = [
    ...(e2eUserIds.length > 0 ? [{ userId: { in: e2eUserIds } }] : []),
    ...(e2eRouteIds.length > 0 ? [{ routeId: { in: e2eRouteIds } }] : []),
  ];
  const e2eAssignments =
    assignmentOr.length > 0
      ? await prisma.userRouteAssignment.findMany({
          where: { OR: assignmentOr },
          select: { id: true },
        })
      : [];
  const e2eAssignmentIds = e2eAssignments.map((assignment) => assignment.id);

  const allEntityIds = [
    ...e2ePaymentIds,
    ...e2eBillIds,
    ...e2eReadingIds,
    ...e2eTariffIds,
    ...e2eSubscriptionIds,
    ...e2eSubscriberIds,
    ...e2eAssignmentIds,
    ...e2eRouteIds,
    ...e2eBuildingIds,
    ...e2eUserIds,
  ];

  await prisma.$transaction(async (tx) => {
    const auditOr = [
      ...(e2eUserIds.length > 0 ? [{ userId: { in: e2eUserIds } }] : []),
      ...(allEntityIds.length > 0 ? [{ entityId: { in: allEntityIds } }] : []),
    ];

    if (auditOr.length > 0) {
      await tx.auditLog.deleteMany({ where: { OR: auditOr } });
    }
    if (e2ePaymentIds.length > 0) {
      await tx.payment.deleteMany({ where: { id: { in: e2ePaymentIds } } });
    }
    if (e2eBillIds.length > 0) {
      await tx.bill.deleteMany({ where: { id: { in: e2eBillIds } } });
    }
    if (e2eReadingIds.length > 0) {
      await tx.meterReading.deleteMany({ where: { id: { in: e2eReadingIds } } });
    }
    if (e2eTariffIds.length > 0) {
      await tx.tariff.deleteMany({ where: { id: { in: e2eTariffIds } } });
    }
    if (e2eSubscriptionIds.length > 0) {
      await tx.subscription.deleteMany({ where: { id: { in: e2eSubscriptionIds } } });
    }
    if (e2eSubscriberIds.length > 0) {
      await tx.subscriber.deleteMany({ where: { id: { in: e2eSubscriberIds } } });
    }
    if (e2eAssignmentIds.length > 0) {
      await tx.userRouteAssignment.deleteMany({ where: { id: { in: e2eAssignmentIds } } });
    }
    if (e2eRouteIds.length > 0) {
      await tx.collectionRoute.deleteMany({ where: { id: { in: e2eRouteIds } } });
    }
    if (e2eBuildingIds.length > 0) {
      await tx.building.deleteMany({ where: { id: { in: e2eBuildingIds } } });
    }
    if (e2eUserIds.length > 0) {
      await tx.user.deleteMany({ where: { id: { in: e2eUserIds } } });
    }
  });
}

export async function setupE2EData(): Promise<E2EFixtureContext> {
  const prisma = createE2EPrismaClient();

  try {
    await cleanupE2EData(prisma);

    const passwordHash = await bcrypt.hash(E2E_PASSWORD, 12);
    const { billingMonth, billingMonthDate, baselineMonth, baselineMonthDate } =
      getE2EBillingMonths();

    const operatorUser = await prisma.user.create({
      data: {
        email: E2E_ACCOUNTS.operator.email,
        fullName: E2E_ACCOUNTS.operator.fullName,
        role: E2E_ACCOUNTS.operator.role,
        passwordHash,
        isActive: true,
      },
    });

    const readerUser = await prisma.user.create({
      data: {
        email: E2E_ACCOUNTS.reader.email,
        fullName: E2E_ACCOUNTS.reader.fullName,
        role: E2E_ACCOUNTS.reader.role,
        passwordHash,
        isActive: true,
      },
    });

    const collectorUser = await prisma.user.create({
      data: {
        email: E2E_ACCOUNTS.collector.email,
        fullName: E2E_ACCOUNTS.collector.fullName,
        role: E2E_ACCOUNTS.collector.role,
        passwordHash,
        isActive: true,
      },
    });

    const subscriberUser = await prisma.user.create({
      data: {
        email: E2E_ACCOUNTS.subscriber.email,
        fullName: E2E_ACCOUNTS.subscriber.fullName,
        role: E2E_ACCOUNTS.subscriber.role,
        passwordHash,
        isActive: true,
      },
    });

    const subscriber2User = await prisma.user.create({
      data: {
        email: E2E_ACCOUNTS.subscriber2.email,
        fullName: E2E_ACCOUNTS.subscriber2.fullName,
        role: E2E_ACCOUNTS.subscriber2.role,
        passwordHash,
        isActive: true,
      },
    });

    const route = await prisma.collectionRoute.create({
      data: {
        name: E2E_ROUTE_NAME,
        description: "Self-contained Playwright E2E route",
        isActive: true,
      },
    });

    await prisma.userRouteAssignment.createMany({
      data: [
        { userId: readerUser.id, routeId: route.id, isActive: true },
        { userId: collectorUser.id, routeId: route.id, isActive: true },
      ],
    });

    const building = await prisma.building.create({
      data: {
        name: E2E_BUILDING_NAME,
        address: "E2E Street 1, Beirut",
        description: "Self-contained Playwright E2E building",
      },
    });

    const primarySubscriber = await prisma.subscriber.create({
      data: {
        fullName: E2E_ACCOUNTS.subscriber.fullName,
        phoneNumber: "+96170999001",
        address: "Unit 101, E2E Building One",
        buildingId: building.id,
        routeId: route.id,
        userId: subscriberUser.id,
        isActive: true,
      },
    });

    const secondarySubscriber = await prisma.subscriber.create({
      data: {
        fullName: E2E_ACCOUNTS.subscriber2.fullName,
        phoneNumber: "+96170999002",
        address: "Unit 102, E2E Building One",
        buildingId: building.id,
        routeId: route.id,
        userId: subscriber2User.id,
        isActive: true,
      },
    });

    const startDate = new Date("2026-01-01T00:00:00.000Z");

    const primarySubscription = await prisma.subscription.create({
      data: {
        subscriberId: primarySubscriber.id,
        amperage: E2E_AMPERAGE,
        startDate,
        status: SubscriptionStatus.ACTIVE,
      },
    });

    const secondarySubscription = await prisma.subscription.create({
      data: {
        subscriberId: secondarySubscriber.id,
        amperage: E2E_AMPERAGE,
        startDate,
        status: SubscriptionStatus.ACTIVE,
      },
    });

    const tariff = await prisma.tariff.create({
      data: {
        name: E2E_TARIFF_NAME,
        billingMonth: billingMonthDate,
        ratePerKwh: E2E_RATE_PER_KWH,
        fixedFee: E2E_FIXED_FEE,
        currency: E2E_CURRENCY,
        amperage: E2E_AMPERAGE,
        isActive: true,
        createdByUserId: operatorUser.id,
      },
    });

    const primaryBaselineReading = await prisma.meterReading.create({
      data: {
        subscriptionId: primarySubscription.id,
        billingMonth: baselineMonthDate,
        previousReadingValue: null,
        submittedValue: E2E_BASELINE_READING_SUB1,
        approvedValue: E2E_BASELINE_READING_SUB1,
        consumptionKwh: null,
        status: ReadingStatus.BASELINE,
        submittedByUserId: readerUser.id,
      },
    });

    const secondaryBaselineReading = await prisma.meterReading.create({
      data: {
        subscriptionId: secondarySubscription.id,
        billingMonth: baselineMonthDate,
        previousReadingValue: null,
        submittedValue: E2E_BASELINE_READING_SUB2,
        approvedValue: E2E_BASELINE_READING_SUB2,
        consumptionKwh: null,
        status: ReadingStatus.BASELINE,
        submittedByUserId: readerUser.id,
      },
    });

    return {
      routeId: route.id,
      buildingId: building.id,
      tariffId: tariff.id,
      billingMonth,
      baselineMonth,
      accounts: {
        operator: {
          id: operatorUser.id,
          email: operatorUser.email,
          homePath: E2E_ACCOUNTS.operator.homePath,
        },
        reader: {
          id: readerUser.id,
          email: readerUser.email,
          homePath: E2E_ACCOUNTS.reader.homePath,
        },
        collector: {
          id: collectorUser.id,
          email: collectorUser.email,
          homePath: E2E_ACCOUNTS.collector.homePath,
        },
        subscriber: {
          id: subscriberUser.id,
          email: subscriberUser.email,
          homePath: E2E_ACCOUNTS.subscriber.homePath,
        },
        subscriber2: {
          id: subscriber2User.id,
          email: subscriber2User.email,
          homePath: E2E_ACCOUNTS.subscriber2.homePath,
        },
      },
      subscribers: {
        primary: {
          userId: subscriberUser.id,
          subscriberId: primarySubscriber.id,
          subscriptionId: primarySubscription.id,
          fullName: primarySubscriber.fullName,
          baselineReadingId: primaryBaselineReading.id,
          baselineValue: E2E_BASELINE_READING_SUB1,
        },
        secondary: {
          userId: subscriber2User.id,
          subscriberId: secondarySubscriber.id,
          subscriptionId: secondarySubscription.id,
          fullName: secondarySubscriber.fullName,
          baselineReadingId: secondaryBaselineReading.id,
          baselineValue: E2E_BASELINE_READING_SUB2,
        },
      },
    };
  } finally {
    await prisma.$disconnect();
  }
}

export async function teardownE2EData(): Promise<void> {
  const prisma = createE2EPrismaClient();

  try {
    await cleanupE2EData(prisma);
  } finally {
    await prisma.$disconnect();
  }
}

export async function loginAs(page: Page, roleKey: E2EAccountKey): Promise<void> {
  const account = E2E_ACCOUNTS[roleKey];

  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByLabel("Email address").fill(account.email);
  await page.getByRole("textbox", { name: "Password" }).fill(account.password);
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(new RegExp(`${account.homePath}(?:\\?.*)?$`), {
    timeout: 30_000,
  });
}
