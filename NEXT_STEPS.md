# DASTOVIA — Next steps (exact, in order)

_Last updated: 2026-12-19 (wave 2 integration, cloud session)._

**Video generation is paused by the founder (2026-12-18 about 21:00): platform work only.** No shoot, dub, reference or benchmark job until he says so (PROJECT_STATUS, In flight).

1. ~~Free the dev database port~~: done 2026-12-18 05:20, PostgreSQL runs on 54329 again.
2. **Finish the integration of wave 2** (branch `wave2-integration`, draft PR #1; the wave 1 leftovers are done there):
   - Done 2026-12-19: the PC's WIP (`wave2-wip-from-pc`, `df26512`) is merged; the change requests of W2-2 (wallet lock, reward country and device reads through `auth`) and W2-4 (plan id of an entitlement) are applied.
   - Look for other change requests that the package reports named (the reports stay in the cache of run `wf_e859b13f-8e3` on the PC) and apply what is still missing.
   - Walk wave 2 in real Chrome (`apps/web/e2e/monetization.spec.ts`, projects `money-phone` and `money-desktop` of `playwright.real.config.ts`) on the demo catalogue; screens in `docs/progress/wave-2/`.
   - Then merge PR #1 into `main`.
3. **Walk the Android app** on an emulator against the same API and demo catalogue (W1-6), with screenshots in `docs/progress/wave-1/`.
4. **Wave 3** in the order of the plan, once wave 2 is merged (the wave 2 packages W2-1 to W2-6 and W1-X are built, `e9882fc`).
5. **Brief 7, after the series and only when the founder lifts the pause** (D-031 to D-034; status per item in `production/STATUS.md`): character references, the free benchmark arms A and B-local once the GPU and the disk allow, the comparison report.
6. Waves 4 and 5 in the order of the plan. The founder's list of things only he can do is section 10 of the plan.

## Walk of a wave (real Chrome, real API)

From the repository root, with the database server running:

1. `npm run build -w @platform/backend`, then in `apps/web` `npm run build:kit`.
2. A database whose name ends with `_test`: `DATABASE_URL=.../app_w1_walk_test npm run db:setup` with `NODE_ENV=development` (the development legal texts open the registration), then the demo catalogue: `node apps/backend/dist/cli/content/demo.js C:/project/vyora-lab/kit-cinematic --clips C:/project/vyora-lab/episodes/rang-pepel --clips C:/project/vyora-lab/outputs/recipe` (README in `apps/backend/src/cli/content`).
3. In `apps/web`: `ACCOUNT_DATABASE_URL=<that database> ACCOUNT_SERIES=<address part of a series as the site shows it, e.g. demo-the-name-on-the-will-gtep5r> REAL_API_ENV_DIR=<folder with the .env of the API> npx playwright test -c playwright.real.config.ts`. The screens land in `docs/progress/wave-1/`.

## Local setup (Windows, no Docker)

Run in the repository root.

1. `npm ci`, then `npm run build:packages` and `npm run prisma:generate -w @platform/backend`.
2. Copy `apps/backend/.env.example` to `apps/backend/.env` and fill in the secrets as the file says.
3. `npm run db:start`: PostgreSQL 17 on port 54329, data in `.dev/pg`. It keeps the window open.
4. `npm run db:setup`: creates the database of `DATABASE_URL` in UTF-8, applies the migrations, creates the job queues and writes the reference data. It can run again at any time. An older database that is not UTF-8 is refused: drop it first if nothing in it is needed.
5. `npm run dev:backend` and `npm run dev:web`.
6. Register in the app, confirm the address, then `npm run grant-owner -w @platform/backend -- <email>` makes that account the first owner.

After a change in `schema.prisma` or `prisma/sql`: add a migration, then `npm run db:check` and `npm run db:verify`. Details are in [docs/DATABASE.md](docs/DATABASE.md), section 6.
