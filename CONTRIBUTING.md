# Contributing to WattPay

## Prerequisites and local setup

You need Node.js 24.x, npm, Git, repository access, and an authorized personal development Neon branch with current migrations. Node.js 24.x is the development and GitHub Actions baseline; Vercel supports it, but verify the project's version in Vercel Project Settings. Ask the database maintainer for access and connection details; do not use a shared or live database for ordinary development.

Clone the repository, enter its directory, and copy `.env.example` to `.env`. Fill in the values for your authorized environment privately. See the [README environment table](README.md#environment-variables) for the 13 variable names in Aleen's proposed update.

```bash
npm ci
npm run dev
```

The package's `postinstall` runs `prisma generate`. Open the local application at `/login` once the server starts. Use only accounts provisioned for your authorized development environment.

## Database connections and environments

Git branches and Neon database branches are separate. A Neon branch starts from its parent at creation and does not automatically receive later schema changes. Coordinate its creation, access, and migrations with the database maintainer; use only a parent approved for development and containing no real subscriber data.

Keep personal development, E2E, and demo environments separate. Playwright uses a dedicated E2E database. The Sprint 4 deployment plan uses the demo database for Vercel Production and the E2E database for Preview; confirm the actual deployment with its owner. Never run E2E against demo or Production.

- `DATABASE_URL` is the pooled connection used by the application.
- `DIRECT_URL` is the direct connection used by `prisma7.config.ts` for Prisma migrations and seeding. Both must target the appropriate authorized database.
- Prisma's configuration and seed load `.env` via `dotenv/config`. Next.js also loads `.env.local`, which takes precedence over `.env` for the application. Keep the targets consistent, or supply the relevant variables through the process environment.

Obtain connection details through the maintainer's approved private channel. Never commit or share environment files, credentials, database URLs, or authentication secrets.

## Prisma and seed workflows

Run these from the repository root. Client generation does not apply a migration:

```bash
npx prisma generate --config prisma7.config.ts
npx prisma migrate status --config prisma7.config.ts
```

Only when the database maintainer authorizes applying the committed migrations to the intended database, run:

```bash
npx prisma migrate deploy --config prisma7.config.ts
```

Coordinate schema changes and new migrations with the team. Do not independently change shared databases, edit applied migrations, or use `prisma db push` or `prisma migrate reset` against established environments.

### Seeding

Run a seed only when requested or authorized by the database maintainer, after verifying the target. Do not seed shared, demo, E2E, or Production environments without explicit authorization. Read the safeguards in [`prisma/seed.ts`](prisma/seed.ts) first.

- **Normal development seed:** set `SEED_DEMO_PASSWORD` to a private value of at least 12 characters; leave `ALLOW_DEMO_SEED` unset or set to a value other than `true`. The extended demo-history variables are not required.
- **Extended demo-history seed:** in addition to `SEED_DEMO_PASSWORD`, set `ALLOW_DEMO_SEED=true`, `DEMO_DATABASE_HOST`, and `DEMO_PASSWORD` (at least 12 characters). Both `DATABASE_URL` and `DIRECT_URL` must target the approved demo database. This database may serve Production; authorization is essential. The seed checks its target; if the demo seed is complete, it makes no changes and runs reconciliation, and if an earlier run stopped partway, it resumes the missing work. Coordinate any recovery or reseeding with the maintainer.

For an approved seed, use:

```bash
npx prisma db seed --config prisma7.config.ts
```

## Git and pull requests

Start from an up-to-date `main` and use a focused task branch. Check file ownership before editing; coordinate changes to another contributor's files and database work. Keep changes scoped, use a descriptive commit message, and open a pull request with the files changed, rationale, verification, and limitations. Obtain a review and passing CI before merging. Resolve conflicts without discarding others' work and follow team release or freeze decisions.

## Tests and checks

```bash
npm test
npm run lint
npx next typegen
npx tsc --noEmit
npm run build
git diff --check
```

`npm test` runs Vitest; pass a test file after `--` to focus a run. The CI workflow runs lint, type checking, Vitest, a production build, and Playwright, and uploads the Playwright report on failure.

For local Playwright tests, obtain an authorized, migrated, isolated E2E database and set `E2E_DATABASE_URL` privately. The fixtures create and clean up their own data; they do not use the demo seed. Install Chromium and run:

```bash
npx playwright install chromium
npm run test:e2e
```

With `E2E_BASE_URL` unset, Playwright starts a local server against the E2E database and runs desktop and phone projects. When it is set, Playwright targets that address and does not start a server; the current fixture-based auth and core-loop suites skip in that mode. Setting a remote URL therefore does not verify those flows.

## Troubleshooting

- **Node or npm is not recognized:** install Node.js 24.x, open a new terminal, and check `node --version` and `npm --version`.
- **A dependency or generated Prisma client is missing:** run `npm ci`; regenerate the client with the named-config command above if needed.
- **A database variable is missing or the app and CLI reach different databases:** check the variable names and `.env`/`.env.local` precedence, and verify targets privately with the maintainer. Do not paste values into an issue or chat.
- **Migration status is behind or a database connection fails:** confirm access and the correct branch, then coordinate any migration with the maintainer. Do not reset a database to fix setup.
- **Playwright refuses to start:** check `E2E_DATABASE_URL` for local runs and install Chromium. Never substitute a demo or Production database.
- **Port 3000 is in use:** stop the other local process or use an available port supported by your development setup.
