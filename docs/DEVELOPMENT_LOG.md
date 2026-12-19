# VYORA — Development log

Newest entries at the bottom. Each entry: date, session, what changed, files, tests.

## 2026-12-16: session 1 (orchestrator)

- Inspected the repo: an untouched `flutter create` template, no git. Toolchain: Node 24.11, npm 11.6, Flutter 3.38.7, Dart 3.10.7, Android SDK 36, FFmpeg (2025-12 build), Python 3.13 and git 2.51. Missing: Docker, Postgres, Redis, pnpm and the gh CLI.
- Verified that `embedded-postgres` starts a real Postgres server on this Windows machine.
- `git init -b main`. Moved the Flutter template to `apps/mobile`. Saved the founder brief to `docs/FOUNDER_BRIEF.md`.
- Launched workflow `vyora-discovery` (`wf_9fba524e-db6`): 7 research agents, the PRD and business rules, brand + design tokens, screen specs, then the architect (schema, contracts, architecture docs) and adversarial review + fix, then the research synthesis.
- Added the resume protocol (`CLAUDE.md`), `PROJECT_STATUS.md`, `NEXT_STEPS.md` and `docs/{DECISIONS,TASKS,RISKS,KNOWN_ISSUES,MASTER_PLAN,DEVELOPMENT_LOG}.md`.
- Foundation scaffold, part 1 (commit `ac70551` + CI):
  - Root workspace, `.editorconfig`, `.gitattributes` (LF), Prettier.
  - `apps/backend` NestJS core.
  - `apps/web` from `create-next-app@16.5.2` (Tailwind 4.3 via `@tailwindcss/turbopack`, cacheComponents on).
  - Dev DB script verified.
  - Installed 1228 packages, with `@vyora/*` workspace deps deferred until `packages/contracts` and `packages/design-tokens` exist.
  - `apps/backend/.env` was generated locally with random secrets and is gitignored.
