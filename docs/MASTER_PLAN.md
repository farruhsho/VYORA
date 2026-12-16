# DASTOVIA — Master plan

Scope source: `docs/FOUNDER_BRIEF.md`. Priorities follow brief section 22 (P0 → P3). Detailed parallel work packages are in `docs/IMPLEMENTATION_PLAN.md` (written by the architect).

## How the work is orchestrated

The orchestrator (main Claude session) runs **one workflow per phase** and reviews the results between phases:

1. **Discovery** (`dastovia-discovery`): parallel research agents write `docs/research/*.md`; a synthesis writes `docs/RESEARCH_REPORT.md`. The PRD and business-rules author, the brand/tokens designer and the UX screen-spec designer run alongside. The architect starts after the PRD and API research are in, then two adversarial reviewers check its output and the architect fixes it.
2. **Foundation** (orchestrator, inline): workspace, skeletons, dev DB, dependency install, migration and seed. Only the orchestrator edits shared wiring files.
3. **Implementation**: one agent per work package with exclusive file ownership, built against `packages/contracts` (the API contract) and `schema.prisma` (frozen during the phase; change requests go to the orchestrator).
4. **Integration**: the orchestrator wires the modules, builds, typechecks and tests, then fixes.
5. **Review**: adversarial reviewers per dimension (security, money integrity, correctness, UX completeness), then fixes, then re-verification.
6. **E2E and UI verification**: Playwright journeys (brief section 19), browser screenshots, Flutter widget/integration tests.
7. **Delivery**: docs, Docker, CI, release checklists.

## Architecture summary (details in `docs/ARCHITECTURE.md`)

- NestJS modular monolith, PostgreSQL 17, Prisma, pg-boss jobs, FFmpeg media pipeline, REST `/api/v1`.
- Next.js 16 web for viewer, studio and admin; Flutter for Android and iOS.
- Storage, stream, AI, payment, ads and email adapters are config-driven; paid ones stay "awaiting configuration" until the founder provides credentials and authorizes spend.
