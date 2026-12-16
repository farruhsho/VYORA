# OSS repository audit — batch A (brief §5.2)

- **Date:** 2026-12-16
- **Scope:** 3 video-platform repos and 3 AI-film-studio repos, listed in `docs/FOUNDER_BRIEF.md` §5.2.
- **Method:** GitHub REST API (repo metadata, `/languages`, `/commits`, `/license`, `/git/trees?recursive=1`) plus reading the raw source of manifests, entry points and security-relevant files through `raw.githubusercontent.com`. Nothing was cloned, installed or executed.
- **Source IDs:** `[A1]`, `[E6]` and similar IDs refer to the URL list in §9. All stars, dates and sizes are as of 2026-12-16.
- **Caveat:** the fetch tool passes pages through a summarising model, which paraphrases instead of quoting verbatim. Version numbers, constants and code findings are therefore model-extracted from the raw files I opened. Before acting on a finding, re-check it against the linked file. Security findings come from reading the code only. None was exploited or tested.
- **Not legal advice.** Do a legal review before shipping anything that depends on third-party model weights.

---

## 1. Summary verdicts

| # | Repo | Exists | License (SPDX) | Commercial use / modification | Obligations | ★ / forks | Last commit (default branch) | Maintenance | Main languages | **Verdict** |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | apivideo/tiktok_clone | yes | **none** (API `license: null`, no LICENSE file) [A1][A2] | **Not granted.** No license means all rights are reserved. | n/a: cannot reuse | 30 / 5 | 2023-03-08 (2 commits total) [A3] | **Abandoned** demo | TypeScript, CSS [A4] | **IGNORE** |
| 2 | alperefesahin/flutter_video_feed | yes | **MIT** [B1][B5] | Yes / yes | Keep the copyright and permission notice ("© 2025 Alper Efe Şahin") [B5] | 167 / 51 | 2025-10-18 [B3] | Stale (~14 months). Self-described "Demo/showcase project (NOT production app)" [B9] | Dart | **BORROW IDEAS ONLY** |
| 3 | Dangtruong-DUT/Tiktok-Clone | yes | **none** (`/license` returns 404) [C5][C1] | **Not granted.** The composer.json `"license":"MIT"` field is inherited from the `laravel/laravel` skeleton and is not a grant from the author [C8]. | n/a. Also commits third-party datasets marked research-only [C15][C16]. | 12 / 2 | 2026-06-08 (last push 2026-06-17) [C4][C1] | Personal learning project, inactive for 6 months | TS 1.8 MB, **PHP 1.1 MB**, Blade, Python [C3] | **BORROW IDEAS ONLY** |
| 4 | benjiyaya/Calliope | yes | **MIT** [D1][D5] | Yes / yes | Keep the notice ("© 2026 Benjiyaya") [D5] | 330 / 80 (25 open issues) | 2026-11-15 (v1.7.0 on 2026-11-14) [D3] | **Active.** Takes outside PRs. | Python, Svelte, TS [D4] | **BORROW IDEAS ONLY** (an attributed port of 2 small modules is allowed) |
| 5 | wexloops/openfield | yes | GitHub shows `NOASSERTION`. The text is **MIT** plus a scope paragraph saying model weights are excluded [E1][E5]. package.json says MIT [E7]. | Yes / yes for the code. **Model weights each have their own terms, and several prohibit commercial use or are geo-restricted** [E6]. | Keep the notice ("© 2026 David Wexler / Strangeloop Studios") [E5]. Per-model license gating is required. | 236 / 51 | 2026-11-03 [E3] | Competition entry ("Comfy's Open Source Higgsfield competition") [E8]. One burst of work, then 6 weeks idle. | TypeScript [E4] | **REUSE CODE, selective and deferred** (only if VYORA self-hosts ComfyUI) |
| 6 | afj176/open-cinema-studio | yes | **MIT** [F1][F5] | Yes / yes for the code. LTX 2.5 weights are under the LTX-2.x Community License [F6]. | Keep the notice ("© 2026 Open Cinema Studio contributors") [F5] | 43 / 4 | 2026-11-03 [F3] | Competition entry [F6]. Idle since release. | Python, JS [F4] | **BORROW IDEAS ONLY** |

