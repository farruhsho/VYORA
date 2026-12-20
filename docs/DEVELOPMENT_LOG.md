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

## 2026-12-19: integration of wave 2, first part (cloud session, branch `wave2-integration`)

- **Start:** `main` at `aca685a`. The wave 2 packages are on GitHub (`e9882fc`); the integrator's uncommitted work on the founder's PC (21 files, saved there as a WIP commit) is not, so this branch starts without it.
- **Found green before any change:** type-check, lint, `db:check`, the proof of 15 unlocks with 40 connections, `db:verify`, `check-routes --wave 2`, backend 844 tests, web 434, mobile 204. The W1-X leftovers (route check, `analytics.rollup`, `rights.expire`, `rights.warn`) were built and registered already (K-010 closed).
- **K-015:** `likeCount`, `isLiked` in `EpisodeListItem`, `freeEpisodeCount` in `FeedItem`; the temporary `ahead-of-contract.ts` types are gone, its spec is `likes-and-free-counts.spec.ts` and checks the route answers. The web episode screen shows the heart with its state and count from the list. Arabic `errors.json` (draft). The web sends `X-Install-Id` since W1-X.
- **K-011:** migration `0007_edit_versions` (`version` on `series` and `episodes`, default 0), `expectedVersion` in both update requests, `version` in both details, VERSION_CONFLICT on both routes. `edit-versions.ts` reads the real column.
- **CI:** `scripts/check-routes.mjs --self-test` and `--wave 2` after `build:packages`.
- **Environment finding (K-017):** on a Linux cluster initialised with the C locale `lower()` leaves Cyrillic upper case and Cyrillic search finds nothing; this run used a cluster initialised with `--locale-provider=builtin --locale=C.UTF-8`.
- **Not done:** the walks in real Chrome against the real API (they need the demo catalogue made from the lab clips on the founder's PC), `flutter build apk`, iOS, the remaining change requests of the wave 2 packages (wallet lock for ads, `users` methods for reward countries, plan id of an entitlement), the walk of the Android app.
- **Files:** `packages/contracts/src/{catalog,admin}.ts`, `routes/admin.routes.ts`, `apps/backend/prisma/{schema.prisma,migrations/0007_edit_versions}`, `apps/backend/src/modules/{catalog,discovery}/**`, `apps/web/src/features/watch/WatchScreen.tsx`, web fixtures and e2e stubs, `apps/web/src/i18n/messages/ar/{errors.json,index.ts}`, `apps/mobile/lib/generated/models.g.dart`, `apps/mobile/test/support/catalog_json.dart`, `.github/workflows/ci.yml`, docs.
- **Tests:** `docs/TEST_RESULTS.md`, 2026-12-19.

## 2026-12-19: integration of wave 2, second part (cloud session, branch `wave2-integration`)

- **Merged** `wave2-wip-from-pc` (`df26512`, the integrator's unfinished work from the founder's PC: ad-free plans, risk decisions stored with their points, client-attested views in either order, licences, Android money screens). Conflicts: CI had the route check twice (one kept); `rewarded-unlocks.service.ts` keeps the wallet lock and `AdFreePlans`.
- **Tests of the WIP finished:** its rule that an app attempt without a device is refused (BR-540) failed 29 ad tests, because the service channel of the specs sent no install id; the channel now sends the client's, as every app request does. Its rule that a proof for another person's session flags the owner of the session (only the owner's client knew the session id; the `user_id` beside it is client text; BR-546) replaced the old spec, which flagged the named account.
- **Change requests of W2-2:** `WalletService.holdCoinMovements` (the wallet's row lock without creating a wallet) for the ad unlock; `AccountsService.rewardCountry`, `setRewardCountry`, `activeSince` for `RewardCountries`; `DevicesService.byId` for `RiskService`.
- **Change request of W2-4:** `planId` in `PremiumEntitlement`; the web's `planOf` uses it.
- **Files:** `apps/backend/src/modules/{ads,auth,wallet,security,billing/subscriptions}/**`, `packages/contracts/src/monetization.ts`, `apps/web/src/features/{premium,store}/**`, `apps/mobile/lib/generated/models.g.dart`, mobile tests, docs.
- **Tests:** backend 69 suites, 852 tests (the last run had 5 failures in `risk.service.spec`, which stubbed the old read; fixed and rerun: security and auth 40 of 40), backend e2e 8, web 55 files 437 tests, contracts 40, mobile 208, lint and type-check of all workspaces, `check-routes --wave 2`.

## 2026-12-19: integration of wave 2, third part, and the deployment (cloud session, branch `wave2-integration`)

- **Reports of the packages** came from the PC (`wave2-assets/reports/`, branch `wave2-assets-from-pc`). Each change request was checked against the code; several were done already (access specs of W2-1, modules in AppModule, the Unlocked tab, the admin menu flags, the route check).
- **Ads (W2-6, W2-2):** `adConsent` travels with the ad session; a consent region refuses only without an answer, which is kept as a PERSONALIZED_ADS consent record; the offer has `consentRequired` beside the real blocks; the ad config returns the placements there. `SettingsService.flagInTx`, `AccountsService.findActive({ tx })`, `DevicesService.accountsOnDevice`, the offer gate as an option of `access.resolve`.
- **W2-1:** `UnlocksService.coinUnlocksOf` for the refund of a removed episode.
- **W1-X:** migration `0008_statistics_indexes_and_saves` (saves per title and day, BRIN indexes on `episode_unlocks.created_at` and `watch_history.started_at`, a partial index on `rewarded_unlocks.unlocked_at`).
- **Billing (W2-4):** a pass that does not renew is sold without renewal terms; settling a plan in GRACE or ON_HOLD pays its own provider, another one answers INVALID_STATE.
- **Owners (W2-5):** kernel ports `OWNER_ALERTS` and `AUDIT_CHAIN_CHECK`; ad networks and placements, payment providers and routes, roles and the reset of a staff member's second factor mail every owner; the nightly chain check is recorded for A31.
- **Web (W2-4, W2-3, W2-5):** money projects of the real Playwright config, the player after an unlock, `PAYMENT_ORIGINS` in `form-action`, plan checkout errors, staff namespaces, 44 px targets, Arabic access texts.
- **Deployment:** Dockerfiles of the API and the web, `docker-compose.staging.yml` (PostgreSQL 17 with a UTF-8 locale, migrate step, API and workers, web, Caddy), `deploy/staging.env.example`, `npm run bootstrap-owner`, `docs/DEPLOYMENT.md`. The images were not built here (no Docker daemon).
- **Not done:** W2-3.2, W2-5.3 (U-01), W2-6.6 (`google_mobile_ads`, waits for the founder), W1-X.9; the browser walks (no browser can be downloaded in the cloud container) and the Android emulator (no KVM).

## 2026-12-20: first Docker build of the staging stack (cloud session, branch `fix/docker-first-build`)

- **Built** `apps/backend/Dockerfile` and `apps/web/Dockerfile` and started `docker-compose.staging.yml` with `STAGING_DOMAIN=localhost`. The cloud container could not reach the Debian mirrors, so the `apt-get` step of the runtime stages was skipped for this run only (a local copy of the Dockerfiles); the files in the repository are unchanged.
- **Result:** `migrate` applied 0001 to 0008, made 56 queues and seeded; API, scheduler, both workers, web and Caddy healthy; `/api/v1/health/ready` ok; about 750 MB RAM idle. `bootstrap-owner` made the owner.
- **K-020 fixed:** sign-in answered 500 (`ck_security_events_values`), because an empty `DEV_COUNTRY_CODE` from compose was read as the country `''`. `AppConfig.get` now reads `''` as not set. New `src/config/app-config.service.spec.ts` fails without the fix.
- **Walked over HTTP after the fix:** owner sign-in, TOTP enrollment, admin API (integrations, payment providers, reward policies, plans, products, settings, legal documents), the admin pages economy, rewards, ads, subscriptions, settings, audit, and a second sign-in with the TOTP challenge. `GET /admin/users` is in the contract but not bound in the API (404); the web does not use it.
- **Tests:** backend 865 tests, 815 pass; the 50 failures are the same on `main` in this container and come from the missing FFmpeg (`spawn ffmpeg ENOENT`).
- **Files:** `apps/backend/src/config/app-config.service.ts`, `apps/backend/src/config/app-config.service.spec.ts`, `docs/DEPLOYMENT.md`, `docs/KNOWN_ISSUES.md`, `docs/DEVELOPMENT_LOG.md`.
- **QA walk on the stand (same day):** demo catalogue imported with `demo.js` from the clips of `wave2-assets-from-pc` (posters cut from frames of those clips, a quiet test score). Checked over HTTP as guest, viewer and owner: registration (weak password, repeated address, under-age refused correctly), sign-in, wrong password, device limit (`DEVICE_LIMIT` after several sign-ins of a free account, by design), home and feed, search in Russian (case-insensitive Cyrillic works), series and episode pages in Russian and English, 10 free episodes and episodes 11 and 12 locked at 40 coins, HLS playback of a free episode (manifest, variant and first segment), locked playback refused, like and unlike with counts, coin unlock refused without coins and with a stale price, store and plan checkout, rewarded ads (awaiting configuration, coin rewards switched off), the admin API and pages.
- **K-021 fixed:** `/ru/series/<latin slug>` answered 500 (Cyrillic slug unencoded in the Location header). **K-022 open:** search and the home screen disagree about titles in another original language.
- **Payments on the stand:** FreedomPay, Finik and KICB have web routes for KG, all switched off and without credentials, so the store answers `NOT_IN_REGION`. Without an edge that sets a country header no country is known at all; for a test stand in Kyrgyzstan `DEV_COUNTRY_CODE=KG` makes the region rules apply.
- **Files:** `apps/web/src/lib/seo/catalogPage.ts`, `apps/web/src/lib/seo/seo.test.ts`, `apps/web/src/app/[locale]/(viewer)/series/[slug]/episodes/page.tsx`, `docs/KNOWN_ISSUES.md`, `docs/DEVELOPMENT_LOG.md`.

## 2026-12-20: local test stand, QA pass and the Video Studio MVP (branch feature/video-studio)

- **Local stand** on the founder's PC from main + PR #2 (worktree `C:/project/dastovia-local`, outside the repo): embedded Postgres 17 in UTF-8 (ru-RU), API on 4000, web on 3000 (dev mode because of K-028). 11 published titles (7 series, 4 films) imported through the real upload path. QA pass by 12 agents with a second verifying run: 19 bugs, recorded as K-027 to K-036. ADMIN-1 (studio projects 404) is fixed by this branch.
- **Tears reshoot of РАНГ: ПЕПЕЛ e01** with free local models (FLUX.2 klein keys, Wan 2.2 5B, LatentSync): shots s11a, s10a, s03b; cut 3 in the lab.
- **Video Studio design** (workflow `wf_2496223a-cb3`): scouts, 3 designs, judge, spec and 6 work packages: `docs/design/VIDEO_STUDIO_SPEC.md`, `docs/design/VIDEO_STUDIO_PACKAGES.json`. Decisions D-035 to D-038.
- **Video Studio build** (workflow `wf_929c9ebc-dee`, 18 agents, each package implemented, reviewed adversarially and fixed):
  - WP-1 `apps/backend/src/modules/ai`: registry, gateway (estimate token, one job per take, budget reservation, quota, kill switch), prompt safety (real-person list, minors in en and ru), dispatch/poll/import/reconcile/sweep handlers, dev-mock adapter, routes, `prisma/seed/ai-registry.ts`.
  - WP-2 `ai/adapters/comfyui`: local ComfyUI adapter (FLUX.2 klein and Wan 2.2 5B graphs, GPU lock, error mapping) and `packages/contracts/src/video-studio.ts` (recipe, presets incl. safe tears, prompt lint).
  - WP-3 `modules/studio/story`: projects, episodes, script versions, scenes, G1/G4 decisions, pipeline counts.
  - WP-4 `modules/studio/shots`: shots, prompt, generateShot/generateScene with G1/G2 checks, takes, selectTake.
  - WP-5 `apps/web/src/features/video-studio`: Composer, ModelPicker/ModelCatalog, Stage, TakesGrid, QueueDrawer, GpuChip, Dropzone, i18n `studio`.
  - WP-6 screens: episode board, project page, `/studio/generate`, `/studio/queue`, `/studio/models`, `/admin/ai/models`, i18n `studioScreens`.
- **Wiring (orchestrator):** AppModule imports AiModule, StudioStoryModule and StudioShotsModule; seed calls seedAiRegistry; env `COMFYUI_GPU_LOCK_PATH`; contracts `AiEstimate.etaSec` and `StudioPipeline.counts` (optional); nav (Генератор, Очередь GPU, Модели, admin AI models ready); namespaces studio and studioScreens; dev kit section.
