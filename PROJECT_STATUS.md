# DASTOVIA — Project status

_Last updated: 2026-12-18 05:40 (integrator of wave 1)._

## Current milestone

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

- **Integrator leftovers of wave 1:** `scripts/check-routes.mjs` (plan section 2), `analytics.rollup` per title (S-7), handlers of `rights.expire` and `rights.warn`, VERSION_CONFLICT. Open defects: [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md) K-010 to K-016.
- **Series «РАНГ: ПЕПЕЛ», episodes 1 to 3**: episode 1 «Кристалл молчит» is cut and mixed (2026-12-18 ~05:00): `C:/project/vyora-lab/episodes/rang-pepel/e01/cuts/cut1.mp4` (1080x1920, 61.3 s, Russian captions burned in), `cut1_clean.mp4`, `cut1.ru.srt`, `cut1_720p.mp4` (sent to the founder). First critic scores 5, 5, 6 of 10; weak points in the edit report (s07a crystal grey, s08b crack reads as lightning, s09b sparkler, Aren's face drift in s07a and s09c, lip sync weakest on Jorn). The reshoot of episode 1, its dubs, and the shoot of episodes 2 and 3 failed on the usage limit and were resumed at 09:10 as the same run `wf_96a4983f-c51` (cached steps replay).
- **Continuity of episodes 2 and 3** (D-034): applied and verified in commit `f072404` (Jorn's passport follows his picture, Gold rank insignia, four-leaf brooch, closed lips before lip sync, supporting cast with ages, qc.py for Jorn and Ida; e01 untouched; lab files keep `.bak-2026-12-18` copies). Follow-ups of the review done and verified: the insignia is on the left sleeve (garments follow the person's own side, as Mira's brooch), the e03 s12b brooch line, the Bible text, and a stricter check (a shot episode may keep an older passport only for Jorn and Ida).
- **Brief 7 after the series:** the 40 character-reference jobs and benchmark arm A wait for the GPU. A free local text model (llama.cpp + Qwen3.5 9B or 4B GGUF) and the open-model arm B-local wait for disk space: C: has about 10 to 12 GB free while the shoot writes.

- **Wave 2, money** (W2-1 wallet and coin unlock, W2-2 rewarded ads with the 15-a-day limit, W2-3 billing with Freedom Pay awaiting a contract, W2-4 web money screens, W2-5 owner control, W2-6 Android) plus **W1-X**, the wave 1 carry-over (route check, statistics rollup, rights jobs, VERSION_CONFLICT, install id): workflow `dastovia-waves` run `wf_e859b13f-8e3`, started 2026-12-18 05:25, target 22:00. Its arguments are in the run folder `~/.claude/projects/C--project-vyora/4f5dc1d0-8a3c-4d6d-9713-8ec2747c87fa/subagents/workflows/wf_e859b13f-8e3/`. The dev database on port 54329 was restarted at 05:20 after an orphaned API of the lost account was stopped.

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