**Bottom line:**
- No repo in this batch is a platform backend. Nothing here replaces the planned NestJS, Postgres or entitlement work.
- Repos 1–3 are TikTok clones:
  - Two have no license, so their code cannot be used.
  - The licensed one (#2) is a demo with known controller-lifecycle bugs. It also downloads whole files, which does not work with VYORA's HLS plan (D-008).
- Repos 4–6 are single-user, **local-first ComfyUI studios with no authentication**. Each needs a 24 GB+ GPU and runs on a different persistence layer and custom-node set.
- They are valuable as **design references** for brief §12 (pipeline stages, continuity QC, workflow binding, assembly recipe).
- openfield is the only one written in our language (TypeScript) with reasonable security hygiene.

---

## 2. apivideo/tiktok_clone — IGNORE

| Item | Finding |
|---|---|
| Facts | Created 2022-06-14. Last commit 2023-03-08 ("fix api.video case"). Only 2 commits on `main`. Not archived. 275 KB. [A1][A3] |
| License | `license: null`. No LICENSE file among the 44 files in the tree. package.json has `"private": true` and no license field. [A1][A2][A5] |
| Dependencies [A5] | `next` 12.1.6 (pages router), `react`/`react-dom` 18.1.0, `@api.video/nodejs-client`, `@api.video/react-player`, `@api.video/video-uploader`, `next-pwa`, `swr`, `animate.css`, `react-fast-marquee`, `react-icons`, `react-qr-code`. Dev: TS 4.7.3, ESLint 8.17, Prettier 2.7. |
| Architecture | **Server:** two Next API routes that wrap the api.video SDK using a server `API_KEY` [A6][A7].<br>**Feed:** SWR fetches *all* videos with no pagination and reverses them client-side [A11]. Each item is an `ApiVideoPlayer` (autoplay, muted, loop, chromeless) with `scrollSnapAlign: start`. There is no IntersectionObserver or preloading [A9].<br>**Upload:** goes browser → api.video with a delegated `NEXT_PUBLIC_UPLOAD_TOKEN`, then the client polls status every second [A8].<br>**Likes:** written into api.video video metadata [A10]. |
| Security | 1) `/api/videos?method=patch` has **no auth and no validation**, so anyone can overwrite any video's metadata using the server key [A6].<br>2) The upload token ships to every browser through the `NEXT_PUBLIC_` prefix. Anyone can upload into the account [A8].<br>3) Likes are a client-computed absolute count (read-modify-write race) with no per-user record. Users can like again after a reload [A10].<br>4) Any `method` value other than get/patch leaves the request hanging [A6].<br>5) Next 12.1.6 is an old major. It has had published advisories since then: UNVERIFIED (model knowledge). |
| Reusable code | None (no license). |
| Useful ideas | Only trivial ones: CSS scroll-snap full-screen items and a PWA manifest. The code mainly serves as a **list of anti-patterns**: counters in provider metadata, long-lived public upload tokens, unauthenticated mutation proxies. |
| Incompatible | Pages router on Next 12 (we use Next 16, D-002), vendor lock-in to api.video (we plan R2/Stream adapters, D-008), no backend or data model. |
| **Verdict** | **IGNORE.** |

---

## 3. alperefesahin/flutter_video_feed — BORROW IDEAS ONLY

| Item | Finding |
|---|---|
| Facts | Created 2025-02-19. Last commit 2025-10-18 ("Implement mandatory responsive design system"). 167★. 1 open issue. [B1][B3] |
| License | MIT, © 2025 Alper Efe Şahin [B5]. Reuse is permitted if the notice is kept. |
| Dependencies [B4] | **Declared toolchain:** Dart SDK 3.9.2, Flutter 3.35.4.<br>**Runtime:** `flutter_bloc ^9.1.0`, `get_it ^8.0.3`, `go_router ^14.8.1`, `fpdart ^1.1.0`, `equatable ^2.0.7`, `json_annotation ^4.9.0`, `firebase_core ^3.13.0`, `cloud_firestore ^5.6.6`, `video_player ^2.9.5`, `flutter_cache_manager ^3.4.1`, `preload_page_view ^0.2.0`, `lucide_icons_flutter ^2.0.3`, `intl any`.<br>**Dev:** `build_runner`, `json_serializable`, `very_good_analysis ^6.0.0`. |
| Architecture | **Code structure:** feature-first clean architecture (data / domain / presentation), with a Cubit, use cases, and fpdart `Either` [B2][B7].<br>**Data source:** the Firestore `videos` collection, ordered by `timestamp` then document ID. **Page size 2**, with a `startAfterDocument` cursor [B8].<br>**Playback:**<br>• The **whole MP4** is downloaded with `DefaultCacheManager.getSingleFile` and played through `VideoPlayerController.file` [B6][B7].<br>• Controller cache: a `Map` plus an access-order list, with `_maxCacheSize = 3`. The window is current ±1 page.<br>• Paging uses `PreloadPageView`.<br>• A `WidgetsBindingObserver` pauses all videos on background and re-initialises them on resume [B6].<br>**Preloading:** the next 2 files are preloaded. Pagination is triggered at `index >= len-2` [B7]. |
| Quality / security | **Self-description:** "Demo/showcase project (NOT production app)". The 60 FPS and <300 MB memory targets are listed as unverified [B9].<br>**README accuracy:** the README advertises LRU caching [B10], but the Cubit's `_preloadedFiles` map is **unbounded** [B7].<br>**Static-reading bugs [B6]:**<br>• A concurrent `_getOrCreateController` call can create two controllers for one ID and leak one.<br>• A controller whose `initialize()` fails is never disposed.<br>• Disposal is not awaited.<br>• `_enforceCacheLimit` has a possible spin.<br>• A stale page index can be used after an `await`.<br>**Build:** `firebase_options.dart` is imported [B11] but is not in the tree [B2], so the app does not build as checked out.<br>**Secrets / auth:** no secrets in the tree. No auth by design [B9]. |
| Reusable code | MIT allows it, but **it isn't worth copying**. The controller manager is about one file and has the bugs above. |
| Useful ideas | For `apps/mobile`:<br>1) A **bounded controller window**: current ±1, hard cap of 3, LRU eviction.<br>2) **Pause on app background** and rebuild failed or uninitialised controllers on resume.<br>3) Trigger pagination 2 items before the end.<br>4) A feature-first folder layout. |
| Incompatible | Firestore (we use the NestJS REST API with Postgres). Full-file download caching (we serve HLS ABR, D-008; caching a playlist does not pre-buffer segments). `flutter_bloc` + `get_it` only fits if the mobile team picks Bloc; the brief forbids running multiple state-management systems. |
| **Our fix list if we borrow the pattern** | Single-flight creation per video ID. Dispose on init failure. Await disposal. Re-check the current index after each `await`. Pre-initialise the *next HLS controller* instead of downloading files. Set a byte cap on any cache. |
| **Verdict** | **BORROW IDEAS ONLY.** |

