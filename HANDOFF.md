> **Stale since 2026-12-17.** Read `PROJECT_STATUS.md` and `NEXT_STEPS.md` instead; this file is kept for history.

# VYORA — handoff to the next Claude session or account

_Written 2026-12-16 by session 1, just before its usage limit ran out. The founder is switching to another Claude account ("ultra"). Ultracode workflows are expected._

**Language:** the founder writes in Russian, often transliterated. Answer in Russian (Cyrillic). Repo docs stay in English.

## 0. Read this first, cheaply

1. This file, then `PROJECT_STATUS.md` and `NEXT_STEPS.md`. `CLAUDE.md` holds the standing rules.
2. Don't read the four founder briefs or the large docs end-to-end. Use `grep` and line ranges. Settled decisions are in `docs/DECISIONS.md` (D-001 to D-012); don't re-decide them.
3. Don't redo research: `docs/research/*.md` and `docs/RESEARCH_REPORT.md` are complete.

## 1. Background work that died with session 1

Session 1 ran these in the background. **They stop when that session ends.** Workflow run ids can't be resumed from another session.

| What | Run | Output it writes | Status at handoff |
|---|---|---|---|
| `vyora-discovery` | `wf_9fba524e-db6` | see section 2 | research, PRD, business rules and brand **done**; screen specs and **architect still running** |
| `vyora-media-lab` | `wf_b7ef3ad2-6d8` | `C:/project/vyora-lab/**`, `docs/video/*`, `docs/characters/*`, `packages/video-engine`, `tools/video-agent`, `.mcp.json`, `services/character-engine` | verify notes for **8 of 9** repos done (`autoshorts` missing); research areas running; **cinematic kit not started** |
| Design-input watcher (bash) | n/a | n/a | was waiting for the screen-spec files before launching `vyora-claude-design` |
| Dev Postgres (`npm run db:start`) | n/a | `.dev/pg` | restart it: `npm run db:start` (port 54329) |

All three saved workflow scripts in `.claude/workflows/` now carry a **RESUME RULE**: each agent first checks whether its output files already exist and are complete, and skips the work if so. Rerunning a whole script is therefore cheap where work is done. Trimming finished stages out of a copy is cheaper still.

## 2. Discovery: which outputs exist (check before rerunning)

Done and committed: `docs/research/{competitors,oss-repos-a,oss-repos-b,video-providers,audio-lipsync-llm,monetization,infrastructure}.md`, `docs/RESEARCH_REPORT.md`, `docs/PRODUCT_REQUIREMENTS.md`, `docs/BUSINESS_RULES.md`, `docs/design/{BRAND,NAMING}.md`, `docs/design/logo/*.svg`, `packages/design-tokens/**`.

Possibly missing (check with `ls`):

- `docs/design/{NAVIGATION,SCREENS,COMPONENTS,USER_FLOWS}.md`: if missing, rerun only the `design:screens-flows` agent from `.claude/workflows/vyora-discovery.js`.
- `apps/backend/prisma/schema.prisma`, `apps/backend/prisma/sql/001_integrity.sql`, `packages/contracts/**`, `docs/{ARCHITECTURE,DATABASE,IMPLEMENTATION_PLAN}.md`: if missing, rerun the **architect → 2 reviewers → architect:fix** stages.
  - **Fold briefs 3 and 4 into that same architect prompt**, so no separate amendment pass is needed. The list of additions is item 3 of `NEXT_STEPS.md`.
  - If they exist, run only the amendment pass (architect + review) for briefs 3 and 4.
- Validate the schema with `npx -y prisma@6.19.3 validate --schema apps/backend/prisma/schema.prisma`.

## 3. Claude Design (founder request: the design must be made in Claude Design)

- Script: `.claude/workflows/vyora-claude-design.js`. Launch it once the 4 screen-spec files exist, with `args: {scratch: "<a scratch dir>"}`.
- It creates the "VYORA Design System" artifact (type slug `23336be2-ea67-47fa-abc1-ead8c645a326`), then 8 Design canvases (type slug `bcd2878f-a88d-4094-a616-8e39d8a5fd8a`). Agents need the claude-artifacts MCP tools (via ToolSearch).
- Artifacts are per account: the new account creates its own. Record their links in `PROJECT_STATUS.md`.
- **Founder feedback:** everything must look CINEMATIC and PHOTOREAL. The flat synthetic test images were rejected. Designs use the photoreal cast stills from `C:/project/vyora-lab/kit-cinematic/` when they exist (the script already says so).

## 4. Media lab (briefs 2 and 4)

- Script: `.claude/workflows/vyora-media-lab.js`. The lab lives outside git at `C:/project/vyora-lab/` (same machine). To recreate it elsewhere, see `tools/video-lab/README.md`.
- Order inside: verify and research → **cinematic kit** (one shared ComfyUI at `C:/project/vyora-lab/comfyui`, original ADULT test-series cast, photoreal stills, image-to-video clips) → character identity tests (OpenCV YuNet + SFace similarity; InsightFace weights are non-commercial) → real tool tests on the kit → docs → build the Video Agent and the Character Engine → audit.
- **GPU is serialized** (RTX 4070 Laptop, 8 GB VRAM, 16 GB RAM). Don't run two GPU workflows at once. Disk: about 79 GB free; the lab stays under 50 GB.
- Never fabricate test results. Every claim needs files in `C:/project/vyora-lab/outputs/`.

## 5. After discovery and design: the build

Follow `NEXT_STEPS.md` from item 4 on:
1. Migrate and seed.
2. Run the implementation workflow from `docs/IMPLEMENTATION_PLAN.md`. Work packages get exclusive file ownership; only the orchestrator edits `app.module.ts`, `main.ts` and the root `package.json`.
3. Integrate.
4. Adversarial review.
5. E2E and load tests.
6. Delivery docs.

- Before the parallel agents start, add the workspace deps `@vyora/contracts` and `@vyora/design-tokens` to the backend and web `package.json` and to the root `workspaces`, then run `npm install` once.
- Next 16.5 has breaking changes: read `apps/web/AGENTS.md`.

## 6. Hard rules (from the founder)

- No fake functionality.
- No spending money and no paid generation without explicit approval.
- No account creation and no publishing without approval.
- Keys never reach a frontend.
- Characters are adults only (25+ in tests), original, with no real-person likeness.
- Update the status docs, commit and **push to `https://github.com/farruhsho/VYORA.git`** after every milestone.
