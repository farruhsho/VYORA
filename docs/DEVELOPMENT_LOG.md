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
- **2026-12-22, Cloudflare Tunnel:** `deploy/docker-compose.tunnel.yml` for a server without a public IP (the founder's own HPE DL380 Gen9): Caddy without published ports and HTTPS, `cloudflared` as a quick tunnel (`trycloudflare.com`, tests only) or a named tunnel (`CLOUDFLARE_TUNNEL_TOKEN`). Checked on the sandbox stand with a container that calls Caddy as `cloudflared` does: health, pages, `Secure` cookies and the https CSP work, and two `Cf-Connecting-Ip` values reach the API as two addresses. The tunnel itself was not started (the cloud container cannot reach Cloudflare). Guide: `docs/DEPLOYMENT.md`, "Behind a Cloudflare Tunnel".

## 2026-12-20: watching without an account, rewarded ads for guests behind an owner switch (D-035)

- Founder: «чтобы можно было смотреть без регистрации». Guests already browse, play free episodes, like, keep «Мой список» and progress on the server (guest session), and these move into the account at the merge (BR-752).
- New: a guest may open a locked episode or film with one verified rewarded ad, only while `guest.rewarded_unlocks_enabled` is on (default off, BR-757). Table `guest_ad_unlocks` (migration `0011_guest_ad_unlocks`), service `ads/guest-rewarded-unlocks.service.ts`; the four rewarded-ad routes take guests; the offer of the locked sheet has a real quota for such a guest; grants read live guest unlocks, and an account reads those of its merged guest session; the AdMob callback routes a guest session id to the guest service; the device cap counts accounts and guests together.
- Web: the locked sheet shows «Посмотреть рекламу и открыть серию» first for such a guest, then the optional account, and «Для покупок нужен аккаунт» when coins or plans are offered.
- Stand: the switch was turned on through SettingsService (audited, reason TEST). Production keeps it off until the founder decides (D-035).
- Tests: backend `guest-rewarded-unlocks.spec.ts` 6/6, related ads/access specs 50/50, rewarded-unlocks spec green; web `media.test.tsx` and `features/access` 45/45. `users.spec.ts` data export (zip parsing) fails independently of this change.

## 2026-12-20: local test stand, QA pass and the Video Studio MVP (branch feature/video-studio)

- **Local stand** on the founder's PC from main + PR #2 (worktree `C:/project/dastovia-local`, outside the repo): embedded Postgres 17 in UTF-8 (ru-RU), API on 4000, web on 3000 (dev mode because of K-031). 11 published titles (7 series, 4 films) imported through the real upload path. QA pass by 12 agents with a second verifying run: 19 bugs, recorded as K-030 to K-039. ADMIN-1 (studio projects 404) is fixed by this branch.
- **Tears reshoot of РАНГ: ПЕПЕЛ e01** with free local models (FLUX.2 klein keys, Wan 2.2 5B, LatentSync): shots s11a, s10a, s03b; cut 3 in the lab.
- **Video Studio design** (workflow `wf_2496223a-cb3`): scouts, 3 designs, judge, spec and 6 work packages: `docs/design/VIDEO_STUDIO_SPEC.md`, `docs/design/VIDEO_STUDIO_PACKAGES.json`. Decisions D-041 to D-044.
- **Video Studio build** (workflow `wf_929c9ebc-dee`, 18 agents, each package implemented, reviewed adversarially and fixed):
  - WP-1 `apps/backend/src/modules/ai`: registry, gateway (estimate token, one job per take, budget reservation, quota, kill switch), prompt safety (real-person list, minors in en and ru), dispatch/poll/import/reconcile/sweep handlers, dev-mock adapter, routes, `prisma/seed/ai-registry.ts`.
  - WP-2 `ai/adapters/comfyui`: local ComfyUI adapter (FLUX.2 klein and Wan 2.2 5B graphs, GPU lock, error mapping) and `packages/contracts/src/video-studio.ts` (recipe, presets incl. safe tears, prompt lint).
  - WP-3 `modules/studio/story`: projects, episodes, script versions, scenes, G1/G4 decisions, pipeline counts.
  - WP-4 `modules/studio/shots`: shots, prompt, generateShot/generateScene with G1/G2 checks, takes, selectTake.
  - WP-5 `apps/web/src/features/video-studio`: Composer, ModelPicker/ModelCatalog, Stage, TakesGrid, QueueDrawer, GpuChip, Dropzone, i18n `studio`.
  - WP-6 screens: episode board, project page, `/studio/generate`, `/studio/queue`, `/studio/models`, `/admin/ai/models`, i18n `studioScreens`.
- **Wiring (orchestrator):** AppModule imports AiModule, StudioStoryModule and StudioShotsModule; seed calls seedAiRegistry; env `COMFYUI_GPU_LOCK_PATH`; contracts `AiEstimate.etaSec` and `StudioPipeline.counts` (optional); nav (Генератор, Очередь GPU, Модели, admin AI models ready); namespaces studio and studioScreens; dev kit section.

## 2026-12-21: store listing pack (track LISTING, D-037)

- `docs/store/`: README.md (every field and file, ru then en), GOOGLE_PLAY.md, APP_STORE.md, STORE_RELEASE_CHECKLIST.md (owner steps: accounts, D-U-N-S, agreements, where each key goes). Graphics in `docs/store/assets/` made by `docs/store/tools/*.mjs` from the stand as a guest on phone viewports: Play icon 512, feature graphic 1024x500 ru/en from real frames of «РАНГ: ПЕПЕЛ», 7 phone shots 1080x1920 per language, Apple icon 1024 without alpha, 7 shots per language at 1206x2622, 1320x2868 and 1284x2778, captions in Playfair Display and Inter.
- Listing texts now hold whatever the guest-unlock switch says (D-035); App Store keywords no longer repeat words of the name and subtitle; file names in the docs match the JPG assets; the required Apple screenshot class is the 6.3" "Dynamic Island, medium" set.
- Web: new public support page `/[locale]/support` (ru, en; `src/features/legal/support.ts`), the App Store support URL; added to the sitemap and the robots allow list. Contact address from `PUBLIC_SUPPORT_EMAIL`, an honest note while it is unset. ESLint clean, `tsc` clean for these files, 200 on ru and en.
- Legal: privacy and terms still show the development placeholder; the drafts are seeded unpublished for the lawyer (R-019). Risks R-020 (12 testers for 14 days on a personal Play account) and R-021 (screenshots from the web show coin wording; retake 06 from the native build).
- **Review fixes (same day):** the descriptions no longer promise playback speed or a quality picker (the app has neither; autoplay of the next episode stays); the App Review note and D-037 now say Google and Apple sign-in appear once the owner enables them, Google on iOS only together with Apple (4.8); App Privacy marks the install ID and country as linked to the user (`DeviceAccountLink`, `countryCode`); upload both `ios-6.9` and `ios-6.3` screenshot sets, since Apple's pages read two ways; R-021 covers the Play screenshots too (retake both stores' sets from the native builds); Russian subtitle «Мини-сериалы, созданные ИИ» (the suggested «снятые с помощью ИИ» is 33 characters, over the 30 limit).

