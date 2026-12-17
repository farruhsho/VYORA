# DASTOVIA — Test results

Newest run first. Every line was run and its result read; nothing is copied from a package report.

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
