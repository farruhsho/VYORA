# DASTOVIA — Next steps (exact, in order)

_Last updated: 2026-12-17 (chief architect, after the collected requests)._

1. **Finish wave 1** (W1-1 to W1-6 of `docs/IMPLEMENTATION_PLAN.md`). Each package ends with its own tests. Uncommitted files in the module folders belong to the engineer of that package.
2. **Integrate wave 1** (plan, section 2): register modules, jobs and publication checks, check that the 73 routes of wave 0 are bound, build the rollup per title (S-7).
3. **Hook up what the collected requests prepared** (plan, section 9):
   - S-10: a new series uses `defaultFreeEpisodeCount()` and `series.free_episode_count_auto`. Today it gets 10 free episodes.
   - S-12: `media.setAssetFocus` and `focus` in the answers of the catalog. Then take both out of `route-plan.ts`.
   - S-13: `node tool/generate.mjs` in `apps/mobile`, then `flutter analyze` and `flutter test`.
   - S-9: split the packages named in the plan before wave 2 starts.
4. **Green run of everything**: `npm run db:verify`, lint, typecheck and tests of all workspaces, web build, Android debug build. Two heavy commands at a time, through `node scripts/heavy.mjs`.
5. **Review wave 1** with `docs/REVIEW_CHECKLISTS.md`, fix, commit, push.
6. **Wave 2, money** (W2-1 to W2-6). Read BR-521, BR-627, BR-727, BR-728 and D-022 to D-029 first: they are new.
7. **Brief 7, after the series** (D-031 to D-034; status per item in `production/STATUS.md`): run `python production/dp.py run production/jobs/rang-pepel/character-refs.json --free-only` and let a person pick; free only (D-032): no grant, pipelines C and D are not run. Make the benchmark plan local-only, then, once episodes 1 to 3 are cut and the GPU is free, run `production/benchmarks/2026-12-film/` for A and B-local (3 takes per scene, blind scoring); test a local Qwen for planning if the disk allows (keep 12 GB free), write the comparison report and pick the production mix.
8. Waves 3, 4 and 5 in the order of the plan. The founder's list of things only he can do is section 10 of the plan.

## Local setup (Windows, no Docker)

Run in the repository root.

1. `npm ci`, then `npm run build:packages` and `npm run prisma:generate -w @platform/backend`.
2. Copy `apps/backend/.env.example` to `apps/backend/.env` and fill in the secrets as the file says.
3. `npm run db:start`: PostgreSQL 17 on port 54329, data in `.dev/pg`. It keeps the window open.
4. `npm run db:setup`: creates the database of `DATABASE_URL` in UTF-8, applies the migrations, creates the job queues and writes the reference data. It can run again at any time. An older database that is not UTF-8 is refused: drop it first if nothing in it is needed.
5. `npm run dev:backend` and `npm run dev:web`.
6. Register in the app, confirm the address, then `npm run grant-owner -w @platform/backend -- <email>` makes that account the first owner.

After a change in `schema.prisma` or `prisma/sql`: add a migration, then `npm run db:check` and `npm run db:verify`. Details are in [docs/DATABASE.md](docs/DATABASE.md), section 6.