## 2026-12-22: a picture for every episode, taken from its video (BR-114)

- **Why:** no episode of the local stand had a picture, so the grid of a series, the list in the player and the end cards showed grey tiles with a number.
- **Media worker:** the `THUMBNAILS` job (pipeline version 2) also takes one frame when the episode has no picture. `ffmpeg/frame-choice.ts` measures several frames for brightness, contrast, sharpness, skin tones and movement, and refuses black frames and title cards. `render/episode-pictures.service.ts` stores the frame as a normal asset with the rights of the video. It never replaces a picture that a person chose, follows the cut when an earlier one comes back, and goes with the video at a takedown. No migration.
- **Closed episodes:** the frame comes from the first third of the episode only, behind the first seconds, for free and closed episodes alike. The rules said nothing about these pictures before; BR-114 is new and waits for the founder's word.
- **Command:** `node apps/backend/dist/cli/content/pictures.js [--series <slug>] [--dry-run]` for episodes from before this step. On the local stand it made 39 of 39 pictures; a second run changed nothing.
- **Checks:** 21 new tests; the existing tests of media, rights, catalogue, import and publication pass. Seen on a phone viewport: grid, closed tiles, locked sheet, list in the player, card of the next episode.

## 2026-12-22: sign-up on one screen

- **Form:** `features/auth/RegisterForm.tsx` has one screen instead of three steps: email, password, month and year of birth, the two required documents, the optional news. The optional name is gone (the profile has it). The age gate, one box per document and the unticked news choice are unchanged (BR-1401, BR-1410, J-04).
- **After it:** the page goes straight back to `next`, for example the closed episode with its sheet open. The "account ready" page with a Continue button is gone; the question about the progress of this device (BR-750) still comes first when there is something to keep. The server already merges progress, history, list, likes and the live ad unlocks of the guest.
- **Phone:** the month is the list of the phone, the year is typed on digits, both can be filled in by the browser. Enter goes to the next field while something is missing. Text of a field is 16 px on phones, so an iPhone no longer zooms the page. An error of the server stands above the button and is scrolled into view.
- **Also:** new terms published while the form is open are asked for again instead of a dead end; a failed background refresh of the configuration no longer throws the filled form away. `SignUpTerms.tsx` is shared with the first sign-in with Google or Apple.
- **Closed episode, guest:** order ad, account, sign in. «Для покупок нужен аккаунт» now stands under the account button, before the price, so the price does not read like the price of the account.
- **Checks:** web unit tests of these parts, the server tests of the guest merge and of guest ad unlocks, and a walk on a phone viewport with a stubbed sign-up answer (no account was created on the stand). `e2e/account.spec.ts` and `e2e/monetization.spec.ts` follow the new form but were not run: they need a test API of their own.

## 2026-12-22: review fixes for the funnel, the sign-up and the episode pictures

- **Consent belongs to a version:** a tick for the Terms or the Privacy Policy now remembers the version that was on the page (`features/legal/DocumentConsents.tsx`). When a newer one arrives while the form is open, that box empties at once and the form says why. The same holds for the first sign-in with Google or Apple, which was a dead end before, and for the page that asks existing accounts for new terms.
- **Funnel, one person once:** a guest and the account that is used in the same browser are one person, known from `device_account_links`, also without a merge and without consent to statistics. An old account in a new browser is nobody new. The link that led here is still tied to a person only with consent; without it the source is «Неизвестно». On the local stand the new people of the last 7 days went from 501 to 438.
- **Visits without consent** are visits, not more people, and the page says so now. A visit whose person allows statistics later is no longer counted twice: the web sends a random `visitId` (memory of the page only), and the append-only table gets a copy that names the person (`linkedCopyId`).
- **Not an audience:** robots are recognised where consent is required too, visits of the team without consent are not stored, visits from the browser of a tester are marked as test. Phones of the make CUBOT are no robots.
- **New part «по подписке»** of «Открыли закрытую серию»: views of closed episodes with a plan.
- **Pictures (BR-114):** when another video takes the place of the current one, the picture taken from the old one goes at that moment, also when the new video gives no good frame or FFmpeg fails. The command clears such a picture as well.
- **Checks:** new tests for every point (sign-up, funnel over real HTTP, pictures), the related suites one file at a time, `tsc` of web and backend, `nest build`, the funnel over the real data of the stand read-only, and the change of terms in a browser with stubbed answers. The API of the stand needs a restart: until then it refuses landings with a `visitId`, so the sources of new visits are not recorded there.