---

## 4. Dangtruong-DUT/Tiktok-Clone — BORROW IDEAS ONLY

| Item | Finding |
|---|---|
| Facts | Created 2025-07-29. Last commit on `main` 2026-06-08. 12★. 191 MB repo. [C1][C4] The GitHub description says "NodeJS + TypeScript + ExpressJS (backend)", but the actual backend is **Laravel 12 / PHP**, as the README also states [C1][C6]. The description is stale. |
| License | **None.** `/license` returns 404 [C5]. Code reuse is not permitted. |
| Stack / dependencies | **Frontend [C7]:**<br>• Next.js 15.4.4, React 19.1, next-intl 4, Radix/shadcn, Tailwind 4, zod 4, `hls.js ^1.6.16`.<br>• **Both** Redux Toolkit (RTK Query) **and** TanStack Query.<br>• `jsonwebtoken` in the frontend bundle.<br>• Storybook 9, Vitest 3, Playwright.<br>**Backend [C8]:**<br>• `laravel/framework ^12`.<br>• **Both** `laravel/sanctum` **and** `tymon/jwt-auth`.<br>• `mateusjunges/laravel-kafka` + `ext-rdkafka`, `google-gemini-php/laravel`, `league/flysystem-aws-s3-v3` (MinIO), `predis`, `phpoffice/phpword`, `smalot/pdfparser`.<br>• Many constraints are `*` (unpinned).<br>**AI service [C9]:** a PhoBERT Vietnamese toxicity classifier using `torch`, `transformers`, `vncorenlp`, `fastapi`, `kafka-python`, `google-generativeai`. Every version is `>=`.<br>**Infra [C6][C10]:** Postgres, Redis, Kafka, MinIO, MailCatcher, Nginx, Docker Compose (dev and prod). |
| Architecture highlights | Laravel layers: Services / Repositories / Jobs / Listeners / Policies.<br>**Video pipeline [C12][C13][C11]:**<br>• Resumable **presigned multipart upload sessions**: 500 MB max, multipart from 50 MB, 15 MB chunks, 1 h presign TTL, 24 h session TTL, mp4/quicktime/webm only.<br>• `ProcessVideoToHlsJob`: tries=3, backoff [60, 300, 900] s, timeout 7200 s, unique until processing.<br>• FFmpeg runs through Symfony Process with **argv arrays** (no shell): libx264 veryfast CRF 23, maxrate/bufsize per rung, AAC, 6 s VOD segments, independent segments.<br>• Ladder: 360p 800k, 480p 1400k, 720p 2800k, 1080p 5000k, 1440p 8000k. maxrate is about 1.07× the bitrate and bufsize about 1.5×.<br>**Domain (from migration names) [C2]:**<br>• Social: follows, posts, media, hashtags, mentions, likes, bookmarks.<br>• Postgres full-text `search_vector` on users and posts, plus counter CHECK constraints.<br>• Moderation and admin: notifications, admin/activity logs, bans, moderation columns, **appeals with guest appeal tokens**, AI moderation reports.<br>• AI and wellbeing: AI copilot, prompt templates (locked, categorised), AI usage logs, RAG document chunks, scheduled posts, screen-time/wellness rules. |
| Security | **Secrets:** none committed in the ~64% of the tree I scanned [C2].<br>**`.env.example` [C10]:** weak dev default passwords and `CORS_ALLOW_ORIGIN=*`.<br>**Hygiene:** `__pycache__/*.pyc` is committed, and so is `.claude/settings.json`, which contains a broad Bash allowlist and local paths [C2][C14].<br>**FFmpeg service [C11]:** an input path starting with `-` could be read as an option (no `--`), and the `$label` used in a path join is unvalidated. Both from static reading.<br>**Architecture:** two auth systems and two client data-fetching layers. |
| Legal | The repo **redistributes the ViHSD and UIT-ViCTSD CSVs**, while its own dataset READMEs say research-only and "don't redistribute" [C15][C16]. Copying anything under `ai/` could pull in dataset-license contamination. |
| Reusable code | None (no license; PHP). |
| Useful ideas | 1) Defaults for upload sessions and the HLS ladder in our dev FFmpeg pipeline (D-008), adapted to **9:16**: label renditions by the short side, e.g. 1080×1920 = "1080p".<br>2) Unique encode jobs with bounded retries and backoff on pg-boss (D-004).<br>3) Postgres FTS columns and counter CHECK constraints.<br>4) Moderation → appeal-token → admin-log data model for the Super Admin.<br>5) An `ai_usage_logs` table for gateway cost accounting. |
| Incompatible | Laravel/PHP, Kafka (we decided on no Redis or Kafka at launch, D-004), Vietnamese-only moderation model, MinIO. |
| **Verdict** | **BORROW IDEAS ONLY.** |

