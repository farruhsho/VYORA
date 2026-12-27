# DASTOVIA — Next steps (exact, in order)

_Last updated: 2026-12-24, 22:40 (branch `feature/studio-happywan`: subtitles and free faces)._

**First (2026-12-24), branch `feature/studio-happywan`:**
a) ~~Film of an episode~~ and b) ~~the form for one prompt~~: done, pushed (711e8b2) and on the stand. `docs/series/the-last-message` and `docs/series/render-script.mjs` in this working tree belong to another session: never commit them.
b) Clean up when nobody needs it: worktree `C:\project\dastovia-oneprompt` (its `node_modules` is made of links to `dastovia-studio`: remove the links with `rmdir`, never delete recursively) and branch `backup/one-prompt-4201123`.
c) **On hold since 2026-12-27 (D-049): the text encoder `qwen_3_4b` is deleted, download it from Comfy-Org/Z-Image-Turbo first.** Draw the first real faces (K-057). Needs 5.5 GB of free virtual memory and about 9 GB on C: at the same time. On 2026-12-26 the founder had the lip sync program and the working files of the first version of episode 1 deleted (C: 9.1 GB free). Memory is still short: 4.8 GB free, and Google Drive, which hung on 2026-12-26, alone holds 4.7 GB until it is restarted. Rule of the gate: free memory of at least 5.5 GB, and free disk of at least 17.5 GB minus the free memory. Scripts `draw.py`, `jobs.cjs`, `faces.cjs`, `graphs.cjs`, `mem.py` in `C:\project\vyora-lab\tools-series\faces-and-gate`; look at every face; when they are weak, improve the words in `packages/contracts/src/casting-faces.ts`. Then install ComfyUI on demand on the stand (`comfy-gate.mjs` with its test and the patch of `.dev/stand.mjs`; port 8190, `COMFYUI_URL` and `COMFYUI_GPU_LOCK_PATH` in the API's env).
c2) From `docs/research/studio-gap-2026-12-24/GAP.md`: who plays whom in the whole series is still open; «Снять серию» is built by another session (`C:\project\dastovia-chain`, expect small conflicts in `i18n/messages/{ru,en}/index.ts`, `i18n/server.ts`, `staff.json`, IMPLEMENTATION_PLAN.md); voices need a paid test and a yes of the founder.
d) The first real take of the founder: look at colour and sound (K-054), compare the price, add an unknown file host to `RESULT_HOSTS` within 23 hours (K-043).

**Video Studio (branch `feature/studio-happywan` = `feature/player-reels-ads` + `feature/video-studio`, local, not pushed):** no local video model is ready: the weights of Wan 2.2 5B are deleted (D-038), and the ComfyUI adapter has no graph for 14B. Stills of FLUX.2 klein work. 0) HappyWan (paid, D-045): server part, screens and the fixes after the review are done. Next: bring the branch to the stand (build, no new migration), run `npm run db:seed` on the database of the stand (prices and the rows of the sellers); the screens were walked on a stand of their own, not there; then the founder opens an account at fal.ai, enters the key at `http://localhost:3000/admin` («Настройки платформы» → «Интеграции»), sets the limits per day and month («Лимиты расходов на ИИ»), and makes one short 480p take without a picture (K-043). Watch that take: when its card names an unknown address of the file, add the host to `RESULT_HOSTS` of the seller's adapter within 23 hours, or the paid video is lost; 1) start ComfyUI (`C:/project/vyora-lab/comfyui`), set `COMFYUI_URL=http://127.0.0.1:8188` and `COMFYUI_GPU_LOCK_PATH` in `apps/backend/.env`, run `npm run db:seed`, and walk sandbox → key frame → video take (needs step 0 or 3) → board → select take → G4 against the real GPU; 2) fix what the walk finds and K-040 to K-042; 3) add the Wan 2.2 A14B GGUF graph and recipe (D-038 made 14B the only local video model; what is missing: K-048; the recipe that works: `production/skills/shoot-shot.md`); 4) the founder reviews the PR. Never merge into main without his yes.

## Next, in this order (2026-12-22)

**2026-12-27 (D-049): the local models Wan 2.2 14B, Qwen3-TTS and the text encoder of FLUX.2 klein are deleted.** Steps 0, 2 and 3 below (shooting, casting, covers) need them again, or HappyWan with the founder's yes.

