# VYORA — Next steps (exact, in order)

_Last updated: 2026-12-16 (session 1)._

1. **Wait for or verify the `vyora-discovery` workflow outputs** (list in `PROJECT_STATUS.md`). If any are missing, regenerate only those.
2. **Finish the foundation scaffold** (orchestrator only):
   - Root `package.json` with npm workspaces `apps/backend`, `apps/web`, `packages/*`. Root `.gitignore` and `.editorconfig`.
   - `apps/backend`: NestJS 11 skeleton, with config, Prisma service, health endpoint, error envelope filter, request-id, Swagger, Jest.
   - `apps/web`: Next.js 16 + Tailwind 4 skeleton that consumes `@vyora/design-tokens` and `@vyora/contracts`.
   - `scripts/dev-db.mjs`: starts embedded Postgres 17 on port 54329 with data in `.dev/pg`. Create databases `vyora_dev` and `vyora_test`.
   - Install all dependencies up front, so the parallel agents don't run `npm install` concurrently.
3. **Review the architecture output**: build `packages/contracts`, then run `prisma migrate dev --name init` and append `prisma/sql/001_integrity.sql` to the init migration. Apply and seed the reference data (languages, roles, permissions, default business settings).
4. **Launch the implementation workflow** from `docs/IMPLEMENTATION_PLAN.md`. Each work package owns its files exclusively. Backend modules, web areas and the Flutter app run in parallel.
5. **Integrate**: wire the modules into `app.module.ts`, then build, lint, typecheck and test. Fix.
6. **Run the adversarial review workflow** (security, financial integrity, correctness), then fix.
7. **E2E**: Playwright journeys from brief section 19, browser UI verification and Flutter tests.
8. **Write the delivery docs** (brief section 21 list) and `.env.example`. Write CI (GitHub Actions).
9. **Push to GitHub** (`origin` = https://github.com/farruhsho/VYORA.git) after each milestone.