---

## 5. benjiyaya/Calliope — BORROW IDEAS ONLY (attributed port of 2 small modules allowed)

| Item | Finding |
|---|---|
| Facts | Created 2026-07-27. v1.7.0 released 2026-11-14 ("agent engine rewrite"). Last commit 2026-11-15. Merges outside PRs (#107, #108). 330★, 80 forks, 25 open issues. [D1][D3] |
| License | MIT, © 2026 Benjiyaya, no extra clauses [D5]. |
| Dependencies | **Backend [D7]:** `fastapi>=0.115`, `uvicorn[standard]>=0.32`, `aiosqlite>=0.20`, `pydantic>=2.9`, `pydantic-settings>=2.6`, `httpx>=0.27`, `python-multipart>=0.0.12`, `comfy-sdk>=0.5`, `comfy-mcp>=0.10`, `mcp>=2.0`. The constraints are `>=`, but a `uv.lock` is committed [D2].<br>**Web [D8]:** SvelteKit ^2.70, Svelte 5, Vite 6, adapter-static, Tailwind 3, `three` 0.185.1, `mannequin-js` 5.2.3, `@xyflow/svelte`, `@tanstack/svelte-query`. |
| Architecture | **Server:** FastAPI + SQLite, media stored in folders, 13 routers (agent, assets, canvas, jobs, scenes, shots, story, workflows and others) [D2][D6].<br>**Pipeline:** Story → Assets → Script → Video → ffmpeg export [D6].<br>**ComfyUI:** reached **over HTTP only**. Users import API-format workflows, and **role tags in node titles** like `(Input:prompt)` bind the inputs. Recognised roles: prompt, negative, width, height, character, location, image, video, audio, seed, duration, latent, each with aliases. Output roles: image, video, latent [D14]. The patcher writes values by node ID and `class_type`→field mapping [D15].<br>**Queue:** a SQLite `jobs` table, single worker, `reset_stale_jobs` after a crash, cooperative cancel, and `defer_after` ordering. Retries are manual only [D16].<br>**Agents:**<br>• A main agent plus Planner, Story, Script, Assets and Video sub-agents, each limited to **scoped tool grants**.<br>• Writes are checked against the DB.<br>• **Review cards appear before renders.**<br>• Prompt "skills" live in SKILL.md files: character-consistency, scene-to-video, video-continuation and others. [D6][D2]<br>**LLM:** OpenAI-compatible endpoints only (the default is a local `127.0.0.1:11434/v1`) [D6][D9].<br>**Export recipe [D17]:** normalise to 1920×1080 (scale+pad), majority fps, SAR 1, 48 kHz stereo; `xfade`/`acrossfade` 0.5 s; `loudnorm=I=-16:TP=-1.5:LRA=11` then `aresample=48000`; libx264 medium CRF 20; AAC 192k; `+faststart`.<br>**Tests:** about 70 pytest files [D2]. |
| Security | **API:** no authentication, and CORS is `allow_origins=["*"]` with `allow_credentials=True` [D10]. The default bind is 127.0.0.1 [D11].<br>**Keys:** LLM and Comfy API keys are written to disk as **plaintext JSON** [D11].<br>**Optional agent shell tool:** off by default. It uses `create_subprocess_exec` with no shell, a workspace jail, env-secret stripping and user approval. But it relies on a **denylist**, so `env bash -c …` style wrappers may get through (static reading) [D12].<br>**Sandbox:** none at the VM level, by the tool's own admission [D12]. |
| Licensing risk | The continuity feature ("H3 motion context") depends on **MiniMax H3** models [D6]. Per openfield's notices, these are **not licensed in the US, EU, UK or South Korea**, and require written authorisation above US$20M revenue [E6]. That is a secondary source; I did not open the primary MiniMax license. |
| Reusable code | MIT allows porting. The two worth porting to TypeScript (with an MIT notice) are `comfyui/roles.py` (tag grammar) and the filter graph in `export/runner.py`. Do not reuse anything else. |
| Useful ideas | 1) **Role-tag binding** lets Super Admins upload ComfyUI workflows and map them to the model registry without code (brief §11.5–11.6).<br>2) **Sub-agent tool grants plus a human review card before spend** fits Claude-as-orchestrator under cost control (brief §11.7, §12).<br>3) Recovery and cancellation semantics for stale jobs, to apply to pg-boss.<br>4) The assembly recipe for the VIDEO ASSEMBLY stage.<br>5) Continuity skills as prompt templates.<br>6) Using last-frame or latent carry-over between clips for continuity. |
| Incompatible | Python/FastAPI, SQLite, Svelte; single-user local; shell tool (**never port**); plaintext key storage (we need encrypted secrets); H3 dependency. |
| **Verdict** | **BORROW IDEAS ONLY.** The port described above is optional and attributed. |

---

## 6. wexloops/openfield — REUSE CODE (selective, deferred)