## 2026-12-22: the way of a new viewer walked on the stand

- **Walked (Edge as a Pixel 7, raw touches, sound refused before the first tap):** clip link, episode 1 to its end, closed episode 2, test ad, episode 2, closed episode 3, real sign-up, merge question, back to episode 3, second test ad. 13 taps, about 2 minutes, of which 76 s are film and 25 s ads. The five accounts `qa-walk-*@dastovia.test` were marked as test accounts with `AccountsService.markAsTest`.
- **Fixed:** the sheet of the next closed episode is loaded ahead and kept the count from before the ad ("10 of 10" next to a toast that says 9). `UnlockProvider` now asks again for the other access answers after every unlock; new test in `features/access/test-ad.test.tsx`.
- **Open, for the founder:** for an account with 0 coins BR-204 puts "Buy coins" first, and on the stand that page says payment is not connected. The daily count of ads starts again at 10 after the sign-up (D-035 counts per account), while D-036 says 10 per person.
- **New API build:** a copy of `dist` on another port took the same walk without an error and stored the landing (204). The running API still refuses `visitId` (400) until it is restarted.

## 2026-12-22: the second admin wave is wired; the stand follows the network address; video moves to 14B

- **Wiring (orchestrator):** `FinanceModule`, `ModerationModule` and `RefundRequestsModule` in `app.module.ts`; menu entry «Воронка» (`/admin/funnel`); the viewer's `/support` page is linked. Migration `0014_people_directory_indexes`, `jobs:ensure` and `db:seed` ran on the stand and the API was restarted.
- **Walked** as the test admin on a desktop and a Pixel 7 viewport: expenses, reconciliation, tax rates, users, moderation, support, copyright, refund requests and security answer without an API error. Revenue and the funnel are for the owner only and correctly refuse this account; nobody has opened them as the owner yet.
- **Stand (local files, not in git):** `.dev/stand.mjs` runs the API and the web server and moves both to a new home address when the router gives one.
- **Launch:** `docs/LAUNCH_PLAN_RU.md`, plan with checked prices. TikTok is blocked in Kyrgyzstan, so the first clips go to Instagram Reels and YouTube Shorts.
- **Video:** D-038. First complete 14B clip on this laptop; quality and memory are open (K-027). `production/` still describes the 5B recipe; it changes once a 14B recipe is chosen.

## 2026-12-22 (midday): owner's way into the admin area, calm player, new cast

- **Admin sign-in:** staff without a second factor used to be told to sign out and in again, which led back to the same page without end. Now the codes are set up right there (`SecondFactorNeeded`, `Enrolment`) and the page opens. On a phone the setup opens the app with codes by a link instead of a QR code, and "copy" also works on plain http (`lib/clipboard.ts`). Walked on a Pixel 7 screen with a test staff account.
- **Player:** one shared "bars wanted" state for the whole strip (`VerticalVideoPlayer`): after they hide, the next episodes start without them, until a tap (D-040).
- **Account optional:** `LockedEpisodeSheet`, guest card of `Profile` (D-040).
- **Casting v2** in the lab, `episodes/rang-pepel/cast_v2` (D-039): 22 portraits, two looks per hero, FLUX.2 klein. `gpu.py` holds the lock and guards memory and disk. With `--fast-disk --reserve-vram 6 --disable-all-custom-nodes` ComfyUI needs about 5.5 GB of commit instead of 13, but the disk dips by about 8 GB while it runs.
- Tests: backend 97 suites, 1095 tests; web 80 files, 691 tests; tsc and eslint clean.

## 2026-12-23: the Video Studio joins the site branch (branch `feature/studio-happywan`)

- **Why:** the founder asked for HappyWan (Alibaba Cloud Model Studio, paid) in the Video Studio of the admin. The studio lived on `feature/video-studio`, without the site work of 20 to 22 December. The new branch is `feature/player-reels-ads` with `feature/video-studio` merged into it. This step holds no HappyWan code yet.
- **Numbers:** both branches had used the same ones. The site keeps D-035 to D-040 and K-027 to K-029. The studio's D-035 to D-038 are now D-041 to D-044, its K-027 to K-039 are K-030 to K-042.
- **Wan 2.2 TI2V-5B is gone from the laptop (D-038):** `installed: false` in `production/models/registry.json`. The seed switches such a model off also in a database that was seeded earlier, and takes it out of the default routing (`prisma/seed/ai-registry.ts`). There is no default video model now.
- **Found by reading, not by git:** the ComfyUI adapter was ready only with the files of both local models, so without the 5B weights the stills of FLUX.2 klein would have stopped too. Readiness is now asked per model (`adapter.types.ts`, `ai-adapter.registry.ts`, `ai-registry.service.ts`, `comfyui.adapter.ts`, `graphs.ts`).
- **QA issues of the studio branch** checked against the merged code: K-032 is fixed by the site branch, the sign-in buttons of K-035 exist; K-031, K-033 and K-037 are still open by reading.

### HappyWan at two sellers, server part (D-045)

