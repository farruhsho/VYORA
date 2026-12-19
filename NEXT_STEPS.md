# DASTOVIA — Next steps (exact, in order)

_Last updated: 2026-12-20 (integrator of wave 2)._

**Video generation is paused by the founder (2026-12-18 about 21:00): platform work only.** No shoot, dub, reference or benchmark job until he says so (PROJECT_STATUS, In flight).

0. **Wave 2 is integrated on branch `wave2-integration`, not pushed.** Ask the founder before `git push` and before merging into `main`. Then: the real-API money walk (`npx playwright test -c playwright.real.config.ts --project money-phone --project money-desktop`, with a rebuilt backend dist) and the Android app on an emulator with Google's test ads (K-021); the open contract requests K-018 and K-019.
1. ~~Free the dev database port~~: done 2026-12-18 05:20, PostgreSQL runs on 54329 again.
2. ~~**Finish the integration of wave 1**~~: done 2026-12-20 except a native check of Arabic (plan section 2):
   - `scripts/check-routes.mjs` and its CI step (the four rules of plan section 2), and bind or exempt `admin.listAuditLogs` and `studio.listProjects`, which wave-0 staff pages call.
   - `analytics.rollup` for `series_stats_daily` and `episode_stats_daily` in `modules/analytics/series-stats.*` (S-7); discovery reads it.
   - Handlers of `rights.expire` and `rights.warn` (K-010).
   - VERSION_CONFLICT (K-011): the exact schema and contract change is in the W1-2 report; then `SeriesService.update` and `EpisodesService.update` compare and raise the version under their row lock, with a test of two parallel PATCH requests.
   - Contract fields of K-015 (`isLiked`, `likeCount`, `freeEpisodeCount`), Arabic `errors.json`, `X-Install-Id` from the web.
3. **Walk the Android app** on an emulator against the same API and demo catalogue (W1-6), with screenshots in `docs/progress/wave-1/`.
4. ~~**Wave 2, money** (W2-1 to W2-6)~~: integrated 2026-12-20; U-01 store SKUs wait for store purchases. Read BR-521, BR-627, BR-727, BR-728 and D-022 to D-029 first. Split the packages of S-9 before it starts.
5. **Brief 7, after the series and only when the founder lifts the pause** (D-031 to D-034; status per item in `production/STATUS.md`): character references, the free benchmark arms A and B-local once the GPU and the disk allow, the comparison report.
6. Waves 3, 4 and 5 in the order of the plan. The founder's list of things only he can do is section 10 of the plan.

## Walk of a wave (real Chrome, real API)

From the repository root, with the database server running:

1. `npm run build -w @platform/backend`, then in `apps/web` `npm run build:kit`.
2. A database whose name ends with `_test`: `DATABASE_URL=.../app_w1_walk_test npm run db:setup` with `NODE_ENV=development` (the development legal texts open the registration), then the demo catalogue: `node apps/backend/dist/cli/content/demo.js C:/project/vyora-lab/kit-cinematic --clips C:/project/vyora-lab/episodes/rang-pepel --clips C:/project/vyora-lab/outputs/recipe` (README in `apps/backend/src/cli/content`).
3. In `apps/web`: `ACCOUNT_DATABASE_URL=<that database> ACCOUNT_SERIES=<address part of a series as the site shows it, e.g. demo-the-name-on-the-will-gtep5r> REAL_API_ENV_DIR=<folder with the .env of the API> npx playwright test -c playwright.real.config.ts`. The screens land in `docs/progress/wave-1/`.

## Local setup (Windows, no Docker)

Run in the repository root.

1. `npm ci`, then `npm run build:packages` and `npm run prisma:generate -w @platform/backend`.
2. Copy `apps/backend/.env.example` to `apps/backend/.env` and fill in the secrets as the file says.
3. `npm run db:start`: PostgreSQL 17 on port 54329, data in `.dev/pg` (role `app`; an old cluster with the role `vyora` is kept in `.dev/pg-vyora-role-2026-12-19`). It keeps the window open.
4. `npm run db:setup`: creates the database of `DATABASE_URL` in UTF-8, applies the migrations, creates the job queues and writes the reference data. It can run again at any time. An older database that is not UTF-8 is refused: drop it first if nothing in it is needed.
5. `npm run dev:backend` and `npm run dev:web`.
6. Register in the app, confirm the address, then `npm run grant-owner -w @platform/backend -- <email>` makes that account the first owner.

After a change in `schema.prisma` or `prisma/sql`: add a migration, then `npm run db:check` and `npm run db:verify`. Details are in [docs/DATABASE.md](docs/DATABASE.md), section 6.
