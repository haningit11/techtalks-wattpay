# ⚡ WattPay

**Electricity Billing & Payment Management System**

WattPay is a web-based electricity billing and payment management system for private generator operators in Lebanon. It brings subscriber management, meter readings, monthly tariffs, billing, payment collection and receipt history into one role-based application.

WattPay is developed as part of the TechTalks project.

> **Release status:** Production deployment is live. Initial deployment smoke checks passed; authenticated role verification and final release sign-off remain pending.

## Project team

| Team member | Responsibility |
|---|---|
| Hanin Idriss | Team leader; Collector workspace, security tests, admin/login polish, README, overview documentation, Screens and release |
| Aya El Hage | Demo seed, reconciliation, coverage matrix, Architecture page, and Routes, Home and Admin Bills polish |
| Aleen Amer | Portal and Subscribers polish; Vercel deployment and environment configuration |
| Mohamad Hotait | Playwright, end-to-end tests, CI, balance tests in `tests/payments.test.ts`, payment balance checks in the Playwright core-loop E2E tests, and Reader polish |

## Features by role

### Operator
- Manage subscribers, subscriber accounts, buildings and collection routes.
- Manage monthly electricity tariffs.
- Review and resolve flagged meter readings.
- Generate monthly bills.
- View billed, collected and outstanding amounts on the collection dashboard.

### Meter Reader
- Access assigned reading routes.
- Submit meter readings.
- Flag unusual readings for Operator review.

### Payment Collector
- View subscribers and bills on assigned routes.
- Record full and partial payments.
- View payment history and print receipts.
- Payment recording is protected against duplicate submissions and overpayment.

### Subscriber
- View their own bill history, itemized charges, paid amounts and outstanding balances.
- View their own payment history and receipts.
- Access is read-only; subscribers cannot edit or delete records.

## Technology stack

| Technology | Purpose |
|---|---|
| Next.js 16, React 19 | Full-stack web application and user interface |
| TypeScript | Application language and type safety |
| Tailwind CSS 4 | Styling and responsive layouts |
| PostgreSQL on Neon | Relational database and isolated environments |
| Prisma 7 | ORM, generated client and migrations |
| Auth.js | Credential authentication and sessions |
| bcryptjs, Zod | Password hashing and input validation |
| Vitest, React Testing Library | Unit and UI tests |
| Playwright | Desktop and phone end-to-end tests |
| GitHub Actions | Continuous integration |
| Vercel | Application hosting |

The frontend and backend are part of one Next.js application. There is no separate Express server in the current MVP.

## Prerequisites