| Item | Finding |
|---|---|
| Facts | Created 2026-10-28. Last commit 2026-11-03 (PRs #2–#8). Dependabot advisories for vite, body-parser and fast-uri were patched on 2026-10-29. 236★, 51 forks, 3 open issues. Built for "Comfy's Open Source Higgsfield competition". [E1][E3][E8] |
| License | The LICENSE file is MIT, © 2026 David Wexler / Strangeloop Studios. GitHub's detector reports `NOASSERTION` because of an added paragraph: the license "covers OpenField's own source code only" and **does not cover model weights** [E5]. package.json `license: MIT` [E7]. |
| Dependencies [E7] | `fastify ^5.2`, `@fastify/static`, `@fastify/websocket`, `@comfyorg/sdk ^0.5`, `@modelcontextprotocol/sdk ^1.32.1`, `better-sqlite3 ^11.7`, `react`/`react-dom ^19`, `three ^0.186.1`, `ws`, `zod ^4.6.7`, `qrcode-generator`, Fontsource fonts. Dev: `vite ^6.4.5`, `tsx`, TS 5.7, `concurrently`. Runtime needs [E8]: Node 22+, Python 3.10–3.12, ComfyUI 0.38+, ffmpeg. |
| Hardware [E8] | Video needs **≥24 GB VRAM** (measured on an RTX 5090 32 GB, only NVIDIA tested); stills need 12–16 GB. Disk: about **72 GB** core, about **334 GB** with all bundles. |
| Architecture | **App:** a Vite+React SPA and a Fastify server on :3161. Jobs go through `@comfyorg/sdk` → `comfy-api-proxy` :8189 → ComfyUI :8188. Data in SQLite. A `/live` WebSocket. An **MCP server with 31 tools**. [E8][E10]<br>**Graph builders:** about 20 **TypeScript graph builders** in `server/graphs/*.ts` (ltx25, director, edit, reshoot, stage, cast, upscale, hdr, seam and others) plus about 75 committed API-format workflow JSONs [E2].<br>**Builder style [E11]:**<br>• Graphs are plain objects with string node IDs and `[nodeId, outIdx]` refs.<br>• Colour grade is done as `GLSLShader` uniforms.<br>• Speed ramps use RIFE.<br>• Shot planning uses an LLM graph (`TextGenerateLTX2Prompt` + Gemma 3 12B), and cuts use VHS_LoadVideo / ImageBatch / AudioConcat.<br>**Deploy:** RunPod Dockerfile and template [E2]. |
| Security | The best of the six repos.<br>**Default mode [E10][E9]:** binds 127.0.0.1 with **no auth**. A **Host-header and Origin allowlist** blocks DNS rebinding and CSRF, and `Origin: null` is refused on non-GET requests.<br>**Request handling [E10]:**<br>• 64 MiB body limit.<br>• Inputs must be UUID asset tokens or take IDs. **Raw file paths are refused.**<br>• Server-managed path keys are stripped from request bodies.<br>• `realpath` containment is checked on file serving.<br>**"Judge" mode [E12]:**<br>• Password plus a signed cookie (7 days).<br>• Login limiter: 5 failures per address and 40 overall per 15 min.<br>• **Daily render cap** (default 20).<br>• Input clamps: 720p, 5 s, 30 steps, 121 frames, ≤4 variants.<br>• Destructive routes are blocked.<br>**Gaps:** no rate limiting in default mode, and a LAN phone-upload listener [E10]. |
| Model licensing (from [E6]; secondary) | **Commercial OK:** Qwen-Image/Edit, Z-Image Turbo, SeedVR2, DWPose and YOLOX (Apache-2.0); TRELLIS.2, BiRefNet, MoGe-2 and RIFE (MIT); RealESRGAN (BSD-3).<br>**Revenue-capped:** LTX-2.x Community License, free under US$10M annual revenue, affiliates counted together. This is confirmed against the license text via search [L1][L2][L3].<br>**Allowed, with use exclusions:** Meta DINOv3 and SAM 3.1 exclude military and ITAR uses. Gemma follows Google's terms.<br>**NO commercial use:** FLUX.2-dev and its Turbo LoRA (FLUX Non-Commercial), 4x-UltraSharp (CC BY-NC-SA).<br>**Geo-restricted:** MiniMax H3.<br>**GPL-3.0:** ComfyUI, VideoHelperSuite and KJNodes. openfield talks to them over HTTP only and bundles none of their code. |
| Reusable code | This is the only TypeScript studio in the batch.<br>**What to reuse:** `server/graphs/*` builders for **commercially-licensed models only** (LTX-2.5 under the revenue cap, Qwen-Image/Edit, SeedVR2, RealESRGAN, RIFE) and the matching `workflows/*.json`. They would become a `packages/comfy-graphs` library, called by a NestJS ComfyUI provider adapter.<br>**Obligation:** an MIT notice in `THIRD_PARTY_NOTICES.md` and in file headers.<br>**Precondition:** a founder decision to self-host ComfyUI (§8). |
| Useful ideas | 1) Its THIRD_PARTY_NOTICES model matrix is a template for registry fields (brief §11.5 "Geographic restrictions"): `license_id`, `commercial`, `revenue_cap_usd`, `geo_block[]`, `attribution_ui`, `aup_exclusions`.<br>2) A Host/Origin allowlist for any internal tool UI.<br>3) Judge-mode caps as a model for **per-plan generation quotas and input clamps**.<br>4) Render tiers (480p, 720p, 1080p).<br>5) An MCP tool surface for agent-driven production. |
| Incompatible | Fastify server (we run Nest), better-sqlite3 (we run Postgres), React SPA (we run Next 16), single-user design. FLUX.2-dev, UltraSharp and H3 bundles are **forbidden** for VYORA. |
| **Verdict** | **REUSE CODE, selective and deferred**, with the license obligations above. Copy no defaults that enable non-commercial or geo-restricted models. |

