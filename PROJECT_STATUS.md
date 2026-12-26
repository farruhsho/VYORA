# DASTOVIA — Project status

_Last updated: 2026-12-24 (branch `feature/studio-happywan` joins the site work of 20 to 22 December, draft PR of `feature/player-reels-ads`, and the Video Studio MVP of `feature/video-studio`)._

## Now (2026-12-22)

Branch `feature/player-reels-ads` (from `origin/main` plus the fixes of PR #2), not merged; `main` changes only when the founder says so.

- **Viewer:** player in the manner of Reels (hidden controls, gestures, 2x hold, «⋯» menu, quality and downloads for VIP), genres and the weekly top, watching and ad unlocks without an account, 10 ad unlocks a day (D-036), search with typing errors, profile, loading screen, sign-up on one screen, clip links `/s/…` with source tracking.
- **Admin:** owner money panel, finance, users and guests, roles, moderation, support, refunds, security centre, languages, legal texts, reports, funnel.
- **Stores:** listing pack and the founder's steps in `docs/store/`. **Launch:** [docs/LAUNCH_PLAN_RU.md](docs/LAUNCH_PLAN_RU.md).
- **Film:** «Шестая башня» is written (40 episodes, branch `content/new-series-40`, PR #6), nothing is filmed. Video is made with Wan 2.2 14B only (D-038). Episode 1 of «РАНГ: ПЕПЕЛ» was shot again with it (30 shots, 69 s, RU and EN, lab folder `e01_v2`), finished and put on the stand on 2026-12-23; the recipe is `production/skills/shoot-shot.md`, the limits of the laptop are K-027.
- **Video Studio (2026-12-23):** merged with the site branch in `feature/studio-happywan` (draft PR #8) and running on the founder's stand; 22 findings of the first walk are fixed (K-050 has the rest). The menu of the studio has the generator, the GPU queue and the models. The deleted Wan 2.2 5B is shown as not installed and is no default; no local video model is ready, stills of FLUX.2 klein are. The server part of the paid model HappyWan is built for two sellers, fal.ai and Alibaba (D-045): it needs the founder's key and his two spending limits, which are 0. Its screens are built: keys in «Интеграции», limits in «Лимиты расходов на ИИ», the paid rows in the generator, and «Видеостудия» in the admin menu. A review found 12 faults, all fixed (docs/DEVELOPMENT_LOG.md, last entry). The branch is local: not pushed, not merged, not on the stand. Nothing was generated or paid.
- **Simple screens and actors (2026-12-24, on the founder's stand):** the answer to «очень много текста и головняк», rules in `docs/design/SIMPLE_UI.md`. A series goes «1 Актёры → 2 Сценарий → 3 Съёмка»; a script comes from Word, a text file or the clipboard; the clip form has a few fields, chooses the model itself (D-046) and takes the actors of the series with their photos; the menu has words; explanations stand behind «?»; Google ads are connected in three steps ([docs/GOOGLE_ADS_RU.md](docs/GOOGLE_ADS_RU.md)).
- **Repairs after the walk of these screens, and the film of an episode (night of 2026-12-24, commits 46503b9, 434ec3d, on the stand):** the staff session survives a pause of 15 minutes; a changed line reaches the shot; unchanged shots keep their paid takes; every take can be downloaded; the takes of an episode become one film with ffmpeg, free (`modules/studio/timeline`, job `EPISODE_ASSEMBLY`, API in `docs/design/one-prompt/FILM_API.md`). The card «Фильм» with «Собрать серию» is being built.
- **One prompt, one film (D-047, `docs/design/ONE_PROMPT.md`), on the founder's stand since 2026-12-24 14:06 (commits 5c79bce, 711e8b2):** he pastes one text, sees the shots and one price, pays once and gets one clip. Walked on a laptop and a phone against a fake seller by two testers, then reviewed; 19 major findings repaired. Left: K-056. Not proven: a real HappyWan take, a real iPhone.
- **Subtitles from the script and «Нарисовать 4 лица» (2026-12-24, evening):** under a finished film the lines of the script stand with their times; he corrects them, presses «Готово», and the episode has its original-language track (also as .srt). An actor gets four free faces and a full height from the local FLUX.2 klein, without a paid way out. Built, reviewed twice, repaired, walked on a phone and a laptop. **Not proven:** no face was drawn by the real model yet, because the laptop lacks memory and disk (K-057, K-058); ComfyUI on demand for the stand is written, not installed.
- **Skills:** `detalnyy-scenariy` and `ai-serial` (outside the repository, `~/.claude/skills`) know seasons of 30 to 40 episodes and begin with the cast. The five films the founder asked for are written by another session.
- **Waits for the founder:** FreedomPay contract, lawyer, domain and server, guest ads in production (D-035), first button after the sign-up (K-028).

## Current milestone (text of 2026-12-19)

**Wave 1, the viewer journey (P1), is integrated.** In real Chrome against the built API and a seeded database a stranger finds a photoreal demo title, watches it from the protected HLS stream, sees why a locked episode is locked, registers, keeps what he watched and continues on a second device. Short version: [docs/PROGRESS.md](docs/PROGRESS.md); every check: [docs/TEST_RESULTS.md](docs/TEST_RESULTS.md); screens: `docs/progress/wave-1/`. Next: the leftovers of the integrator, then wave 2 (money). The plan is [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md).

## Done

- **Research, rules, design documents:** PRD, BUSINESS_RULES 2.1, screens, flows, brand rules, ad and payment providers, financial model, 12 legal drafts (not checked by a lawyer).
- **Database:** 221 tables, migrations 0001 to 0006. `npm run db:check` applies the sources twice, `npm run db:verify` proves that the migrations give the same database. The limit of 15 ad unlocks a day is proven with 40 connections.
- **Contract:** `packages/contracts`, 866 routes. 264 of them are planned for later waves and refused by the typed client.
- **Wave 0, backend foundation:** kernel (settings, jobs, rate limits, audit, events, storage, webhooks), accounts, guests, sessions, second factor, approvals, legal texts, data requests, intake of events.
- **Wave 1, viewer journey (2026-12-18):** media with upload, FFmpeg HLS and the signed gate; rights; catalog with publication gates; access decision, playback and progress; discovery, search, favourites; content importer and demo catalogue; web viewer and account; Android viewer. Migration 0006. Backend 617 tests, web 354 unit tests and 27 browser tests against the real API (12 walk, 15 account), mobile 154 tests.
- **Architecture review and collected requests:** ARCHITECTURE sections 27 and 28, decisions D-022 to D-030.
- **Brief 7, production without Claude** (D-031 to D-034): `production/` holds a verified registry of 58 models (9 pinned, `docs/research/models-brief7-2026-12.md`), profiles `local-free` (default), `qwen-cloud`, `claude-first`, a router that falls back on quota, billing or outage only, a resumable runner with an append-only journal, spend ledger and GPU lock, 14 provider-neutral skills, `AGENTS.md` and `QWEN.md`, the Character Bible (`docs/series/rang-pepel/CHARACTER_BIBLE.md`) with 40 reference jobs, and the benchmark plan. 91 tests pass. Per item: `production/STATUS.md`. The founder chose free only (D-032), so no hosted model runs; the comparison report does not exist until the benchmark runs after the series.

## In flight

- **Video Studio MVP (2026-12-20, branch `feature/video-studio` from main + PR #2, draft PR):** founder asked for an editor «как на Higgsfield ... и как в Syntx» for our series. Built in 6 packages (W4-1 minimal AI gateway, ComfyUI local adapter, studio story, studio shots, web kit, web screens) and wired: `/studio/generate` (generator), `/studio/p/<project>/episodes/<episode>` (shooting board), `/studio/queue`, `/studio/models`, `/admin/ai/models`. Free local models only (D-032); paid models are listed disabled with their price. Decisions D-041 to D-044, spec `docs/design/VIDEO_STUDIO_SPEC.md`. Next: an end-to-end run against a real local ComfyUI, then the founder's review. Founder also asked (2026-12-20) to try Wan 2.2 I2V A14B (GGUF Q5_K_M) at maximum quality on the laptop: it is the only local video model since 2026-12-22 (D-038), used by the lab scripts; the studio has no graph for it yet.
- **Local test stand and QA (2026-12-20):** main + PR #2 on the founder's PC with 11 titles; 19 bugs found, K-030 to K-039.

- **Integration of wave 2, first part (2026-12-19, cloud session, branch `wave2-integration`, draft PR #1):** the integrator leftovers of wave 1 are done (route check in CI, `analytics.rollup`, `rights.expire` and `rights.warn`, VERSION_CONFLICT with migration 0007, the contract fields of K-015, Arabic error texts). Backend 844, web 434, mobile 204 tests and every check of CI pass on Linux. Second part the same day: the integrator's WIP from the PC is merged, the change requests of W2-2 and W2-4 are applied; backend 852, web 437, mobile 208 tests pass. Third part the same evening: the change requests of the package reports are applied (except W2-3.2, U-01, `google_mobile_ads`, W1-X.9), and the deployment is prepared (Docker, staging compose, `bootstrap-owner`, `docs/DEPLOYMENT.md`); PR #1 merged into `main` on the founder's yes. Open: the walks in real Chrome, the Android walk, a real deployment (host, domain, secrets), the legal texts for production (K-018). Open defects: [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md).
- **Series «РАНГ: ПЕПЕЛ»: PAUSED by the founder on 2026-12-18 about 21:00** ("work on the platform, stop the video generation, don't spend tokens on it"). Do not start any shoot, dub, reference or benchmark job until he says so. State at the pause: episode 1 cut 2 (Russian, the one to show) in `e01/cuts/cut2.mp4` and `cut2_720p.mp4`, sent to the founder; English version `e01/final/rang-pepel_e01_en.mp4` (its lip sync was being redone when the run was stopped, work in `e01/work/dub/en`); Spanish only a draft; episodes 2 and 3 have pre-production audio only (scripts and shots ready, continuity fixed, nothing filmed). Run `wf_96a4983f-c51` was stopped; no GPU process is left; the GPU lock was renamed to `GPU_LOCK.stale-2026-12-18.txt`.
- **Continuity of episodes 2 and 3** (D-034): applied and verified in commit `f072404` (Jorn's passport follows his picture, Gold rank insignia, four-leaf brooch, closed lips before lip sync, supporting cast with ages, qc.py for Jorn and Ida; e01 untouched; lab files keep `.bak-2026-12-18` copies). Follow-ups of the review done and verified: the insignia is on the left sleeve (garments follow the person's own side, as Mira's brooch), the e03 s12b brooch line, the Bible text, and a stricter check (a shot episode may keep an older passport only for Jorn and Ida).
- **Brief 7 after the series:** the 40 character-reference jobs and benchmark arm A wait for the GPU. A free local text model (llama.cpp + Qwen3.5 9B or 4B GGUF) and the open-model arm B-local wait for disk space: C: has about 10 to 12 GB free while the shoot writes.

- **Wave 2, money** plus **W1-X**: all seven packages are built and reviewed and saved as WIP commit `e9882fc`; W2-2 and W2-3 report done, the others wait for the integrator's change requests (contract, schema, Playwright config, the google_mobile_ads dependency). The integration was cut twice by the usage limit and was resumed on 2026-12-18 20:40 in the same run `wf_e859b13f-8e3` (the packages replay from cache). Disk: 2026-12-18 20:30 C: had 5.7 GB free; old temporary builds and test databases of finished steps and the npm and pip caches were removed, 21 GB free after.

**If this account stops too:** relaunch the scripts from `.claude/workflows/` with the arguments kept in `.dev/resume/` and a resume note. Every agent first checks what already exists. What blocks work now: [docs/BLOCKERS.md](docs/BLOCKERS.md).

## Not started

Waves 2 to 5: wallet, ads, payments, owner panel, finance, AI studio, marketing, release.

## Blockers and external dependencies

| Item | Needed for | Status |
|---|---|---|
| Company, lawyer, accountant in the Kyrgyz Republic | Public launch, payments | Founder. Order in `docs/legal/KG_LEGAL_READINESS.md` section 17 |
| Freedom Pay contract, then Finik | Card and QR payments on the web | Founder. Text of the request in `docs/research/payments-kyrgyzstan-2026-12.md` section 5 |
| Ad network account with server proof | Ad unlocks | Founder. `docs/research/ads-providers-2026-12.md` |
| Google Play developer account | Closed test on Android | Founder. Selling inside the app is a separate question (R-016) |
| AI provider keys | Paid generation | Founder, with a budget. Nothing is sent before |
| Qwen Cloud / Model Studio key (Singapore) | Benchmark pipelines C and D of brief 7, Qwen4-Max | Not needed: the founder chose free only (D-032). Pipelines C and D of the benchmark are not run |
| Cloudflare account | Production video | Founder. Local FFmpeg HLS works without it |
| Mac with Xcode | iOS build | Not available here. CI builds iOS without signing |
| Domain and trademark check of DASTOVIA | Public name | Founder |

Every integration without credentials answers "awaiting configuration". Nothing is simulated.
