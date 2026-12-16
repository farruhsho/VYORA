# DASTOVIA — Next steps (exact, in order)

_Last updated: 2026-12-16 (session 1)._

1. **Wait for or verify the `dastovia-discovery` workflow outputs** (list in `PROJECT_STATUS.md`). If any are missing, regenerate only those.
2. **Finish the foundation scaffold** (orchestrator only):
   - Root `package.json` with npm workspaces `apps/backend`, `apps/web`, `packages/*`. Root `.gitignore` and `.editorconfig`.
   - `apps/backend`: NestJS 11 skeleton, with config, Prisma service, health endpoint, error envelope filter, request-id, Swagger, Jest.
   - `apps/web`: Next.js 16 + Tailwind 4 skeleton that consumes `@platform/design-tokens` and `@platform/contracts`.
   - `scripts/dev-db.mjs`: starts embedded Postgres 17 on port 54329 with data in `.dev/pg`. Create databases `app_dev` and `app_test`.
   - Install all dependencies up front, so the parallel agents don't run `npm install` concurrently.
3. **Architecture amendment for briefs 3 and 4**: after the discovery workflow, run one architect pass (plus a review) to add:
   - security: MFA (TOTP), device and session management, SSRF guard, upload validation and scanning hook, bot/abuse signals, payment reconciliation, fraud flags
   - AI quotas and spending limits, worker isolation, dead-letter queues
   - SEO: slugs, localized SEO metadata, sitemap/hreflang model, translation quality gate for indexing
   - marketing: social accounts, campaigns, content calendar, posts, approvals, media library, UTM links, attribution, marketing spend
   - concurrent-viewer and growth metrics
   - brief 4: the Character Identity System and Character Bible: versioned identity profiles, reference sets, approve/reject/lock with history, continuity state per scene, consistency-check results, voice identity
   It also adds the brief 3 docs list to `docs/IMPLEMENTATION_PLAN.md`.
4. **Review the architecture output**: build `packages/contracts`, then run `prisma migrate dev --name init` and append `prisma/sql/001_integrity.sql` to the init migration. Apply and seed the reference data (languages, roles, permissions, default business settings).
5. **Launch the implementation workflow** from `docs/IMPLEMENTATION_PLAN.md`. Each work package owns its files exclusively. Backend modules, web areas and the Flutter app run in parallel.
6. **Integrate**: wire the modules into `app.module.ts`, then build, lint, typecheck and test. Fix.
7. **Run the adversarial review workflow** (security, financial integrity, correctness), then fix.
8. **E2E + load tests**: Playwright journeys from brief section 19, browser UI verification and Flutter tests.
9. **Write the delivery docs** (brief section 21 list) and `.env.example`. Write CI (GitHub Actions).
10. **Push to GitHub** (`origin` = https://github.com/farruhsho/VYORA.git) after each milestone.
