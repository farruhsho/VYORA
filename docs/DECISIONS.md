# VYORA — Decision record

Format: `D-NNN | date | decision | why | alternatives rejected`. Newest last. Don't silently reverse a decision; add a new entry that supersedes it.

| ID | Date | Decision | Why | Rejected alternatives |
|---|---|---|---|---|
| D-001 | 2026-12-16 | Monorepo with **npm workspaces** (`apps/*`, `packages/*`) | npm ships with Node; pnpm and yarn aren't installed; fewer tools for the founder | pnpm, Turborepo, Nx (can be added later) |
| D-002 | 2026-12-16 | Pin stable majors: **TypeScript 5.9, NestJS 11, Prisma 6.19, Next.js 16, React 19, Tailwind 4, zod 4, PostgreSQL 17** | TS 7 (native compiler) isn't yet proven with Nest decorator metadata; Nest 12 and Prisma 7/8 are newer majors with migration churn; stability first | TS 7, Nest 12, Prisma 7/8-rc |
| D-003 | 2026-12-16 | Local dev DB = **embedded-postgres** (real PG 17 binaries via npm), port 54329, data in `.dev/pg` | Docker isn't installed; verified working on this machine; same engine as prod | SQLite (wrong engine), PGlite (WASM, partial compatibility), requiring a Docker install |
| D-004 | 2026-12-16 | **No Redis at launch**: background jobs on **pg-boss 10** (Postgres); rate limiting with `@nestjs/throttler` in-memory per instance | One less service to run and pay for; jobs are transactional with domain writes; Redis can be added when there are multiple instances | BullMQ + Redis |
| D-005 | 2026-12-16 | **One Next.js app** for viewer (`/`), Creator Studio (`/studio`) and Super Admin (`/admin`) | Shared design system and API client; backend enforces RBAC; less duplication | Three separate Next apps |
| D-006 | 2026-12-16 | Moved the untouched `flutter create` template from the repo root to **`apps/mobile`** | Brief section 8.1 monorepo layout; the template had no custom code | Keeping Flutter at the root |
| D-007 | 2026-12-16 | Every paid provider (AI, payments, ads, Cloudflare) gets a real adapter that is **"awaiting configuration"** without credentials. Dev-only mock providers are flagged `is_test` and refused in production | Brief section 2.4 forbids fake functionality; brief section 2.5 forbids spending without authorization | Simulated success |
| D-008 | 2026-12-16 | Dev media = local disk storage + **FFmpeg HLS packaging**. Prod = Cloudflare R2 + Stream (adapters) | FFmpeg is installed, so dev playback is real ABR HLS with no paid service | Mock video URLs |
| D-009 | 2026-12-16 | Progress is tracked in git-committed docs (`CLAUDE.md` resume protocol, `PROJECT_STATUS.md`, `NEXT_STEPS.md`, `docs/*`) and pushed to GitHub | Founder asked that any other session or account can resume from git | Relying on Claude's local memory |
| D-010 | 2026-12-16 | **Visual design is made in Claude Design** (Design System artifact + Design canvas artifacts). `packages/design-tokens/tokens.json` stays the code-side source of truth and is mirrored into the Design System artifact. | Founder request; reviewable visual designs before UI code | Code-only design |
| D-011 | 2026-12-16 | CI on GitHub Actions: Postgres 17 service, lint/typecheck/test/build, Flutter analyze/test/APK, **macOS job builds iOS without codesign** | Only way to compile iOS from a Windows dev machine (R-001) | Local iOS builds (impossible here) |
