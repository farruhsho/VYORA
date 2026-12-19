# DASTOVIA — Test results

Newest run first. Every line was run and its result read; nothing is copied from a package report.

## 2026-12-19, integration of wave 2, second part (after merging the PC's WIP)

Same machine and database as the first part.

| Command | Result |
|---|---|
| `npm run lint --workspaces`, `npm run typecheck --workspaces` | exit 0 |
| `node scripts/check-routes.mjs --wave 2` | ok |
| contracts `npm test` | 40 passed |
| backend `jest --maxWorkers=2` | 69 suites, 852 tests: 847 passed, 5 failed in `risk.service.spec` (its stub had no `DevicesService.byId`); after the fix `jest src/modules/security src/modules/auth` 40 of 40 |
| backend `npm run test:e2e` | 8 passed |
| web `vitest run` | 55 files, 437 tests passed |
| mobile `dart format`, `flutter analyze`, `flutter test --concurrency=2` | unchanged, no issues, 208 passed |

## 2026-12-19, integration of wave 2, first part (cloud session, branch `wave2-integration`)

Machine: Linux cloud container, 4 cores, 15 GB. Node 22.24, PostgreSQL 17 from `embedded-postgres` on port 54329 in a cluster initialised with `--locale-provider=builtin --locale=C.UTF-8` (with the C locale Cyrillic search fails, K-017), FFmpeg of the system, Flutter 3.38.7. Environment of the CI job (`NODE_ENV=test` and its secrets).

| Command | Result |
|---|---|
| `npm ci`, `npm run build:packages`, `prisma generate` | exit 0 (213 enums up to date) |
| `npm run db:check -- --keep --db app_proof_test` | exit 0: 221 tables, 152 triggers, 231 checks, 751 indexes |
| `node apps/backend/prisma/sql/reward-limit.proof.mjs --db app_proof_test` | exit 0 |
| `prisma migrate deploy` (0001 to 0007), `npm run db:verify`, `npm run jobs:ensure` | exit 0; 152 triggers, 62 functions, 213 enums compared; 56 queues |
| `node scripts/check-routes.mjs --self-test` and `--wave 2` | passed; 866 routes, 242 bound, 132 called by clients |
| `npm run lint --workspaces` and `npm run typecheck --workspaces` | exit 0 |
| contracts `npm test` | 40 passed |
| backend `jest --maxWorkers=2` | 69 suites, 845 tests passed |
| backend `npm run test:e2e` (built API) | 8 passed |
| web `vitest run` | 54 files, 434 tests passed |
| web `next build` | exit 0 |
| mobile `node tool/generate.mjs --check`, `dart format`, `flutter analyze` | current, unchanged, no issues |
| mobile `flutter test --concurrency=2` | 204 passed |
| GitHub CI of PR #1 | Mobile (Android) and iOS green; see the PR for the Node job |

Not run here: the walks in real Chrome against the real API (`playwright.real.config.ts`: journey, account, monetization), because the demo catalogue needs the lab clips on the founder's PC; `flutter build apk` (CI builds it).

## 2026-12-18, integration of wave 1 (integrator)

Machine: Windows 11, 16 GB shared with a GPU job and other sessions. Every heavy command ran through `node scripts/heavy.mjs`. PostgreSQL 17 of `scripts/dev-db.mjs` on port 54381 (my own cluster, because 54329 is held by another session, K-011).

| Command | Result |
|---|---|
| `npm run build:packages` | exit 0 (contracts and design tokens; 213 enums up to date) |
| `npm run db:check` | exit 0: init plus 4 SQL files twice; 221 tables, 152 triggers, 231 checks, 751 indexes |
| `npm run db:verify` | exit 0: migrations 0001 to 0006 equal the sources (3148 columns, 908 constraints, 751 indexes, 152 triggers, 62 functions, 213 enums) |
| backend `tsc --noEmit` | exit 0 |
| backend `eslint src test prisma scripts` | exit 0 |
| backend `jest --maxWorkers=2` (real PostgreSQL 17, real FFmpeg) | 48 suites, 617 tests: 616 passed, 1 failed (`catalog.spec`, the test assumed an app without the studio). Test adapted, rerun of `catalog.spec`: 27 of 27 passed |
| backend `jest --config test/jest-e2e.json` (built API) | 8 of 8 passed |
| backend `nest build` | exit 0 |
| web `eslint .` | exit 0 |
| web `next typegen && tsc --noEmit` | exit 0 |
| web `vitest run` | 41 files, 354 tests passed (after the fixes of this run: see the log below) |
| web `next build` (production, own build folder) | exit 0 |
| web `npm run build:kit` | exit 0 |
| mobile `node tool/generate.mjs --check` | 11 generated files are current |
| mobile `flutter analyze` | No issues found |
| mobile `flutter test` | 154 passed |
| Demo catalogue, `node dist/cli/content/demo.js` with the clips of «РАНГ: ПЕПЕЛ» and the recipe tests | 3 titles public, 18 episodes encoded and published, 114 files, all `is_test` (0 real). One HLS encode failed with `x264 malloc failed` (memory pressure) and passed on the retry |
| Walk, `npx playwright test -c playwright.real.config.ts` (real Chrome, built API, seeded database `app_w1_walk_test`) | walk-phone and walk-desktop 12 of 12, then 24 of 24 with `--repeat-each=2`; account 15 of 15 (after the fixes below). The full run before the last fix: 26 of 27, the one failure was a timing race of the test, fixed |

**Fixed during the walk:** the account link and the continue card had an `aria-label` that did not contain the visible text (axe `label-content-name-mismatch`, WCAG 2.5.3); the action button of a banner was 36 px high (QUALITY_BAR 2 asks 44). The account walk waited for second 8 of an episode that lasts 9 s, so the episode ended first; it now waits for second 8 or the middle of a shorter episode.

**How to run the walk:** see the top of `apps/web/playwright.real.config.ts`. Screens: `docs/progress/wave-1/`.
