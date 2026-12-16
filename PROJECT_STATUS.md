# VYORA — Project status

_Last updated: 2026-12-16 (session 1, orchestrator)._

## Current milestone

**M1: Discovery and architecture** (in progress) → next is **M2: Foundation scaffold**, then **M3: Parallel implementation**.

## Done

- **M0: Inspection.**
  - The repo was an untouched `flutter create` template; it now lives in `apps/mobile`.
  - Toolchain found: Node 24, npm 11, Flutter 3.38.7 / Dart 3.10.7, Android SDK 36, FFmpeg, Python 3.13 and git.
  - Not installed: Docker, Postgres, Redis, pnpm and `gh`.
  - A real Postgres runs locally through the `embedded-postgres` npm package (verified).
- The git repo is initialized on `main`, and the founder brief is saved verbatim in `docs/FOUNDER_BRIEF.md`.

## In flight

- **Workflow `vyora-discovery`** (run id `wf_9fba524e-db6`, started 2026-12-16). Its agents write these files:
  - `docs/research/{competitors,oss-repos-a,oss-repos-b,video-providers,audio-lipsync-llm,monetization,infrastructure}.md`, then `docs/RESEARCH_REPORT.md`
  - `docs/PRODUCT_REQUIREMENTS.md`, `docs/BUSINESS_RULES.md`
  - `docs/design/{BRAND,NAMING,NAVIGATION,SCREENS,COMPONENTS,USER_FLOWS}.md`, `docs/design/logo/*.svg`, `packages/design-tokens/**`
  - Architecture: `apps/backend/prisma/schema.prisma`, `apps/backend/prisma/sql/001_integrity.sql`, `packages/contracts/**`, `docs/{ARCHITECTURE,DATABASE,IMPLEMENTATION_PLAN}.md`. Two adversarial reviewers check it, and the architect applies the fixes.
  - **If this session was lost**, check which of these files exist. Rerun only the missing parts (the prompts are in the workflow script, summarized in `docs/MASTER_PLAN.md`).
- **Foundation scaffold** (orchestrator): root workspace, NestJS backend skeleton, Next.js web skeleton, dev Postgres script.

## Not started

Backend modules, web UI, Flutter UI, AI gateway adapters, monetization, studio pipeline, localization, admin, tests, CI and deployment docs. See `docs/TASKS.md`.

## Blockers and external dependencies

| Item | Needed for | Status |
|---|---|---|
| GitHub remote `farruhsho/vyora` | Pushing progress for other sessions | **The founder needs to create an empty private repo** (no `gh` CLI here) |
| Anthropic API key | Screenplay generation (Claude) | Awaiting founder; paid usage needs authorization |
| Video/voice/lip-sync provider keys (Runway, Kling, Veo, Luma, Seedance, ElevenLabs, Sync) | AI production | Awaiting founder; paid |
| Stripe, Google Play Console, App Store Connect, RevenueCat (optional) | Payments | Awaiting founder |
| Google Ad Manager / AdMob accounts | Rewarded ads | Awaiting founder |
| Cloudflare account (Stream + R2) | Production media | Awaiting founder; dev uses local FFmpeg HLS + local disk |
| macOS machine with Xcode | iOS build and test | **Not available on this Windows PC.** iOS code is written but can't be compiled or run here |
| Brand name clearance | Final brand "VYORA" | Provisional; see `docs/design/NAMING.md` when written |
