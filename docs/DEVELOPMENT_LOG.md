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