---

## 7. afj176/open-cinema-studio — BORROW IDEAS ONLY

| Item | Finding |
|---|---|
| Facts | Created 2026-11-03. Last commit 2026-11-03 (merge of PR #1, "visual memory for location continuity"). 43★, 4 forks. 143 MB (demo media). Default branch `master`. Entered in the challenge's "Open Weights Only" category with the LTX bonus. [F1][F3][F6] |
| License | MIT, © 2026 Open Cinema Studio contributors [F5]. The README says weights keep their own licenses and are not redistributed [F6]. |
| Dependencies | `requirements.txt` contains only `websocket-client>=1.8,<2` [F7]. Everything else is the Python stdlib `http.server`, vanilla JS, and a ComfyUI custom-node pack (`comfyui-open-cinema`, with OFL fonts) [F2][F8].<br>**Models [F6][F10]:**<br>• HiDream-O1 (README: MIT)<br>• FLUX.2 Klein 4B (README: Apache-2.0)<br>• Qwen-Image-Edit-2511 + Lightning (Apache-2.0)<br>• **LTX 2.5** (LTX-2.x Community, gated)<br>• Gemma 4 12B / E4B (README: Apache-2.0)<br>• SeedVR2 3B (Apache-2.0)<br>The manifest lists 17 files, each with **SHA-256 and byte size**, about **120 GB** in total. |
| Hardware [F6] | NVIDIA 24 GB VRAM and 64 GB RAM. About 45 s per 4 s shot at 1280×704. About 4.5 min per 4 s shot for the 1080p master. |
| Architecture | **Pipeline [F6][F2]:** the one closest to brief §12.3. Steps: story (Gemma writers) → cast portrait → world plate with a **people-check** → storyboard sketch → shot keyframes (Qwen Edit with cast and world references) → LTX i2v **with synchronized audio** → keyframe-to-keyframe → **VLM continuity reviews** (scene state, frame-state review, video continuity review, workflows 16–18) → edit → SeedVR2 1080p master → titles, credits and trailer score. "Continue" shots start from the previous shot's last frame.<br>**Persistence [F9]:** JSON files (`projects/<id>/project.json`, atomic replace, RLock).<br>**Jobs [F9]:**<br>• A `PriorityQueue` served by one GPU worker thread, with deduplication of live jobs.<br>• `_block_dependents` marks downstream jobs blocked when one fails.<br>• On startup, running jobs are marked `interrupted`.<br>**Edit recipe [F9]:** 24 fps, yuv420p, 48 kHz; hard cuts with a 0.03 s edge fade; dissolves are `xfade`/`acrossfade` 0.6 s; `loudnorm=I=-16:TP=-1.5:LRA=11`; optional finish chain is unsharp, vignette and noise.<br>**Testing:** about 28 test files, plus benchmark and film-evaluation tooling [F2]. |
| Security | **Exposure:** no auth, no Host validation (DNS rebinding possible), and JSON is parsed regardless of Content-Type (cross-site form-POST CSRF on routes like delete or render) [F8].<br>**Path traversal in `/media/` (static reading, not executed):** `/media/%2E%2E/<file>` gives `project_id=".."`, which passes the `resolve().parent` containment check. That allows reading files in the parent of `projects/` [F8].<br>**Uploads:** `set_keyframe` accepts any file extension [F9].<br>**Error handling:** errors return `str(error)` to the client [F8].<br>**Mitigations:** it binds to loopback by default, and the README says remote deployment "needs additional design" [F6][F8]. |
| Reusable code | MIT allows it, but none is worth taking: Python stdlib server, JSON-file persistence. The workflow JSONs could serve as reference data. |
| Useful ideas | 1) **Stage list and QC gates** for the §12.3 production state machine: people-check, VLM frame/continuity review, last-frame continuation.<br>2) A **model manifest with SHA-256, size and gated flag** for any self-hosted weights.<br>3) Dependency blocking of downstream jobs, and marking jobs interrupted on restart, applied to pg-boss.<br>4) A second, independent confirmation of the loudnorm −16 LUFS assembly settings.<br>5) Benchmark fixtures for evaluating films. |
| Incompatible | Python stdlib server, JSON persistence, single GPU thread, custom ComfyUI node pack (runs inside the GPL-3 ComfyUI process). |
| **Verdict** | **BORROW IDEAS ONLY.** |

---

## 8. Cross-repo guidance (do not combine blindly)