0. ~~New cast of «РАНГ: ПЕПЕЛ» (D-039)~~: done for episode 1 (`cast_v2/final` in the lab, 30 new keys, voices RU and EN, lip sync, sound, cut in `episodes/rang-pepel/e01_v2`). **Next film step: episode 2.** Its script and shot list (`e02`) are of the first version (first cast, old format, deleted video model): write a new list in the tool format in a new folder `e02_v2` and follow `production/skills/README.md`, "The next episode, step by step". First bring the bible to the new cast (K-049).
1. ~~14B recipe~~: done 2026-12-23. **Episode 1 v2 is finished** (30 shots, 69 s, RU and EN, 15 subtitles) and on the stand; the recipe is `production/skills/shoot-shot.md`, the tools to copy for episode 2 are in `episodes/rang-pepel/e01_v2` in the lab.
2. **Rewrite the shoot of «Шестая башня» for 14B:** `episodes/the-sixth-tower/PLAN.md` in the lab and the shoot workflow still assign every shot to the deleted 5B model. Then cast portraits for the founder's approval, then episode 1.
3. **Covers:** «РАНГ: ПЕПЕЛ» has a real poster and cover (`e01_v2/deliver/make_cover.py`). Seven titles of the stand still have a phone frame with blurred sides and a grey name plate: make real ones the same way (stills of FLUX.2 klein). After that `KeyArt.tsx` can show the wide cover on a phone too; today it cuts the poster to 16:9 because of the blurred ones, which cuts the faces of Mira and Jorn.
4. **Owner checks:** open `/admin/finance/revenue` and `/admin/funnel` as the owner; turn on the second factor of the owner account.
5. **Before the first clip is posted:** domain, server, real legal texts, FreedomPay (docs/LAUNCH_PLAN_RU.md).
6. Merge W2-6 (rewarded ads through `google_mobile_ads`) from `wave2-extras`.

## Older list (2026-12-19)


~~Video generation is paused (2026-12-18)~~: the founder ordered a new series on 2026-12-20 and the 14B shoot on 2026-12-22 (D-038).

1. ~~Free the dev database port~~: done 2026-12-18 05:20, PostgreSQL runs on 54329 again.
2. **Wave 2 is integrated** (2026-12-19, PR #1 merged into `main`). The change requests of the package reports (`wave2-assets/reports/` on branch `wave2-assets-from-pc`) are applied, except: W2-3.2 (columns for the upgrade credit instead of the JSON in `verification_facts`), W2-5.3 (store SKUs, backlog U-01), W2-6.6 (`google_mobile_ads`, waits for the founder), W1-X.9 (optional mail template `rights.licence-ending`). Still to do:
   - Walk wave 2 in real Chrome (`apps/web/e2e/monetization.spec.ts`, projects `money-phone` and `money-desktop` of `playwright.real.config.ts`) on the demo catalogue; the clips are in `wave2-assets/demo-clips/` on branch `wave2-assets-from-pc`; screens in `docs/progress/wave-2/`. Turn the `test.fixme` of that spec into `test` once the test account is marked through the owner's route (W4), which empties the viewer cache.
   - Deploy: `docs/DEPLOYMENT.md` (Docker images, `docker-compose.staging.yml`, `npm run bootstrap-owner`).
3. **Walk the Android app** on an emulator against the same API and demo catalogue (W1-6), with screenshots in `docs/progress/wave-1/`.
4. **Wave 3** in the order of the plan, once wave 2 is merged (the wave 2 packages W2-1 to W2-6 and W1-X are built, `e9882fc`).
5. **Brief 7, after the series and only when the founder lifts the pause** (D-031 to D-034; status per item in `production/STATUS.md`): character references, the free benchmark arms A and B-local once the GPU and the disk allow, the comparison report.
6. Waves 4 and 5 in the order of the plan. The founder's list of things only he can do is section 10 of the plan.

## Walk of a wave (real Chrome, real API)

From the repository root, with the database server running:

1. `npm run build -w @platform/backend`, then in `apps/web` `npm run build:kit`.
2. A database whose name ends with `_test`: `DATABASE_URL=.../app_w1_walk_test npm run db:setup` with `NODE_ENV=development` (the development legal texts open the registration), then the demo catalogue: `node apps/backend/dist/cli/content/demo.js C:/project/vyora-lab/kit-cinematic --clips C:/project/vyora-lab/episodes/rang-pepel --clips C:/project/vyora-lab/outputs/recipe` (README in `apps/backend/src/cli/content`).
3. In `apps/web`: `ACCOUNT_DATABASE_URL=<that database> ACCOUNT_SERIES=<address part of a series as the site shows it, e.g. demo-the-name-on-the-will-gtep5r> REAL_API_ENV_DIR=<folder with the .env of the API> npx playwright test -c playwright.real.config.ts`. The screens land in `docs/progress/wave-1/`.

## Local setup (Windows, no Docker)

Run in the repository root.

1. `npm ci`, then `npm run build:packages` and `npm run prisma:generate -w @platform/backend`.
2. Copy `apps/backend/.env.example` to `apps/backend/.env` and fill in the secrets as the file says.
3. `npm run db:start`: PostgreSQL 17 on port 54329, data in `.dev/pg`. It keeps the window open.
4. `npm run db:setup`: creates the database of `DATABASE_URL` in UTF-8, applies the migrations, creates the job queues and writes the reference data. It can run again at any time. An older database that is not UTF-8 is refused: drop it first if nothing in it is needed.
5. `npm run dev:backend` and `npm run dev:web`.
6. Register in the app, confirm the address, then `npm run grant-owner -w @platform/backend -- <email>` makes that account the first owner.

After a change in `schema.prisma` or `prisma/sql`: add a migration, then `npm run db:check` and `npm run db:verify`. Details are in [docs/DATABASE.md](docs/DATABASE.md), section 6.
