# DASTOVIA — Project status

_Last updated: 2026-12-16 (session 1, orchestrator)._

## Current milestone

**M1: Discovery and architecture** (in progress) → next is **M2: Foundation scaffold**, then **M3: Parallel implementation**.

## Done

- **M2 foundation, part 1** (commit `ac70551`):
  - npm workspaces.
  - `apps/backend` NestJS 11 core: validated env config, Prisma service, error envelope filter, zod validation pipe, request id, pino logging with secret redaction, helmet, CORS, throttling, Swagger at `/api/docs`, health `/api/v1/health/{live,ready}`.
  - `apps/web` Next.js 16.5 + Tailwind 4.3 scaffold. Read `apps/web/AGENTS.md`: Next 16.5 has breaking changes, and its docs are in `node_modules/next/dist/docs/`.
  - `scripts/dev-db.mjs` starts a local Postgres 17 (verified; databases `app_dev` and `app_test` on port 54329).
  - GitHub Actions CI, including a macOS iOS build job.

- **M0: Inspection.**
  - The repo was an untouched `flutter create` template; it now lives in `apps/mobile`.
  - Toolchain found: Node 24, npm 11, Flutter 3.38.7 / Dart 3.10.7, Android SDK 36, FFmpeg, Python 3.13 and git.
  - Not installed: Docker, Postgres, Redis, pnpm and `gh`.
  - A real Postgres runs locally through the `embedded-postgres` npm package (verified).
- The git repo is initialized on `main`, and the founder brief is saved verbatim in `docs/FOUNDER_BRIEF.md`.

## In flight

- **Workflow `dastovia-discovery`** (run id `wf_9fba524e-db6`, started 2026-12-16). Its agents write these files:
  - `docs/research/{competitors,oss-repos-a,oss-repos-b,video-providers,audio-lipsync-llm,monetization,infrastructure}.md`, then `docs/RESEARCH_REPORT.md`
  - `docs/PRODUCT_REQUIREMENTS.md`, `docs/BUSINESS_RULES.md`
  - `docs/design/{BRAND,NAMING,NAVIGATION,SCREENS,COMPONENTS,USER_FLOWS}.md`, `docs/design/logo/*.svg`, `packages/design-tokens/**`
  - Architecture: `apps/backend/prisma/schema.prisma`, `apps/backend/prisma/sql/001_integrity.sql`, `packages/contracts/**`, `docs/{ARCHITECTURE,DATABASE,IMPLEMENTATION_PLAN}.md`. Two adversarial reviewers check it, and the architect applies the fixes.
  - **If this session was lost**, check which of these files exist. Rerun only the missing parts (the scripts are in `.claude/workflows/` and can be rerun by name).
- **Claude Design** (founder request, 2026-12-16): script `.claude/workflows/vyora-claude-design.js`. It starts when the brand and screen-spec files exist. It produces the "DASTOVIA Design System" artifact and 8 design canvases (viewer app ×2, web, Studio ×2, Admin ×3). Links get recorded here when published.

- **Workflow `dastovia-media-lab`** (run id `wf_b7ef3ad2-6d8`, briefs 2 and 4). It replaces the first video-lab run, which was stopped before any test because the founder rejected the flat synthetic inputs. One shared GPU queue runs:
  - Verify the 9 named repos, plus 7 research areas.
  - Build the **cinematic kit** in `C:/project/vyora-lab/kit-cinematic`: a shared local ComfyUI stack, an original adult test-series cast, canonical reference sheets, photoreal stills and image-to-video clips.
  - **Character identity tests**, scored with commercial-safe face similarity (OpenCV YuNet + SFace).
  - Real tests of the named repos and the best alternatives on the cinematic kit.
  - Write `docs/video/*` (5 docs) and `docs/characters/*` (3 docs).
  - Build `packages/video-engine` + `tools/video-agent` (CLI/MCP) + `.mcp.json`, and `services/character-engine` (Python/FastAPI).
  - Run an adversarial audit.
- **Briefs 3 and 4 in the core architecture**: an amendment pass after `dastovia-discovery` finishes adds security, scale, SEO, marketing and the character identity/bible tables (see `NEXT_STEPS.md`).

## Not started

Backend modules, web UI, Flutter UI, AI gateway adapters, monetization, studio pipeline, localization, admin, tests, CI and deployment docs. See `docs/TASKS.md`.

## Blockers and external dependencies

| Item | Needed for | Status |
|---|---|---|
| GitHub remote `https://github.com/farruhsho/VYORA.git` | Pushing progress for other sessions | Done: `main` pushed 2026-12-16 |
| Anthropic API key | Screenplay generation (Claude) | Awaiting founder; paid usage needs authorization |
| Video/voice/lip-sync provider keys (Runway, Kling, Veo, Luma, Seedance, ElevenLabs, Sync) | AI production | Awaiting founder; paid |
| Stripe, Google Play Console, App Store Connect, RevenueCat (optional) | Payments | Awaiting founder |
| Google Ad Manager / AdMob accounts | Rewarded ads | Awaiting founder |
| Cloudflare account (Stream + R2) | Production media | Awaiting founder; dev uses local FFmpeg HLS + local disk |
| macOS machine with Xcode | iOS build and test | **Not available on this Windows PC.** iOS code is written but can't be compiled or run here |
| Brand name clearance | Final brand "DASTOVIA" | Provisional; see `docs/design/NAMING.md` when written |
