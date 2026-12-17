# VYORA — instructions for every Claude session

**The product was renamed to DASTOVIA on 2026-12-16 (D-016).** Use DASTOVIA in everything new; older documents and the repository name still say VYORA.

VYORA (now DASTOVIA) is an AI-powered vertical short-drama platform: a web app, Android and iOS apps, one backend, Creator Studio and Super Admin. The founder's briefs are the source of truth for scope. Read the parts relevant to your task:
1. [docs/FOUNDER_BRIEF.md](docs/FOUNDER_BRIEF.md): the master product brief.
2. [docs/FOUNDER_BRIEF_2_VIDEO_TOOLS.md](docs/FOUNDER_BRIEF_2_VIDEO_TOOLS.md) (in Russian): verify open-source video tools by actually running them, then build the VYORA Video Agent and the Video Studio.
3. [docs/FOUNDER_BRIEF_3_SECURITY_SCALE_SEO_GROWTH.md](docs/FOUNDER_BRIEF_3_SECURITY_SCALE_SEO_GROWTH.md): security (OWASP), million-user scalability with proof, SEO, the marketing and growth engine, and business intelligence.
4. [docs/FOUNDER_BRIEF_4_CHARACTER_IDENTITY.md](docs/FOUNDER_BRIEF_4_CHARACTER_IDENTITY.md): an engine for beautiful, cinematic original adult characters with a persistent identity lock, a Character Bible, references, consistency QC and voice identity.
5. [docs/FOUNDER_BRIEF_5_QUALITY_BRANDING_MARKETING.md](docs/FOUNDER_BRIEF_5_QUALITY_BRANDING_MARKETING.md): continuous AI model research and benchmarks, a Cinematic Quality Director, a full corporate brand identity (5 directions), branding per film, and a 12-agent marketing department wired into the production pipeline.
6. [docs/FOUNDER_BRIEF_6_MONETIZATION_OWNER_OVERNIGHT.md](docs/FOUNDER_BRIEF_6_MONETIZATION_OWNER_OVERNIGHT.md): owner financial control center, **one verified rewarded ad unlocks one episode or film, 15 per user per day by default (owner-configurable)**, coins, Free/Basic/Standard/Premium plans, Kyrgyzstan payment providers and legal readiness, a financial model, and the autonomous overnight order. **It sets the build priority: P0 stability, P1 viewer journey, P2 monetization, P3 owner dashboard, P4 AI studio, P5 brand and marketing, P6 production readiness.** Where it conflicts with an older document, brief 6 wins.
7. [docs/FOUNDER_BRIEF_7_MODELS_INDEPENDENCE.md](docs/FOUNDER_BRIEF_7_MODELS_INDEPENDENCE.md): verify Qwen4, Qwen-Image-3.0, Wan 2.2, Wan 3.0 and HappyWan on official sources; a dynamic, pinned model registry; a fair film benchmark of four pipelines; a full Character Bible; and **film production that continues without Claude** (model router, resumable task contracts, provider-neutral skills in `production/`, local free mode). Order: finish the current series, then the benchmark, then pick the best cost-quality mix. Start at [production/README.md](production/README.md) and [production/STATUS.md](production/STATUS.md); any other agent starts at [AGENTS.md](AGENTS.md).

**Founder feedback (2026-12-16):** the output must be **cinematic and photoreal**, never flat or illustrative. The synthetic flat test images were rejected as a quality reference. All test kits and demos use photoreal, cinematic footage.

## Resume protocol: do this first in any new session or account

1. Read [HANDOFF.md](HANDOFF.md) (written when session 1 hit its usage limit), then [PROJECT_STATUS.md](PROJECT_STATUS.md): current milestone, what is done, what is in flight.
2. Read [NEXT_STEPS.md](NEXT_STEPS.md): the exact next actions, in order.
3. Skim the latest entries of [docs/DEVELOPMENT_LOG.md](docs/DEVELOPMENT_LOG.md) and [docs/DECISIONS.md](docs/DECISIONS.md). Do not re-decide settled decisions without a recorded reason.
4. Run `git log --oneline -20` and `git status` to see what changed since the status file was written.
5. Continue from NEXT_STEPS.md. Do not redo research that already exists in `docs/research/`.

## Keep the record current: required

After every meaningful milestone (and before a context limit, or before ending a session):

- Update `PROJECT_STATUS.md` (state), `NEXT_STEPS.md` (exact next actions), `docs/TASKS.md` (milestone checklist) and `docs/DEVELOPMENT_LOG.md` (dated entry: what changed, files touched, test results).
- Record new decisions in `docs/DECISIONS.md`, risks in `docs/RISKS.md` and defects in `docs/KNOWN_ISSUES.md`.
- Commit and push to `https://github.com/farruhsho/VYORA.git` (`git push origin main`), so another session or account can continue. To start on another machine: `git clone https://github.com/farruhsho/VYORA.git`, then follow this file.

## Repository map

| Path | What |
|---|---|
| `apps/backend` | NestJS 11 + Prisma 6.19 + PostgreSQL 17 API (modular monolith, pg-boss jobs) |
| `apps/web` | Next.js 16 app: viewer at `/`, Creator Studio at `/studio`, Super Admin at `/admin` |
| `apps/mobile` | Flutter 3.38 app (Android + iOS), Riverpod + go_router |
| `packages/contracts` | Shared zod schemas, TS types and the REST route table (`src/routes.ts`) |
| `packages/design-tokens` | Brand tokens: CSS, Tailwind theme, TS and Dart outputs |
| `docs/` | Brief, research, PRD, business rules, architecture, database, design and progress docs |

## Engineering rules (from the founder brief)

- Never fake functionality. That means no fake payments, AI generation, analytics, ad rewards or uploads. Missing credentials mean the integration is built and marked "awaiting configuration". Development mocks are allowed only when isolated from production and flagged `is_test`.
- Never spend money or start paid generation, cloud resources or publishing without explicit founder authorization.
- All wallet and balance changes happen server-side, in DB transactions, with idempotency keys and an append-only ledger.
- API keys never reach a frontend. Provider credentials are encrypted at rest.
- Only the orchestrator edits the shared wiring files (`apps/backend/src/app.module.ts`, `main.ts`, root `package.json`), so parallel agents don't conflict.
- Definition of done: code exists, it's integrated, validated and error-handled, tests pass and docs are updated. A screen without a backend is not done.

## Local development (Windows, no Docker needed)

The setup commands are in `NEXT_STEPS.md` and `docs/DEPLOYMENT.md` once written. Postgres runs locally through the `embedded-postgres` npm package (real Postgres 17 binaries).