- **Built:** adapters for fal.ai and Alibaba Model Studio (`modules/ai/adapters/happywan/`), the integrations `fal-ai` and `alibaba-model-studio` with a connection test that costs nothing, prices with a start and an end per region and resolution (`ai-prices.ts`, `studio` blocks in `production/models/registry.json`, the seed), the owner's limits per day and month (`ai-spend-limits.service.ts`, `ai.setBudget`), and the way of a paid take through estimate, reservation, dispatch, poll, import and settlement. Rules: `docs/design/VIDEO_STUDIO_SPEC.md` 9.10. No migration was needed.
- **Contracts:** `pricing` on the estimate items and on the model options, `HAPPYWAN` limits and `happyWanProblems()` (2 to 45 whole seconds, sound). The local models keep their rules.
- **Nothing was sent to a seller and nothing was paid.** The tests use a server on the same machine. Open points that only a real take can answer: K-043.
- **Tests** (first run of the merged branch as well, on a PostgreSQL of their own, port 54359): typecheck of backend and web, eslint, route check, contracts tests: clean. Backend, 29 suites of the AI gateway, the studio, the admin, the configuration and the money guards: 374 of 375 tests passed. The one failure was a wrong field name in a new test; it was fixed and passed in the next run. Last run of `test/ai` and `test/studio-shots`: 58 of 58. Web, 19 files: 255 of 255. Python runner: 91 of 91. Not run: the rest of the backend and web suites, the production builds, the browser tests, and the seed on a database with data of the founder.
- **Broken by the merge, fixed in 304e166:** the gateway tests relied on the 5B model as the default for video; they now bring their own.

### HappyWan at two sellers, screens (D-045)

- **Built** (`apps/web`): the keys of fal.ai and Alibaba in «Настройки платформы» → «Интеграции» (`features/integrations/VideoSellers.tsx`, `SellerParts.tsx`), the owner's limits per day and month at `/admin/ai/settings` (`features/spend-limits/`), HappyWan and HappyWan Prime in the generator and the shot composer (`features/video-studio/cloud.ts`, `CloudSections.tsx`, `CostDialog.tsx`, `FixLink.tsx`), honest states of paid takes in the cards and the queue, and «Видеостудия» in the menu of the admin. The generator now works on a phone. Rules: `docs/design/VIDEO_STUDIO_SPEC.md` 9.10, "Screens".
- **Found by the typecheck, not by a test:** the form of the limits sent no idempotency key, which the route requires. Fixed, and a test asks for the key now.
- **Found in the browser:** the registry keys already end with the version, so the list of models showed it twice; the same version tells HappyWan Prime apart in the take cards. Fixed; the test fixtures use the real keys now.
- **Walked** in Chrome on a stand of its own (the API and web server of this branch on ports 4110 and 3410, a fresh PostgreSQL on 54359, an owner made for the walk): menu, both keys forms (not filled in), limits set for real to 5 and 30 dollars, models, composer without a key and with a price, the question about the price, takes, queue; at 1366, 900 and 390 px. The last run found no error in the console, no refused request and no page wider than the screen. Two layout faults were found and fixed on the way: the takes were wider than a phone, and on a tablet they stood below the whole form.
- **Nothing was sent to a seller and nothing was paid.** No key was entered. The states "a key is there" and the takes were changed in the browser only.
- **Tests:** typecheck and eslint of the touched folders clean. Vitest: 29 files, 330 of 330 (studio, board, integrations, limits, settings, shell, navigation, i18n, economy); after the last layout fixes the studio, the board and i18n again, 16 files, 171 of 171. Not run: the other web suites, `next build`, the backend suites (no backend file changed), the page over plain http in a browser (unit test only).

### HappyWan at two sellers, fixes after the review (D-045)

Reviewers read the merged branch and named 12 faults. All 12 were real and are fixed.

- **No second payment from one click:** a manual retry stores its idempotency key with the retry (`staff_operations`), so a repeat gets the job as it is, also when the retried take has failed again. A paid confirmation works once: its hash is stored with the jobs, and another key with the same confirmation gets GONE. The browser repeats a paid start with the same key after 500, 502, 503, 504 and a cut answer too, not only after no connection: our web server says 503 when the API breaks off.
- **Limits:** one more second than the price is held for every take, because the seller bills the seconds of the finished file (5.04 for 5); the rest comes back. `costCapMicrosUsd` of a request now really blocks. A take that waits is not sent when the owner has lowered a limit below what is spent and reserved (`LIMIT_LOWERED`).
- **Last look:** the server looks at a cancellation, the switch, the price and the limits again after the pictures are prepared and directly before the request.
- **A paid video on an unknown host** is no longer given up at the first try: it is asked for every 5 minutes for 23 hours, and the card names the host. The check of the host stays as strict as it was (K-043).
- **Pictures:** a ratio above 8:1 is refused for free: before the price when the size is known, else before anything is sent. A side above 8000 pixels is made smaller instead of refused, and no step goes below 240 pixels on the short side.
- **Screens:** without a free video model the generator opens on no model and leads to HappyWan, instead of opening on a paid stranger or the test card and asking for ComfyUI. Failures are told by their code in the cards and in the queue. The question before a cancel says what the server does: a video that is already being made arrives and is paid.
- **Tests:** contracts 66 of 66 and the route check; backend 26 suites, 354 of 354 (AI, admin with the integrations, studio, kernel; on a PostgreSQL of their own on port 54359); web first run 294 of 296: one old test still expected a model without files as the default, and one new test showed that a hosted model without a known price could become the default. The composer now starts only with a model on our own machine; second run 25 files, 301 of 301. Typecheck of backend and web, eslint of the touched folders, `nest build` and `next build`: clean. `next build` ran for the first time on this branch. Not run: the other backend and web suites, the browser tests, a new walk in the browser. The four edited documents do not pass `prettier --check`; they did not before either.
- **Nothing was sent to a seller and nothing was paid.** The sellers in the tests are a server on the same machine.

### 2026-12-23: the instructions for shooting follow the recipe of episode 1 v2 (Wan 2.2 I2V A14B)