- Founder asked that the design be made in **Claude Design** (now Claude's Design System and Design canvas artifact types). Prepared workflow `vyora-claude-design`.
- Founder asked to push progress to git for cross-session and cross-account continuity. The remote `github.com/farruhsho/vyora` doesn't exist yet. Everything is committed locally.
- Founder added two briefs (saved verbatim as `docs/FOUNDER_BRIEF_2_VIDEO_TOOLS.md` and `docs/FOUNDER_BRIEF_3_SECURITY_SCALE_SEO_GROWTH.md`). They're tracked as milestones M9 and M10 in `docs/TASKS.md`.
- Hardware for the video and AI tests: NVIDIA RTX 4070 Laptop GPU (8 GB VRAM, driver 592), 16 GB RAM, i7-13650HX. No Docker and no WSL distro, so tools are isolated in per-tool venvs and folders under `C:/project/vyora-lab/` (outside the repo).

## 2026-12-17: chief architect, review fixes and collected requests

- **Review fixes** (ARCHITECTURE section 27): sessions, guests, time zones, rate limits, settings, jobs, environment, design documents, colours of charts and focus ring in the design tokens.
- **Collected requests** of research, law, finance and the tool tests (`.claude/workflows/amend-requests.md`, ARCHITECTURE section 28). Decisions D-022 to D-030, rules BR-418, BR-521, BR-627, BR-727, BR-728, risks R-010 to R-018, issues K-003 to K-009.
- **Database:** migration `0005_collected_requests`. Columns for the free-episode rule, the focus of a picture, ads without a proof, notes of a provider. Stricter: steps of an approval, sum of refunds, NULL in CHECKs, addresses of marketing links. Default of an ad unlock 72 hours, of an episode 40 coins.
- **Contract:** 866 routes. New settings, `defaultFreeEpisodeCount`, `adProofLevel`, route `media.setAssetFocus` (planned, not bound).
- **CI:** runs `db:check`, the proof of the 15 unlocks with 40 connections, and `npm run audit:prod` (4 high advisories in the Prisma command line are accepted until 2027-03-01, K-003; before, the step could only fail).
- **Local databases** `app_dev` and `app_test` had the encoding WIN1251 and no table. Recreated in UTF-8 with `db:setup`.
- **Found by the new tests:** in the trigger for ads without a proof a table alias had the name of a variable, so an allowed network could never have opened an episode. Fixed before the migration was committed. All functions were searched for the same mistake: no other.
- **Tests:** RESULTS

## 2026-12-18: brief 7, production without Claude

- **Brief 7** saved as `docs/FOUNDER_BRIEF_7_MODELS_INDEPENDENCE.md`; decisions D-031 to D-034. The founder chose free only (D-032) after first approving USD 50.
- **Facts checked 2026-12-17:** Qwen4-Max, Qwen-Image-3.0 and -Pro, Wan 3.0 and Prime, HappyWan and Prime are hosted only. Qwen4-35B-A3B is open (Apache-2.0) but its smallest GGUF set is 21.27 GB and does not fit this laptop. "Qwen 4.5" and "Qwen 2.2" do not exist. The newest small open Qwen text models are Qwen3.5 9B and 4B.
- **Workflow `dastovia-brief7`** (run `wf_ac30af38-c75`, 8 agents): registry (58 models), profiles, router and runner (`production/dastovia_production`, `production/dp.py`), skills, Character Bible, benchmark plan; adversarial code and fact reviews (40 findings), all critical and major fixed.
- **Files:** `production/**`, `AGENTS.md`, `QWEN.md`, `docs/research/models-brief7-2026-12.md`, `docs/series/rang-pepel/CHARACTER_BIBLE.md`, `.gitignore` (Python caches).
- **Tests:** `python -m unittest discover -s production/tests -t production`: 91 OK. `python production/dp.py validate`: exit 0 (registry, profiles, authorizations, 7 tasks files).
- **Not done:** no hosted call (free only, no key); no local text model (no runtime, no disk); the comparison report waits for the benchmark after the series.

## 2026-12-18: integration of wave 1 (integrator)

- **Packages integrated:** W1-1 media and rights, W1-2 catalog, studio core and publication, W1-3 access and playback, W1-4 discovery, engagement and the content importer, W1-5 web viewer and account, W1-6 Android viewer. Their work of 2026-12-17 and the night was uncommitted in the worktree; this commit carries it.
- **Wiring:** `app.module.ts` registers Media, Catalog, Rights, Access, Engagement, StudioCore, Playback, Discovery and Publication by layer. `http-app.ts` keeps `/api/v1` for the contract routes below `/media` and leaves only the gate (`/media/v1`, `/media/public`) and `/media/download` outside. `config/logging.ts` redacts a token in any letter case; the exception filter logs `loggedPath`; tracing ignores gate requests, whose path holds the token.
- **Migration `0006_wave1_integration`:** `ck_gate_approvals_marketing` allows G5 to G8 of an uploaded episode without a project (BR-1001). Mirrored in `prisma/sql/002_growth_identity.sql` and in the comment of `GateApproval.projectId`. The test-only patches `allowGatesOfUploads` (W1-2, W1-4) are deleted.
- **Change requests applied:** domain event `episode.schedule-failed` (codes of the blockers), published by the catalog on SCHEDULE_FAILED; `MediaModule` exports `EpisodeMediaService`; discovery cards pass `focus` of a picture (S-12, read side).
- **Integration defects fixed:** `catalog.spec` "cannot be submitted while nobody can check the gates" assumed an app without the studio; it now empties the set of checks for that test and puts it back. Web: the account link and the continue card had an `aria-label` without the visible text (WCAG 2.5.3); a banner action was 36 px. The account walk waited for second 8 of a 9-second demo episode.
- **Walk:** `apps/web/playwright.real.config.ts` starts the built API and the kit build on a seeded test database; `e2e/journey.spec.ts` (new) walks start page, series, episode from the HLS gate, locked episode, search, film and feed on a phone and a desktop; `e2e/account.spec.ts` (W1-5B) walks guest, registration, merge, mail, second device and every account screen in three languages. Screens in `docs/progress/wave-1/`.
- **Demo catalogue** made with `demo.js` from the clips of «РАНГ: ПЕПЕЛ» and the recipe tests: 3 titles, 18 episodes, all files `is_test`.
- **Environment:** the shared PostgreSQL port 54329 is held by another session's process (BLOCKERS); this run used its own cluster on 54381 and stopped it at the end. `db:seed` writes the development legal texts only with `NODE_ENV=development`; without `apps/backend/.env` registration stays closed.
- **Not done:** VERSION_CONFLICT (K-011), handlers of `rights.expire`, `rights.warn` and `analytics.rollup` (K-010, S-7), `scripts/check-routes.mjs` (plan section 2), the contract fields of K-015, a walk of the Android app on a device.
- **Files:** `apps/backend/**`, `apps/web/**`, `apps/mobile/**`, `apps/backend/prisma/migrations/0006_wave1_integration`, `docs/{TEST_RESULTS,PROGRESS,BLOCKERS,KNOWN_ISSUES,TASKS,DEVELOPMENT_LOG}.md`, `docs/progress/wave-1/`, `PROJECT_STATUS.md`, `NEXT_STEPS.md`.
- **Tests:** see `docs/TEST_RESULTS.md`, 2026-12-18.

## 2026-12-19/20: integration of wave 2 (integrator, second account)

- **Start:** branch `wave2-integration` from the WIP commit `df26512` (worktree branch `claude/finish-work-other-account-28362c`). Not pushed, not merged.
- **Environment repaired:** `node_modules` was stale (workspace links and 9 backend packages missing), so `npm ci`. `.dev/pg` was an old cluster with the role `vyora`; it was moved to `.dev/pg-vyora-role-2026-12-19` and the cluster with the role `app` from the old worktree took its place. `apps/backend/.env` now points at `app` (old file kept as `.dev/backend.env.vyora-role-2026-12-19.bak`).
- **Baseline of the WIP:** typecheck clean, web 434/434, mobile 208/208, backend 821/850. All 29 failures came from the BR-540 rule `ads.no_device` (an app attempt without a device is refused) while the test sessions had no device.
- **Workflow `dastovia-wave2-integration` (`wf_e145e189-248`):** a shared stage (migration `0007_wave2_integration`, contract, kernel ports `AUDIT_CHAIN_CHECK` and `OWNER_ALERTS`, Dart client), then five areas (backend money, backend admin and billing, backend catalog, web, Android), each built, reviewed adversarially and fixed. 16 agents.
- **Change requests applied:** W2-1 (coinUnlocksOf), W2-2 (flagInTx, findActive, accountsOnDevice, offerGate, WalletStore.lock), W2-3 (upgrade credit columns, checkout texts), W2-4 CR1-CR6, CR8-CR10 (CR7 partly, K-020), W2-5 (audit chain port, owner alerts for ads, billing, MFA reset and role changes, staff namespaces, 44 px targets), W2-6 (adConsent, consentRequired, getAdConfig, google_mobile_ads with UMP and SSV). Wave 1 leftovers: K-011, K-015, S-7 saves, rollup indexes. `check-routes --wave 2` already ran in CI.
- **Integrator fixes:** content importer sends `expectedVersion`; role changes alert the owners; kernel tests ignore owner mails of earlier tests; contract comments on `version` and `paymentOption`.
- **Not done:** U-01 store SKUs (not scheduled), the real-API money walk and an emulator run with Google test ads (K-021), see KNOWN_ISSUES K-017 to K-024.
- **Tests (2026-12-20):** typecheck and lint clean; backend 868/868 (70 suites); web vitest 453/453 in reruns (one timing failure under load, K-022); contracts 44/44; mobile analyze clean, flutter test 232/232, `tool/generate.mjs --check` current; `check-routes --self-test` and `--wave 2` ok; `db:check` and `db:verify` ok.