- Node.js 24.x and npm (Node.js 24.x is the development and GitHub Actions baseline; Vercel supports it, but verify the project's version in Vercel Project Settings)
- Git
- A GitHub account with access to the repository
- An authorized development Neon branch with the current migrations applied and its connection credentials

## Quick start

1. Clone the repository:

   ```bash
   git clone https://github.com/haningit11/techtalks-wattpay.git
   cd techtalks-wattpay
   ```

2. Copy [`.env.example`](.env.example) to `.env` and fill in the values for your own authorized development environment. Prisma's named configuration and the seed load `.env` through `dotenv/config`; do not use production/demo credentials for local development.

3. Install the exact dependencies:

   ```bash
   npm ci
   ```

   The `postinstall` script runs `prisma generate`. To use the named Prisma configuration explicitly when regenerating the client, run `npx prisma generate --config prisma7.config.ts`.

4. Check migration status against your authorized development database:

   ```bash
   npx prisma migrate status --config prisma7.config.ts
   ```

5. Apply approved migrations only when instructed by the database maintainer:

   ```bash
   npx prisma migrate deploy --config prisma7.config.ts
   ```

6. For the normal Sprint 1 development seed, set `SEED_DEMO_PASSWORD` to a value of at least 12 characters and leave `ALLOW_DEMO_SEED` unset or set to a value other than `true`. Run the seed only against your authorized development database:

   ```bash
   npx prisma db seed --config prisma7.config.ts
   ```

   Do not seed a shared, demo, E2E or Production environment without explicit authorization.

7. Start the development server:

   ```bash
   npm run dev
   ```

8. After the seed succeeds, open [http://localhost:3000/login](http://localhost:3000/login) and sign in with `operator@wattpay.local` and the configured `SEED_DEMO_PASSWORD`.

Next.js also loads `.env.local` for local application settings. Prisma's `dotenv/config` does not automatically load `.env.local`; keep the values needed by Prisma CLI and the seed in `.env` or supply them through the process environment. Both files are local and must not be committed.

For detailed development setup and contribution guidance, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Environment variables

The environment-variable table below documents the variables used across the WattPay application, authentication, development and demo seeding, and E2E testing. The `.env.example` file provides safe placeholder values. Refer to the table to understand which variables are required for each workflow, and keep the example file synchronized with the documented configuration.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Pooled PostgreSQL connection used by the application. |
| `DIRECT_URL` | Direct, non-pooled PostgreSQL connection used by Prisma configuration, migrations and seeding. |
| `AUTH_SECRET` | Auth.js session/signing secret. Use a distinct secret per environment. |
| `SEED_DEMO_PASSWORD` | Password for the original Sprint 1 seed accounts; at least 12 characters when seeding. |
| `ALLOW_DEMO_SEED` | Explicit opt-in required by the extended demo-history seed. |
| `DEMO_DATABASE_HOST` | Expected hostname of the dedicated demo Neon branch; no credentials. |
| `DEMO_PASSWORD` | Password for the four extended demo accounts; never commit it. |
| `E2E_DATABASE_URL` | Dedicated isolated Neon E2E database. Never point it at production/demo data. |
| `E2E_BASE_URL` | Optional deployed target URL. When set, Playwright targets that URL; see the current test limitations below. |
| `E2E_PORT` | Optional local Playwright server port; defaults to `3100`. |
| `E2E_TEST_PASSWORD` | Optional password for local E2E fixture accounts; used by the test fixtures. |
| `AUTH_URL`, `AUTH_TRUST_HOST` | Auth.js URL and trusted-host settings used by CI and the local Playwright server; coordinate deployment values with the deployment owner. |

Normal Sprint 1 development seeding uses `SEED_DEMO_PASSWORD` and does not require the extended demo-history variables. The extended demo-history seed additionally requires `ALLOW_DEMO_SEED=true`, `DEMO_DATABASE_HOST` and `DEMO_PASSWORD`, with `DATABASE_URL` and `DIRECT_URL` both targeting the approved demo database. Check the safety instructions in `prisma/seed.ts` before running any seed command. The CI workflow also injects its own test-only Auth.js URL/host settings; do not copy CI dummy values into a deployed environment.

### Database safety

- Use only your assigned development branch for ordinary local work.
- Playwright must use the dedicated `e2e` branch through `E2E_DATABASE_URL`.
- The Vercel Production deployment uses the approved dedicated `demo` Neon branch with synthetic demonstration data. Database seeding and changes must follow the safety checks documented in `prisma/seed.ts`.
- Never run E2E tests against the demo/production database.
- Never run `prisma migrate reset` or `prisma db push` against established shared or live environments.
- The approved migration command is `npx prisma migrate deploy --config prisma7.config.ts`, coordinated by the database maintainer.
- Never paste secret values into GitHub, Jira, Notion or chat.

## Commands

| Command | Purpose |
|---|---|
| `npm ci` | Install dependencies from the lockfile and run Prisma postinstall generation. |
| `npm run dev` | Start the local development server. |
| `npm run build` | Build the production application. |
| `npm run start` | Start the production build locally. |
| `npm run lint` | Run ESLint. |
| `npx tsc --noEmit` | Run the TypeScript type check. |
| `npm run test` | Run the Vitest unit/UI test suite. |
| `npm run test:e2e` | Run the Playwright E2E suite; requires an explicit isolated E2E target. |
| `npx playwright install chromium` | Install Chromium for the Playwright projects. |
| `npx prisma generate --config prisma7.config.ts` | Generate Prisma Client using the named configuration. |
| `npx prisma migrate status --config prisma7.config.ts` | Inspect database migration status. |
| `npx prisma migrate deploy --config prisma7.config.ts` | Apply committed migrations, only when approved. |
| `npx prisma db seed --config prisma7.config.ts` | Run the seed only when requested and against an authorized database. |

For local E2E runs, set `E2E_DATABASE_URL` to the isolated E2E database and install Chromium before running `npm run test:e2e`. Playwright starts the local application against that database.

When `E2E_BASE_URL` is set, Playwright targets the specified deployed application and does not start a local server. The fixture-based authentication and core-loop E2E suites skip remote targets. The deployed-data suite (`tests/e2e/deployed-data.e2e.ts`) uses `DEMO_PASSWORD` to authenticate the four synthetic demo accounts and verify their role-specific access across desktop and phone projects. It is designed to remain read-only and checks for unexpected non-GET API requests.

## Demo accounts

The original Sprint 1 seed accounts are:

| Role | Email |
|---|---|
| Operator | `operator@wattpay.local` |
| Meter Reader | `reader@wattpay.local` |
| Payment Collector | `collector@wattpay.local` |
| Subscriber | `s2@wattpay.local` |

The extended demonstration seed defines four additional accounts:

| Role | Email |
|---|---|
| Operator | `demo.operator@wattpay.test` |
| Meter Reader | `demo.reader@wattpay.test` |
| Payment Collector | `demo.collector@wattpay.test` |
| Subscriber | `demo.subscriber@wattpay.test` |

Passwords are supplied through environment variables and are intentionally not published here. Ask the authorized team member through a private channel. The extended demo-seed implementation is merged into main; run it only when requested and after the database safety preflight has been approved.

## Application structure

```text
techtalks-wattpay/
├── prisma/
│   ├── migrations/          # Committed database migrations
│   ├── schema.prisma        # Database models and relations
│   └── seed.ts              # Synthetic seed data
├── src/
│   ├── app/                 # Next.js pages and API routes
│   ├── components/          # Feature and shared UI components
│   ├── generated/prisma/    # Generated Prisma Client (do not edit)
│   ├── lib/                 # Shared libraries, including Prisma
│   ├── server/              # Server-side services and authorization
│   ├── styles/              # Application styles
│   ├── types/               # Shared TypeScript types
│   ├── ui/                  # Shared UI primitives
│   ├── auth.ts              # Auth.js configuration
│   └── proxy.ts             # Protected-route proxy
├── tests/                   # Vitest and Playwright tests
├── .github/workflows/       # GitHub Actions CI
├── prisma7.config.ts        # Prisma schema/migration/seed configuration
├── playwright.config.ts     # Playwright projects and E2E database guard
├── .env.example             # Environment variable names and comments
└── README.md
```

## Quality and release workflow

- Work on a feature branch and open a pull request to `main`.
- Keep changes within the files assigned to you.
- Pull Requests targeting `main` follow the team's peer-review process and should have passing CI checks before merging.
- The `main` branch is the shared integration branch used for reviewed and merged project changes.
- CI runs lint, TypeScript, Vitest, production build and Playwright E2E checks.
- Playwright separates `*.e2e.ts` tests from Vitest and uses dedicated E2E data.
- After the Sprint 4 feature freeze, merge only tests, defect fixes, documentation, visual polish and demo preparation; behavior changes require explicit approval.

## Deployment

**Production URL:** https://wattpay.vercel.app

WattPay is deployed on Vercel. The Production deployment completed successfully, and the deployment owner verified that the homepage and login page load correctly, protected application routes redirect unauthenticated users, and the Production `AUTH_URL` is configured correctly.

The Preview deployment also completed its build successfully.

Production environment variables and deployment configuration are managed by the deployment owner. Production uses the approved Neon demo database branch containing synthetic demonstration data.

For deployed-data verification, use `E2E_BASE_URL=https://wattpay.vercel.app` with the authorized `DEMO_PASSWORD` supplied through the local environment or an approved secret store. Never commit passwords or production credentials.

The deployed-data Playwright suite performs read-only business-data verification across all four application roles on desktop and phone. Standard CI leaves `E2E_BASE_URL` unset, so these deployed-data checks are skipped unless explicitly configured.

## Project documentation

The Sprint 4 Notion documentation set includes:

- [Project Overview](https://app.notion.com/p/431ca7bec94281119cd2d20b95e5fc99)
- [Objectives](https://app.notion.com/p/431ca7bec94281bf9e54cee56d3037f7)
- [Features](https://app.notion.com/p/431ca7bec94281aea915e81fcc4ada4a)
- [Technology Stack](https://app.notion.com/p/431ca7bec94281bcb322f3629bb4327d)
- [Decision Log](https://app.notion.com/p/431ca7bec942815ca070f361eea70cd1)
- Screens
- Setup and Demo Script
- Release Notes — WattPay v1.0 (Draft)

The remaining release material is being prepared in the project workspace. Add its links once their final team-visible destinations are confirmed.

## Scope and known limitations

The MVP focuses on the core meter-reading-to-billing-to-payment workflow. Online card/bank payments, automated email/SMS/WhatsApp notifications, WhatsApp sharing, map views and other stretch items are not part of the mandatory release scope. Receipts are printed through the browser; a PDF-download feature is not included.
---
## Release status

WattPay v1.0 has not been formally released or tagged yet.

The release tag should be created on the final verified `main` commit only after the following conditions are satisfied:

- Second release rehearsal completed.
- Backup video recorded.
- GitHub Actions CI is green.
- Demo database reconciliation reports zero mismatches.
- README setup instructions verified from a fresh clone.
- Required Jira release evidence completed.
- Final team documentation review and release sign-off completed.

**WattPay — Powering smarter electricity management. ⚡**