The local video model Wan 2.2 TI2V-5B and the LongLive LoRAs are deleted (D-038). Episode 1 of «РАНГ: ПЕПЕЛ» was shot again with Wan 2.2 I2V A14B: 30 shots, 69 s, lab folder `episodes/rang-pepel/e01_v2`. The skills, the registry and the workflows still described the old model. Now any agent, also without Claude, can shoot the next episode from them.

- **Skills** (`production/skills/`): `shoot-shot.md` is new: the five passes of `tools-series/shoot14b.py`, resume files, 576x1024 with 49 frames at 16 fps made into 73 frames at 24 fps, memory and disk, the GPU queue, slow motion and reversed clips (`retime.py`), iris colours (`iris.py`), enlarging (`up_esr.py`). `voice-and-lipsync.md` has the lip sync that keeps the real mouth in pauses (`lips.sh`, `lips_compose.py`), `edit.md` the cut from `edl.json`. `reshoot.md`, `shot-list.md`, `identity-qc.md`, `dub.md`, `still-prompt.md`, `write-episode.md`, `model-benchmark.md`, the README, `CONTEXT.md` and the shot lint follow. Numbers come from logs and code of the lab; what was not measured is called so.
- **Times from the logs:** 409 s a clip with 9.5 to 10.3 GB of free commit memory, 583 and 643 s with 4.7 to 5.9 GB; enlarging 35 to 80 s a clip. Lip sync score (SyncNet) 5 or more on 3 of 12 Russian and 6 of 12 English clips.
- **Registry:** `local-oss.wan@2.2-i2v-a14b-gguf-q5_k_m+lightx2v-4step` is pinned for `video.i2v`, with the seven files on the disk. The 5B entry is a candidate with a note about its history. No local model is left for `video.t2v`. The tool of the new entry is `python`, so the seed of the web studio leaves the row switched off: the ComfyUI adapter has no graph for it (K-048). No backend code was changed and no seed was run.
- **Runner:** a task for `shoot14b.py` has `"gpu": false`, because the script takes `GPU_LOCK.txt` itself and would wait for its own runner. The contracts are validated; the runner has not shot with them yet.
- **Benchmark 2026-12-film:** pipelines A, B and B-local are `blockedBy` (they pin the deleted model), and the contracts are built again without them: 76, 70 and 130 tasks, budgets as before. A must be built again for the present model before a free comparison can run.
- **Also:** the prompts of four `dastovia-*.js` workflows, the example of a rights note in `apps/backend/src/cli/content/README.md`, `production/STATUS.md`, `KNOWN_ISSUES.md` (K-027, K-048).
- **Checks:** `dp.py validate` (60 models, 7 task files) OK; `check_skills.py` OK (16 contracts in 14 skills); `test_tools.py` 12 of 12; `test_bench.py` 17 of 17; `build_contracts.py --check` and `make_planner_briefs.py --check` up to date; Python runner tests 91 of 91; syntax check of the four workflows. Not run, because a GPU job had the memory: backend and web tests, builds, the seed, any shot through the new contracts.
- **Open:** the lab's `LICENSES.md` has no section for `e01_v2` and still calls the A14B "not used"; the source of the two LoRA files and the hashes of the weights are not recorded; `demo-catalog.ts` writes Wan 2.2 TI2V-5B into the rights note of every demo clip, which is wrong as soon as clips of `e01_v2` go into the demo.

**Review of these instructions the same day** (read as somebody who shoots episode 2 with these files only; the numbers and commands were compared with the logs and scripts of the lab):

- **Would have stopped or spoiled episode 2:** (1) the tools of `e01_v2` read another format of `shots.json` than the one `e02` has, and stop with a KeyError; `shot-list.md` now says which tool reads which field, and `lint_shots.py` knows both formats (before: 60 errors on the list of episode 1 v2, now 0). (2) The skills, the context pack and two shooting workflows pointed to the first cast; they name the cast of D-039 now, with the looks in words. (3) The voice skill sent the reader to the old voices of Jorn and Ida. (4) The order from the key picture to the finished 1080x1920 file was spread over scripts with the folder of episode 1 written inside; `production/skills/README.md` has it as 12 steps with the commands, and says which parts are content of episode 1. The copy commands were tried in a scratch folder; the way as a whole was not run.
- **Wrong or not proven:** one sampling step took 57 to 211 s (not 63); the prompts have 57 to 86 words (not 72 to 80); no log supports "accepted by eye" for the lip syncs below 5. `lips.sh` ends with exit 0 after a failure and never uses the mode for beards. `clipqc.py` measures against the first cast. The parts besides the model files that must not be deleted are named (ComfyUI-GGUF, the own node, `cast_v2/gpu.py`).
- **Runner:** a task that starts `shoot14b.py`, `decode14b.py` or `locked.py` with `"gpu": true` is refused by the validator (it would wait up to 12 hours for its own runner); `lips.sh`, `retime.py` and `up_esr.py` need `"gpu": true`.
- **Web studio:** read again. The new entry stays switched off in the seed, no adapter graph matches it, and no default points to it.
- **Open:** K-049 (bible, scripts and voices of the first cast).

### 2026-12-23: the first walk through the Video Studio on the founder's data, and its fixes

The branch runs on the test stand of the founder's laptop (local branch `stand/studio`, the seed added 57 models and 121 prices and changed nothing else). Before he enters a key, the studio was walked in Chrome like the owner would use it, on a copy of his database with fake sellers on `127.0.0.1`: sign-in with the code, keys, limits, generator, prices, 13 states of a paid take, queue, a project up to a chosen take, at 1366 and 390 px. 22 findings, all looked at in the code.

