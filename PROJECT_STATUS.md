# DASTOVIA — Project status

_Last updated: 2026-12-17 18:10 (orchestrator, after the account switch)._

## Current milestone

**Wave 1 of the build, the viewer journey (P1), is being written** by several engineers at once. The plan with all waves, packages and their tests is [docs/IMPLEMENTATION_PLAN.md](docs/IMPLEMENTATION_PLAN.md).

## Done

- **Research, rules, design documents:** PRD, BUSINESS_RULES 2.1, screens, flows, brand rules, ad and payment providers, financial model, 12 legal drafts (not checked by a lawyer).
- **Database:** 221 tables, migrations 0001 to 0005. `npm run db:check` applies the sources twice, `npm run db:verify` proves that the migrations give the same database. The limit of 15 ad unlocks a day is proven with 40 connections.
- **Contract:** `packages/contracts`, 866 routes. 264 of them are planned for later waves and refused by the typed client.
- **Wave 0, backend foundation:** kernel (settings, jobs, rate limits, audit, events, storage, webhooks), accounts, guests, sessions, second factor, approvals, legal texts, data requests, intake of events.
- **Architecture review and collected requests:** ARCHITECTURE sections 27 and 28, decisions D-022 to D-030.
- **Brief 7, production without Claude** (D-031 to D-034): `production/` holds a verified registry of 58 models (9 pinned, `docs/research/models-brief7-2026-12.md`), profiles `local-free` (default), `qwen-cloud`, `claude-first`, a router that falls back on quota, billing or outage only, a resumable runner with an append-only journal, spend ledger and GPU lock, 14 provider-neutral skills, `AGENTS.md` and `QWEN.md`, the Character Bible (`docs/series/rang-pepel/CHARACTER_BIBLE.md`) with 40 reference jobs, and the benchmark plan. 91 tests pass. Per item: `production/STATUS.md`. The founder chose free only (D-032), so no hosted model runs; the comparison report does not exist until the benchmark runs after the series.

## In flight

_2026-12-17 18:00: the second Claude account lost access at about 17:30 (billing), which stopped every agent mid-work. The first account took over in the same worktree (`claude/finish-work-other-account-28362c`). The unfinished files were saved as WIP commit `44c1195`._

- **Wave 1**: media, rights, catalog, access, playback, discovery, content importer, web viewer (A and B), Android viewer, then the integration. It runs as workflow `dastovia-waves` (run `wf_2ca3547a-e6b`) with a resume note.
  - Last reports of the cut run: `.dev/wave1-last-reports.json` (local, ignored). W1-3 reported done, W1-1 not done, the others were cut without a report.
  - The integrator also does the final green run of the collected requests (migration 0005, D-022 to D-030).
  - What the integrator has to add after the packages is in IMPLEMENTATION_PLAN sections 2 and 9 (S-7, S-9, S-10, S-12, S-13).
- **Series «РАНГ: ПЕПЕЛ», episodes 1 to 3**: shoot, edit, critics, reshoot and dubs run as workflow `dastovia-rang-pepel-shoot` (run `wf_96a4983f-c51`, GPU), with output in `C:/project/vyora-lab/episodes/rang-pepel/`.
  - Pre-production of episode 1 is finished (voices, 7 score cues, effects, temp mix).
  - No shot is filmed yet.
- **Brief 7 after the series:** the 40 character-reference jobs and benchmark arm A wait for the GPU. A free local text model (llama.cpp + Qwen3.5 9B or 4B GGUF) and the open-model arm B-local wait for disk space: C: has about 10 to 12 GB free while the shoot writes.

- **Continuity of episodes 2 and 3** (D-034): applied and verified in commit `f072404` (Jorn's passport follows his picture, Gold rank insignia, four-leaf brooch, closed lips before lip sync, supporting cast with ages, qc.py for Jorn and Ida; e01 untouched; lab files keep `.bak-2026-12-18` copies). Follow-ups of the review done and verified: the insignia is on the left sleeve (garments follow the person's own side, as Mira's brooch), the e03 s12b brooch line, the Bible text, and a stricter check (a shot episode may keep an older passport only for Jorn and Ida).

**If this account stops too:** relaunch the same two scripts from `.claude/workflows/` with the arguments kept in `.dev/resume/` and a resume note. Every agent first checks what already exists.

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
