# DASTOVIA — Project status

_Last updated: 2026-12-20 (integrator of wave 2)._

## Current milestone

**Wave 2, money (P2), is integrated on branch `wave2-integration` (not pushed yet).** Wallet, rewarded ads with the 15-a-day limit, billing and plans, owner control, web money screens and the Android ad flow work together; every suite is green (backend 868, web 453, mobile 232). What is left is the real-API money walk and the emulator run (K-021). Details: docs/DEVELOPMENT_LOG.md, 2026-12-19/20.

Earlier: 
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

- **Integrator leftovers of wave 1:** done 2026-12-20 (check-routes in CI, rollup with saves, rights handlers, VERSION_CONFLICT, K-015 fields). Open defects: [docs/KNOWN_ISSUES.md](docs/KNOWN_ISSUES.md).
- **Series «РАНГ: ПЕПЕЛ»: PAUSED by the founder on 2026-12-18 about 21:00** ("work on the platform, stop the video generation, don't spend tokens on it"). Do not start any shoot, dub, reference or benchmark job until he says so. State at the pause: episode 1 cut 2 (Russian, the one to show) in `e01/cuts/cut2.mp4` and `cut2_720p.mp4`, sent to the founder; English version `e01/final/rang-pepel_e01_en.mp4` (its lip sync was being redone when the run was stopped, work in `e01/work/dub/en`); Spanish only a draft; episodes 2 and 3 have pre-production audio only (scripts and shots ready, continuity fixed, nothing filmed). Run `wf_96a4983f-c51` was stopped; no GPU process is left; the GPU lock was renamed to `GPU_LOCK.stale-2026-12-18.txt`.
- **Continuity of episodes 2 and 3** (D-034): applied and verified in commit `f072404` (Jorn's passport follows his picture, Gold rank insignia, four-leaf brooch, closed lips before lip sync, supporting cast with ages, qc.py for Jorn and Ida; e01 untouched; lab files keep `.bak-2026-12-18` copies). Follow-ups of the review done and verified: the insignia is on the left sleeve (garments follow the person's own side, as Mira's brooch), the e03 s12b brooch line, the Bible text, and a stricter check (a shot episode may keep an older passport only for Jorn and Ida).
- **Brief 7 after the series:** the 40 character-reference jobs and benchmark arm A wait for the GPU. A free local text model (llama.cpp + Qwen3.5 9B or 4B GGUF) and the open-model arm B-local wait for disk space: C: has about 10 to 12 GB free while the shoot writes.

- **Wave 2, money** plus **W1-X**: integrated 2026-12-20 on branch `wave2-integration` (commits `dad9df4` to the docs commit). Waits for the founder's go to push and merge to `main`. Next: the real-API money walk and the Android emulator run with Google test ads (K-021).

**If this account stops too:** relaunch the scripts from `.claude/workflows/` with the arguments kept in `.dev/resume/` and a resume note. Every agent first checks what already exists. What blocks work now: [docs/BLOCKERS.md](docs/BLOCKERS.md).

## Not started

Waves 3 to 5: finance reports, AI studio, marketing, release.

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