- **Blocker, fixed and proven on the stand:** a finished, paid take did not open. The files come from port 4000, the site runs on port 3000, and Chrome treats two ports of an IP address as two sites, so the `Cross-Origin-Resource-Policy: same-site` of helmet blocked them. `kernel/storage/local-download.controller.ts` allows it now (the signed grant is the permission) and answers byte ranges, without which the time slider and the frame buttons did nothing. `byteRange()` moved from the media gate to `kernel/storage/byte-range.ts`. A stored video was opened and moved to its middle in Chrome from the site on both addresses (localhost and the home network).
- **Server:** the model pages said "no key" for a connected seller (they counted only the credentials of the provider, the key is in the integration); two finished takes whose file could not be fetched held both places of HappyWan for up to 23 hours (a paid take that the seller has finished no longer counts, money and import retries stay as they were); a last frame without a first one is refused before a price is given; takes carry their small picture; the checks of a script carry their values (`params`); 30 reference pictures everywhere.
- **Web:** a chosen picture is shown at once and enters the form after the check; prompt, model and pictures stay when the tab changes, when the panel grows and, in the sandbox, after a reload (`features/video-studio/draft.ts`: `sessionStorage` per person, no link, price or confirmation in it, deleted at sign-out); full screen and a bigger player; the still of a take instead of the word «Готово»; the test models are hidden; the queue shows prompt and time and is a list of cards on a phone; plain words instead of COMFYUI_URL, GPU and cfg; the limit message names what is needed; under «Утвердить её должен другой человек» the owner finds the setting `studio.allow_self_approval` (the rule and its default did not change); the `Cross-Origin-Opener-Policy` is sent only on https and on this computer, where browsers obey it.
- **Checks:** contracts 67 of 67; backend, touched files, 97 of 97; the download route 30 of 30 with the gate; web, touched folders, 38 files, 427 of 427; typecheck of all three and eslint clean. The new test for the places at the seller fails with the old count and with no count at all. Not run: the full suites, e2e, a second walk in the browser (follows on the stand).
- **Nothing was sent to a seller and nothing was paid.**
- **Trap found:** `apps/backend/.env` of a worktree wins over the test default, because loading `@prisma/client` puts it into the environment. Test runs in `C:/project/dastovia-studio` therefore went to the database server of the stand and left about 35 empty `app_tpl_*_test` databases there; `app_dev` was never touched. The `.env` of that worktree names the test port 54329 now.

### 2026-12-23: episode 1 of «РАНГ: ПЕПЕЛ» is finished and on the stand

- **Film** (lab, `episodes/rang-pepel/e01_v2`): 30 shots, 69.0 s, 1080x1920, 24 fps, Russian and English speech, -16 LUFS, true peak -1.7 dBFS after AAC. Two critics looked at the finished picture and sound and found 28 points, one of them a must (magenta lips for 0.4 s in a16). About 20 were repaired without a new shot: colours of lips and teeth, melted eyes, soft beards, a brown iris, a lamp that popped on, leftovers of the fan, the grey hand around the leaf, the camera for tall phones, the ring in the dark, the blast. The scripts are in `_tmp/last/`, the state before in `_tmp/before_final/`. A sceptic checked every repair; frames and measurements only, nobody has watched the film in motion with sound yet.
- **The quality check of the site did its work:** the import was refused (`video_black`: 1.1 s of black before the title, 0.5 s allowed). The ring starts 5 frames earlier now, is a third larger and bright enough to count as a picture; 0.42 s of black are left. The rule was not touched.
- **On the stand:** new film, English dub, 15 subtitles (13 of them machine drafts), poster, cover and episode picture. Opened as a guest in Chrome on a phone-sized screen: it plays, 69 s, both sounds and all subtitles are in the playlist, no console error. Episodes 2 and 3 still have the first cast.
- **Stand script** (`.dev/stand.mjs`, not in git): the site was down from 09:23 to 09:33, because the laptop got a new home address while the contracts package was older than the merged code, and the build for the new address failed. One build now serves every 192.168.x.x address, a new address needs only a restart, and a failed build brings the one before it back.

### 2026-12-23: second walk through the Video Studio, and the plain home address