| Topic | Guidance |
|---|---|
| Conflicting foundations | The three studios use **three persistence models** (SQLite, better-sqlite3, JSON files), **three job queues**, and **different ComfyUI custom-node and model sets**: H3 extensions in Calliope; VHS, KJNodes, LTXVideo and SeedVR2 in openfield; their own node pack with HiDream, Qwen-Edit-2511 and LTX 2.5 in open-cinema-studio. Their workflows are **not interchangeable**. If we self-host, build one pinned ComfyUI image with a node and model lockfile, and admit only workflows that pass a license gate. |
| Trust boundary | None of the three studios has multi-user auth. Any ComfyUI we run must sit on a **private network behind the NestJS AI Gateway**: no public port, gateway-issued jobs only, per-user quotas. The gateway owns auth, cost, approvals and audit. |
| Copyleft | No repo in this batch is copyleft. ComfyUI, VideoHelperSuite and KJNodes are GPL-3.0 [E6]. Keep the HTTP-only boundary openfield uses, and never import or bundle ComfyUI Python code into VYORA packages. Whether running GPL-3 software server-side without distributing it triggers obligations: UNVERIFIED (model knowledge). Get legal confirmation. |
| Model license gate (registry, brief §11.5) | **Block:** FLUX.2-dev and its Turbo LoRA, 4x-UltraSharp, MiniMax H3 and its LoRAs/encoders [E6].<br>**Allow, with a revenue-cap flag:** LTX-2.x [L1][L2][E6].<br>**Allow, with AUP flags:** DINOv3, SAM 3.1, Gemma [E6].<br>**Allow:** Apache-2.0 and MIT weights listed in [E6][F6].<br>Every registry entry needs a primary license URL before it is enabled. |
| Mobile feed (Flutter) | Take the bounded controller window and lifecycle handling from #2, with our fix list from §3. Stream HLS rather than caching whole files. Whether `video_player` plays HLS on Android and iOS: UNVERIFIED (model knowledge); confirm in the mobile spike. |
| Web feed (Next.js) | Scroll-snap from #1, plus an IntersectionObserver for play/pause (#1 lacks one), plus `hls.js` (used by #3 [C7]). Write it ourselves. |
| Media backend | Use #3's upload-session and ladder defaults as **starting config** for the dev FFmpeg/HLS pipeline (D-008), re-labelled for portrait. Use argv-array process spawning and validate file names that start with `-` or contain `..`. |
| Assembly | Both studios (#4 [D17] and #6 [F9]) converge on: normalise fps, resolution and SAR; 48 kHz; 0.5–0.6 s xfade/acrossfade; `loudnorm I=-16 TP=-1.5 LRA=11`; `+faststart`. Use this as the default VIDEO ASSEMBLY profile, configurable per platform. |
| Orchestration | Calliope's sub-agent tool grants plus a review card before spend, together with open-cinema-studio's dependency blocking and interrupted-job handling, map onto the pg-boss stage machine in brief §12.3, where every stage must be independently resumable. |

---

## 9. Sources (all opened 2026-12-16)

**apivideo/tiktok_clone**
- [A1] https://api.github.com/repos/apivideo/tiktok_clone
- [A2] https://api.github.com/repos/apivideo/tiktok_clone/git/trees/main?recursive=1
- [A3] https://api.github.com/repos/apivideo/tiktok_clone/commits?per_page=5
- [A4] https://api.github.com/repos/apivideo/tiktok_clone/languages
- [A5] https://raw.githubusercontent.com/apivideo/tiktok_clone/main/package.json
- [A6] https://raw.githubusercontent.com/apivideo/tiktok_clone/main/src/pages/api/videos/index.ts
- [A7] https://raw.githubusercontent.com/apivideo/tiktok_clone/main/src/pages/api/videos/[videoId].ts
- [A8] https://raw.githubusercontent.com/apivideo/tiktok_clone/main/src/components/upload/index.tsx
- [A9] https://raw.githubusercontent.com/apivideo/tiktok_clone/main/src/components/video/index.tsx
- [A10] https://raw.githubusercontent.com/apivideo/tiktok_clone/main/src/components/sidebar/index.tsx
- [A11] https://raw.githubusercontent.com/apivideo/tiktok_clone/main/src/pages/index.tsx
- [A12] https://raw.githubusercontent.com/apivideo/tiktok_clone/main/README.md

**alperefesahin/flutter_video_feed**
- [B1] https://api.github.com/repos/alperefesahin/flutter_video_feed
- [B2] https://api.github.com/repos/alperefesahin/flutter_video_feed/git/trees/main?recursive=1
- [B3] https://api.github.com/repos/alperefesahin/flutter_video_feed/commits?per_page=8
- [B4] https://raw.githubusercontent.com/alperefesahin/flutter_video_feed/main/pubspec.yaml
- [B5] https://raw.githubusercontent.com/alperefesahin/flutter_video_feed/main/LICENSE
- [B6] https://raw.githubusercontent.com/alperefesahin/flutter_video_feed/main/lib/features/video_feed/presentation/view/video_feed_view.dart
- [B7] https://raw.githubusercontent.com/alperefesahin/flutter_video_feed/main/lib/features/video_feed/presentation/bloc/video_feed_cubit.dart
- [B8] https://raw.githubusercontent.com/alperefesahin/flutter_video_feed/main/lib/features/video_feed/data/repository_impl/video_feed_repository_impl.dart
- [B9] https://raw.githubusercontent.com/alperefesahin/flutter_video_feed/main/PROJECT_STATUS.md
- [B10] https://raw.githubusercontent.com/alperefesahin/flutter_video_feed/main/README.md
- [B11] https://raw.githubusercontent.com/alperefesahin/flutter_video_feed/main/lib/main.dart

**Dangtruong-DUT/Tiktok-Clone**
- [C1] https://api.github.com/repos/Dangtruong-DUT/Tiktok-Clone
- [C2] https://api.github.com/repos/Dangtruong-DUT/Tiktok-Clone/git/trees/main?recursive=1 (read up to about 300k of 470k characters)
- [C3] https://api.github.com/repos/Dangtruong-DUT/Tiktok-Clone/languages
- [C4] https://api.github.com/repos/Dangtruong-DUT/Tiktok-Clone/commits?per_page=8
- [C5] https://api.github.com/repos/Dangtruong-DUT/Tiktok-Clone/license (404)
- [C6] https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/README.md
- [C7] https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/frontend/package.json
- [C8] https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/backend/composer.json
- [C9] https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/ai/requirements.txt
- [C10] https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/.env.example
- [C11] https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/backend/app/Services/Video/FfmpegService.php
- [C12] https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/backend/config/video.php
- [C13] https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/backend/app/Jobs/ProcessVideoToHlsJob.php
- [C14] https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/.claude/settings.json
- [C15] https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/ai/data/raw/vihsd/README.md
- [C16] https://raw.githubusercontent.com/Dangtruong-DUT/Tiktok-Clone/main/ai/data/raw/ViCTSD/README.md

**benjiyaya/Calliope**
- [D1] https://api.github.com/repos/benjiyaya/Calliope
- [D2] https://api.github.com/repos/benjiyaya/Calliope/git/trees/main?recursive=1 (truncated by the API after about 334 paths)
- [D3] https://api.github.com/repos/benjiyaya/Calliope/commits?per_page=8
- [D4] https://api.github.com/repos/benjiyaya/Calliope/languages
- [D5] https://raw.githubusercontent.com/benjiyaya/Calliope/main/LICENSE
- [D6] https://raw.githubusercontent.com/benjiyaya/Calliope/main/README.md
- [D7] https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-backend/requirements.txt
- [D8] https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-web/package.json
- [D9] https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-backend/calliope_config.example.json
- [D10] https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-backend/src/calliope/main.py
- [D11] https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-backend/src/calliope/config.py
- [D12] https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-backend/src/calliope/agent/capabilities/shell.py
- [D13] https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-backend/src/calliope/agent/capabilities/sql.py (fixed parameterised queries only)
- [D14] https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-backend/src/calliope/comfyui/roles.py
- [D15] https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-backend/src/calliope/comfyui/patcher.py
- [D16] https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-backend/src/calliope/queue/manager.py
- [D17] https://raw.githubusercontent.com/benjiyaya/Calliope/main/calliope-backend/src/calliope/export/runner.py

**wexloops/openfield**
- [E1] https://api.github.com/repos/wexloops/openfield
- [E2] https://api.github.com/repos/wexloops/openfield/git/trees/main?recursive=1
- [E3] https://api.github.com/repos/wexloops/openfield/commits?per_page=8
- [E4] https://api.github.com/repos/wexloops/openfield/languages
- [E5] https://raw.githubusercontent.com/wexloops/openfield/main/LICENSE
- [E6] https://raw.githubusercontent.com/wexloops/openfield/main/THIRD_PARTY_NOTICES.md (secondary source for model licenses)
- [E7] https://raw.githubusercontent.com/wexloops/openfield/main/package.json
- [E8] https://raw.githubusercontent.com/wexloops/openfield/main/README.md
- [E9] https://raw.githubusercontent.com/wexloops/openfield/main/.env.example
- [E10] https://raw.githubusercontent.com/wexloops/openfield/main/server/index.ts (first ~100k characters)
- [E11] https://raw.githubusercontent.com/wexloops/openfield/main/server/graphs/director.ts
- [E12] https://raw.githubusercontent.com/wexloops/openfield/main/server/judge.ts

**afj176/open-cinema-studio**
- [F1] https://api.github.com/repos/afj176/open-cinema-studio
- [F2] https://api.github.com/repos/afj176/open-cinema-studio/git/trees/master?recursive=1
- [F3] https://api.github.com/repos/afj176/open-cinema-studio/commits?per_page=8
- [F4] https://api.github.com/repos/afj176/open-cinema-studio/languages
- [F5] https://raw.githubusercontent.com/afj176/open-cinema-studio/master/LICENSE
- [F6] https://raw.githubusercontent.com/afj176/open-cinema-studio/master/README.md
- [F7] https://raw.githubusercontent.com/afj176/open-cinema-studio/master/requirements.txt
- [F8] https://raw.githubusercontent.com/afj176/open-cinema-studio/master/app/server.py
- [F9] https://raw.githubusercontent.com/afj176/open-cinema-studio/master/app/studio.py (first ~100k of 268k characters)
- [F10] https://raw.githubusercontent.com/afj176/open-cinema-studio/master/app/model_manifest.json

**LTX-2 license.** Seen only through search-result excerpts of the license text; I did not open the full PDF or HTML.
- [L1] https://huggingface.co/Lightricks/LTX-2.3/blob/main/LICENSE
- [L2] https://ltx.io/model/license
- [L3] https://scancode-licensedb.aboutcode.org/ltx-2-cla-2026.html