- **Result of the walk** (copy of the founder's database, sellers faked): all 22 findings of the first walk are gone. New: one blocker, one major, eight small ones.
- **Blocker:** on `http://192.168.x.x` no take, upload, project, limit or payment could start. Browsers offer `crypto.randomUUID` only on https and localhost, and `newIdempotencyKey()` in the contracts package called it directly. It makes the UUID from random bytes now, and `newId()` of the web is the same function. The earlier fix had covered only the calls that went through `newId()`.
- **Also fixed:** the player of a take fits a laptop window and starts with a press on the picture; long states and the server's words are not cut; the queue drawer shows cards; the first tap opens a take that has just finished; the approval help opens the one setting (`?find=`); a provider that is not connected is not tested every 30 s; a stored key that the master key cannot open counts as not set, is logged, and can be entered again; the key frame is no longer called just «ключ».
- **Tests:** contracts client 11/11, web 205/205 in the touched folders, kernel and integrations 33/33 (the health test failed once under load and passed twice after it), typecheck and eslint clean. Not run: full suites, e2e.

### 2026-12-23: third walk through the Video Studio, on the plain home address

- **Result of the walk** (`http://192.168.x.x`, copy of the database, faked sellers): starting, uploading, choosing, rejecting and comparing takes work without a secure context. The price on the button, in the question, in the request and in the charge agree for fal.ai, Alibaba and HappyWan Prime (VAT of Alibaba included). Eight of the ten earlier findings were gone, two only partly.
- **Money, fixed:** a cancellation reached the seller only with the next status check (15 to 30 s later), so a take that could still be stopped for free was paid. `ai.poll` has a variant `{ cancel: true }` now: it asks the seller at once, plans no check of its own, and waits for the row instead of giving up. A 404 to a cancellation counts as no answer and is asked again. The card says «Отмена пришла поздно» while such a take runs and when it is there (`CANCEL_TOO_LATE`).
- **Admin, fixed:** no subscription plan could be saved, because the form sent the language `en` and the platform knows `en-US`. The English name of a genre had the same mistake.
- **Also fixed:** the first press on a take is no longer lost when the clip replaces the picture; smaller player on low screens, and an opened shot hides the steps of the episode; the model list fits a phone; the limits under the form are asked for again when a take ends; a project without a limit no longer claims that paid generation is closed.
- **Review:** two reviewers and two that tried to refute them read the change; five small findings were real and are fixed (404, a lost line of checks, the note after a reconcile, the side sheet, the text of a missing budget).
- **Tests:** backend AI, shots 182/182, plans and catalogue 208/208 before the review; web 916/916 (the full suite); typecheck and eslint clean. One old test of `ProjectPage` was red since the second walk, because only the touched folders had run then: the full web suite runs from now on.

### 2026-12-23: fourth check of the Video Studio, ready for the key

- **Browser check on a copy** (production build, faked sellers): a cancellation reached the seller 0.5 to 3 s after the press in every timed run, exactly once, and the money came back; a late one says so and is charged once. The first press on a take opened it in 48 of 48 tries. The player and its buttons are on the screen at 1366x768, 1536x730 and 1920x950. Plans and genres can be saved. Not tested: a real seller, the GPU.
- **Fixed after it:** in an opened shot the button that starts a take stood at the end of a 2900 px form, now it stays at the bottom of the window; «Выбрать этот дубль» stands above the picture; every paid take asks before it is cancelled, also one that the screen still shows as waiting; long model names stay inside their card on a phone. Left: K-051.
- **Tests:** web 189/189 in the touched folders, typecheck and eslint clean.
- **Fifth look, only at these fixes** (same copy): the start button is on the screen at the start, in the middle and at the end of the form at 1366x768, 1536x730 and 1920x950; the viewer stays beside the form. Fixed after it, tests green, not measured again in the browser: the player buttons were cut by 17 px at 1366x768; on a tablet the takes stand under the viewer, not below the whole form; the frame of the open take is drawn inside its card; the heading of the takes no longer slides under the environment line.

### 2026-12-24: simple screens, actors first

The founder opened the studio and the panel for the first time and found them confusing and full of text; then he asked that a series starts with its actors. Five packages (clip form, series, shell, ads, actors) and one integration, all in the working tree of `feature/studio-happywan`.

- **Way of a series:** `features/studio/SeriesPath.tsx` on the series page, the board and «Актёры»: three links with their state. `?script=1` opens the script or the import. The board lost its row of five steps; its counts (scenes, key frames, takes, chosen) are behind «Ещё».
- **Actors in a clip:** `features/video-studio/ActorsRow.tsx` under the text. `actorPrompt` gives the photos and the lines «Image 1 is …»; `cloud.ts` puts them behind the own pictures and in front of the text for the price, the stored shot and the start. A stored shot, a repeated take and the draft give the people back (`splitActorLines`, `currentCast`), and an actor with new photos sends the new ones. Pictures and a first frame still exclude each other; at most 30 pictures; who does not fit is named. The form also saves a shot when it is left through a link.
- **Server:** `StudioCharactersModule` is in `app.module.ts`; the plan and `check-routes` count 609 built routes.
- **Also:** an opened shot of an old script version says so; a shot starts HappyWan with the length of the script; «Модель изменилась» follows the automatic model; gate codes are gone from the messages; 22 unused texts are removed.
- **Checks:** contracts 87 of 87; web: the full suite in three parts, 1091 of 1093, and the 2 others (`src/lib/analytics/landing.test.ts`, not touched, a wait of one second for a lazy import on the loaded laptop) pass alone; typecheck of all three and eslint clean; `check-routes --wave 2` ok; the application builds with the new module (`compile()` of `AppModule`, no database).
- **Not done:** the database specs of the actors, a look in a browser, a real take with actors. Nothing was sent to a seller and nothing was paid.

### 2026-12-24, night: walk of the simple studio, the film of an episode, one prompt

- **Walk as the founder** (copy of the site, faked seller): Word file, actors, shoot, choice, next shot. Ten serious findings; nine gone, the tenth (actors ticked by themselves) got a new cause in the repair and is in work. Repaired in 46503b9: the password form after a pause of 15 minutes, a changed line that did not reach the paid shot, doubled shots after an edit, the missing download.
- **Film of an episode** (434ec3d, D-047): job `EPISODE_ASSEMBLY`, two reviewers, 20 of 22 findings real and fixed. Real ffmpeg on synthetic clips: 330 of 330 frames, -16 LUFS within 1, a cancel leaves no file. Never run with a real HappyWan file (K-054).
- **One prompt** (60d53a7): `one-prompt.ts`, `one-prompt-schema.ts`, `minors.ts`, 236 tests in contracts. Measured by a judge on 20 prompts of a third author: 3 right and sure, 16 unsure, 1 sure and wrong at the first run; 130 more: 64 sure, 11 of them wrong. The rules cannot know the story, a text model would be needed for that; so the cards are shown before the payment and an unsure text goes out whole.
- **Not on the stand** until the wrong actors and the lost shots are repaired. Nothing was sent to a seller and nothing was paid.

## 2026-12-24 (day): one prompt walked and repaired, and why the laptop froze

- **One prompt (D-047):** 5c79bce puts the form on top of 7fcd534; 711e8b2 repairs 14 major findings of two testers (laptop 1366x768, phone 390x844, fake seller) and 5 of a reviewer. The worst: the author's words of a Russian dialogue with dashes were spoken aloud; removed shots came back and were paid for; the wish for a new take never reached the seller (K-052). Files: `packages/contracts/src/one-prompt*.ts`, `apps/web/src/features/video-studio/**`, `apps/web/src/lib/utils/useBackCloses.ts`.
- **Tests:** contracts 311, web 1678 in 133 files, backend `modules/ai`, `modules/studio`, `test/ai` and `test/studio-*` 372; tsc and eslint clean. No migration.
- **Stand:** merged into the local branch `stand/studio` (08a8f15), API and site rebuilt at 14:06. Rows of the founder's tables are the same before and after.
- **Freeze of the laptop, 11:33 to 11:38:** the test PostgreSQL had been started with `spawn({ detached: true })`. Without a console of its own Windows opened a terminal window for every database process and every new test connection; Windows Terminal leaked memory and crashed at 11:36:50. Rule: start a console program hidden with one console (`Start-Process -WindowStyle Hidden`), never detached, and run one test suite at a time with `--maxWorkers=1`. Checked: 30 database processes, 0 windows.

## 2026-12-24 (evening): subtitles from the script, four free faces

- **Subtitles** (`packages/contracts/src/captions*.ts`, `modules/studio/timeline/captions.*`, `film-captions.ts`, `caption-events.ts`, `studio-board/Captions.tsx`, routes `getEpisodeCaptions` and `saveEpisodeCaptions`): the words come from «Реплика:» of the shots, the times from the plan of the film. Kept in `render_jobs.params.captions`, no migration. New domain event `video.returned`. The script reader now hears several speakers below one «Реплика:», «Реплика Инги:», and a second quote after «Пауза.».
- **Faces** (`packages/contracts/src/casting-faces*.ts`, `studio-actors/{DrawPanel,LookQuestions,drawing}`): one Russian line or short taps, four different written people, a full height with the chosen face as reference. Only the local model, never a paid one. What the reader does not understand it names or asks. New rules NUDITY and LIKENESS on the server.
- **Reviews:** faces 12 + 8 findings, subtitles 7, the walk 4 more, the last look 2; all repaired with tests.
- **Internet broke from about 16:45 to 18:50;** four agents of the first run were lost, nothing of the code. The work went on from the working tree.
- **Not done:** drawing with the real model (4.1 GB of memory, 2.7 GB of disk free); publishing an episode with subtitles; the subtitle switch of the viewer's player.
- **Tests:** contracts 387; web 1724 in 135 files; backend ai, studio, media 390, test/ai and test/studio-films 115; the other backend suites 1272 before the last repairs. tsc and eslint clean.

## 2026-12-26: disk clean-up on the founder's laptop

- **Deleted at his request** (lab, not in git, cannot be restored): in `episodes/rang-pepel/e01` the folders `finished`, `selects`, `selects_en`, `lips`, `cuts/work` and almost all of `clips`, `keys`, `work` (2.6 GB); `repos/lipsync-env`, `models-series/latentsync`, `models-series/sd-vae-ft-mse` (5.7 GB net).
- **Kept:** the finished films of the first version (`final`, `cuts/cut3.mp4`, `cuts/cut3_clean.mp4`, the 720p cuts), its sound, script and tests, the inputs of the benchmark, and all of `e01_v2`. Three old clips that `e01_v2` names were copied to `e01_v2/cut/from_e01` first.
- **Editing goes on** with `repos/montage-env` (no torch). Free lip sync and SyncNet need a new installation.
- **Seen on the laptop:** Google Drive hung: its drives G: and H: never answer, and it held 4.7 GB of memory. Every program that asks all drives for their free space waits forever: PowerShell does not even start (Asus Armoury Crate had left more than 50 waiting PowerShell processes), nor do `df` and `dp.py hardware` end. Use Bash and Python with drive C: only until Google Drive is restarted. The page file grew to 16.4 GB.

## 2026-12-26: all versions in one (branch `integration/all-in-one`, PR #9)

- **Merged:** PRs #2 to #8 and three snapshots of uncommitted work of the PC (`pc/wip-*-2026-12-26`). Details and what was left out: PROJECT_STATUS, "In flight".
- **Database:** `0009_upgrade_credit` became `0016_upgrade_credit` and can run on a database that has the old one. `0017_board_marks_nullable` removes the difference between migration 0015 and `schema.prisma` that stopped CI of PR #8 at `db:verify`.
- **iOS ads:** Apple's tracking question comes before personal ads for the answers `personalized` and `notNeeded`; `NSUserTrackingUsageDescription` is in Info.plist (merge notes of `apps/mobile/RELEASE.md`).
- **Web:** the audit log knows `stage_run`; the fixture of a script draft in `ShootPage.test.tsx` has the shape of the contract.
- **Not tried:** the shoot in order with a real paid take, the apps on a device, the browser walks.

## 2026-12-27: the look of the subtitles in the web player

- **Founder:** the subtitles look ugly. The grey box behind each line is gone; white text with a dark edge and a soft shadow (`text-outline` in `globals.css`). The lines stand in the middle of the film, not left of it, and break into even lines: the breaks of the file are ignored, except between two speakers (`VerticalVideoPlayer.tsx`).
- **Checked:** the kit in Chrome at phone and desktop size with Russian lines, also over a brightened picture; 53 tests of the player and the watch screen, tsc, eslint. Not changed: the apps and the preview in the studio.
- **Smaller and lower (founder, the same evening):** subtitles 14 px on a phone and 16 to 22 px on a computer; title, episode, labels and the follow button one step smaller. The text above the controls gives its place back while the film plays, so the subtitles slide to the bottom. Walked on the stand with episode 1 of «РАНГ: ПЕПЕЛ» (phone, phone sideways, desktop); not on a real phone.
- **Blinking caret in plain text (founder, the same evening):** it comes from caret browsing of Chrome (F7), which was reproduced; `caret-color` in `globals.css` now hides it everywhere except in a focused field.
