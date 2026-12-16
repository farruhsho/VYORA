# OSS repository audit, batch B (brief §5.2)

- **Date:** 2026-12-16
- **Scope:** the 5 remaining "AI film production" repos in `docs/FOUNDER_BRIEF.md` §5.2 (lines 275-279), plus 8 additional projects we found that matter to the VYORA stack: web/mobile playback, packaging, ComfyUI client, subtitles and lip-sync.
- **Method:**
  - GitHub REST API, unauthenticated: repo metadata, `/languages`, `/commits?per_page=5`, `/git/trees/main?recursive=1` and `/compare`.
  - Raw source files read through `raw.githubusercontent.com`.
  - For the additional projects: npm registry, pub.dev API, Hugging Face model API, GitHub Atom commit feeds and GitHub repo pages.
  - Nothing was cloned, installed or executed.
- **Source IDs:** `[G1]` and similar refer to §10. All figures are as of 2026-12-16.
- **Caveats:**
  - The unauthenticated GitHub API limit (60 requests/h) ran out partway through. For the additional projects, star counts therefore come from rendered repo pages, which round them (e.g. "17.1k").
  - Last-commit dates come from each repo's `commits.atom` feed.
  - Claims marked **UNVERIFIED (model knowledge)** were not checked against a source.
  - This is not legal advice. Every model-weight item needs legal sign-off before production.
- **License policy assumed below (proposal; see Open questions):**
  - Allowed: MIT, BSD, Apache-2.0, ISC.
  - LGPL: only with dynamic linking, and only after review.
  - GPL: only as a separate, unmodified process talking over HTTP/CLI.
  - AGPL, or no license at all: ideas only.
  - Model weights are tracked separately from code licenses.

---

## 1. Summary verdicts: assigned repos

| # | Repo | Exists | License (SPDX) | Commercial use / obligations | ★ / forks | Last commit | Maintenance | Languages | **Verdict** |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 06pratyush/ai-video-pipeline ("AI Video Studio") | yes | **MIT** [G1][G6] | Yes. Keep "© 2026 Hallucinated Lab" notice [G6]. **One optional model (FLUX.1 Kontext dev) is non-commercial** [G5] | 16 / 8 (4 open issues) | 2026-12-11 (push 2026-12-15) [G3] | **Active**, v2.0, CI tests, SECURITY.md; single maintainer | Python 421 KB, TS 168 KB, CSS/HTML, NSIS [G2] | **REUSE CODE (selective: port 3-4 small modules + patterns)** |
| 2 | BitraAI/ai-film-director | yes | **none**: API `license: null`, `LICENSE` 404, README: "All rights reserved unless a license is added" [H1][H11][H5] | **Not granted** | 7 / 5 | 2026-08-26 ("Re-uploading" ×N) [H3] | **Abandoned** after a 3-day burst (created 2026-08-23) | Python 55 KB [H2] | **BORROW IDEAS ONLY** |
| 3 | pjazdzyk/sns-comfy-ui-workflows | yes | **MIT** (+ bundled Comfy-Org workflow_templates MIT notice) [I1][I6][I4] | Yes for workflow JSON/scripts. **Models range from Apache to research-only**, per its own LICENSING.md [I7] | 0 / 0 | 2026-10-05 (3 commits total) [I3] | One-off publication, idle 2.5 months | Python 30 KB + 11 workflow JSONs [I2][I4] | **REUSE CODE (selective: Apache/MIT-clean workflows 03d/03e/04/05 as templates) + reuse its license checklist** |
| 4a | ALE986/openmontage (assigned URL) | yes, **fork** | AGPL-3.0 [J1] | n/a | 0 / 0 | 2026-07-05 push; **0 ahead / 507 behind upstream** [J1][J2] | Dead mirror | n/a (API `language: null`) | **IGNORE** (evaluate upstream instead) |
| 4b | OpenMontageInc/OpenMontage (upstream; formerly calesthio/OpenMontage) | yes | **AGPL-3.0** [K1][K6] | Modifying it and offering it over a network triggers source disclosure under AGPL §13. **Incompatible with proprietary NestJS SaaS.** Remotion dependency needs a paid company license for teams of more than 3 people [K12] | **88,936 / 12,155** (379 open issues) [K1] | 2026-12-15 [K3] | **Very active** | Python 5.95 MB, HTML 1.3 MB, JS 397 KB, TS 341 KB [K2] | **BORROW IDEAS ONLY** |
| 5 | melayyoub/openvideo-studio | yes | **MIT** ("© 2025-2026 Reallexi LLC") [L1][L6] | Code yes. README/provenance: MIT "does not grant a license to downloaded model weights" [L8] | 5 / 5 (1 open issue) | 2026-12-16 ("Fix AMD startup…") [L3] | Active, single maintainer; low commit hygiene ("updated") | Python 564 KB, PowerShell 79 KB, HTML 52 KB [L2] | **BORROW IDEAS ONLY** |

**Bottom line:**
- None of the five is a platform backend. All are **single-user, local-GPU, ComfyUI-centred studios or installers** or agent prompt-packs.
- They are useful for the **AI Film Studio worker design** (brief §12) and the **AI model gateway**. They do not help with feed, entitlements or billing.
- The only code worth taking is in **#1 (MIT, well-tested, security-aware)**: small Python modules (ComfyUI client, FFmpeg arg builder, OTIO writer). We either run them in a Python GPU worker or port them to TS.
- From **#3** we take only the workflow JSONs whose models are Apache/MIT.
- **OpenMontage (AGPL)** has the best product ideas: scored provider routing, budget governance, QA gates and a localization pipeline. We may re-implement those ideas but must copy no code.

---

## 2. 06pratyush/ai-video-pipeline: REUSE CODE (selective)

| Item | Finding |
|---|---|
| Facts | Created 2026-04-28, pushed 2026-12-15, 201 paths, MIT "© 2026 Hallucinated Lab", Python 3.10+ [G1][G4][G6][G5]. Desktop app: Win/Linux/macOS, NVIDIA 8 GB VRAM; tested on an RTX 4060 laptop [G5]. |
| What it does | Text script → Gemma (Ollama) scene prompts → FLUX character sheets + per-scene keyframes → Wan2.2 TI2V-5B GGUF image-to-video via ComfyUI → RIFE 24→48 fps → Kokoro TTS → faster-whisper word timings → ACE-Step music → FFmpeg (NVENC) edit with dissolves, word-synced captions, mix at −14 LUFS [G5]. A 77 s 1080×1920 film took **~2 h 35 min** on a laptop GPU [G5]. |
| Architecture [G5] | Electron (React 18, Zustand, Tailwind, Vite) → REST+WebSocket on `localhost:7860` → FastAPI daemon (SQLAlchemy/SQLite generation queue that survives restarts, VRAM manager, scene cache keyed on **sha256(prompt+seed+model+resolution)**) → spawns Ollama, ComfyUI and FFmpeg as subprocesses. |
| Key deps | Backend: fastapi ≥0.111, uvicorn, pydantic 2, sqlalchemy 2, requests, httpx, psutil, soundfile, numpy, kokoro ≥0.9.4, huggingface-hub, faster-whisper; CUDA torch 2.11 is installed separately [G7]. Frontend: react 18, zustand 4, electron ^31, electron-builder 24, vite 5, tailwind 3 [G8]. |
| Models + licenses (per README [G5]) | Wan2.2 TI2V-5B: Apache-2.0. FLUX.1 schnell: Apache-2.0. **FLUX.1 Kontext dev: non-commercial** (the app flags it). ACE-Step 3.5B: Apache-2.0. RIFE: MIT. Real-ESRGAN: BSD-3. Kokoro 82M: Apache-2.0. faster-whisper: MIT. v1 used MusicGen with **CC-BY-NC weights** (dropped in v2). |
| Security (positives) | `OriginGuard` ASGI middleware rejects any non-loopback/`file://` Origin on HTTP and WebSocket. The comment explains that CORS alone does not stop a foreign site from POSTing [G9]. ComfyUI is reached on 127.0.0.1 only. Remote ComfyUI is opt-in, needs `https://` plus a non-empty auth header, and the docs recommend an SSH tunnel [G14][G10]. Uploads get client-generated filenames, so a story file cannot choose a path [G10]. FFmpeg is run with argument lists and **no shell** [G11]. Model downloads are **sha256- and size-checked against a host allowlist** [G15][G5]. The update checker only reads the GitHub releases API and "does not download anything" [G16]. 20 v2 tests cover these properties [G5]. |
| Security / fit concerns | Single-user desktop design: no auth, tenancy or rate limits. Electron ^31 is pinned and is probably far behind supported majors (**UNVERIFIED (model knowledge)**). The repo ships dev-agent files (`.claude/`, `.orchestrator/`) [G4]. Bus factor is 1. |
| Reusable code (MIT, keep notice) | (a) `pipeline/comfy_client.py`: upload → `/prompt` → poll `/history/{id}` → `/view` download. It sets inputs by **readable node id** (`set_inputs`), runs `require_nodes`, and validates `missing_classes` against `/object_info` before submit [G10]. (b) `pipeline/ffmpeg_tools.py`: NVENC probe with libx264 fallback; argument builders [G11]. (c) `pipeline/otio_export.py`: writes OpenTimelineIO JSON **without the otio dependency**, so a cut opens in Resolve/Premiere [G13]. (d) `render_spec.py`: pure, testable functions (aspect presets 9:16 → render 480×832 / final 1080×1920; `PAD_S=0.35`, `XFADE_S=0.4`) [G12]. |
| Ideas to borrow | Split each shot's prompt into **composition** (what the keyframe shows) and **motion** (what I2V animates) [G12]. Consistency comes from a character sheet → keyframe → I2V chain [G5]. Stage functions are idempotent and resumable (`ensure_sheets/keyframes/clips/smooth`), with fingerprint-based staleness checks [G17]. Captions come from STT word timings while showing the script's own words [G5]. JSON "skill" presets per genre [G4]. |
| Incompatible | Electron shell, SQLite queue, Ollama manager, VRAM manager, bundled-venv installer and NSIS installer. VYORA uses NestJS + Postgres + server GPU workers instead. |

## 3. BitraAI/ai-film-director: BORROW IDEAS ONLY

| Item | Finding |
|---|---|
| Facts | Created 2026-08-23. Last commit 2026-08-26; the recent commits are all "Re-uploading". 139 paths. 7★ [H1][H3][H4]. |
| License | **None.** README: "No `LICENSE` file is currently committed. All rights reserved unless a license is added." [H5][H11]. **Do not copy code, prompts, agent markdown or schema text.** Only the ideas are usable. |
| Architecture | An [OpenCode](https://opencode.ai) agent pack: 14 agents (`.opencode/agents/*.md`), 14 slash commands and 15 skills, including per-model prompting guides for LTX-2.5, MiniMax H3, FLUX.2 Klein, Krea 2, Qwen Image and Qwen3-TTS. Python scripts (`src/comfyui/client.py` with retry/backoff; `adapters.py` mutates only configured prompt/input nodes) and an FFmpeg concat final render [H4][H5]. Pipeline: story → screenplay → characters + sheets → locations → props → storyboard → shot list → image prompts → images → video prompts → videos → audio → final. Each stage writes YAML validated by jsonschema (15 schemas) [H5]. A continuity agent checks every stage [H5]. |
| Deps | `pyproject.toml`: PyYAML, jsonschema, requests [H7]. `requirements.txt` lists **`websockect-client>=1.9.0`** (typo). That name **does not exist on PyPI** (`/simple/websockect-client/` → 404; the real `websocket-client` → 200) [H6][H10]. |
| Security | (1) **Typosquat risk:** anyone can register `websockect-client`, and `pip install -r requirements.txt` would then run their code. (2) `opencode.json` grants the primary agent `bash`, `edit`, `webfetch` and `websearch` as **"allow"** with no approval [H8]. A story or a fetched web page could therefore prompt-inject shell commands. (3) A `.env` is committed. Its contents are identical to `.env.example` and are non-secret defaults (verified by diff, values not reproduced) [H9]. |
| Ideas to borrow | Our own **typed artifact chain** for the AI Studio data model: Story → Screenplay → Character(+sheet) → Location → Prop → Storyboard → Shot → ImagePrompt → VideoPrompt → AudioPrompt → Render. Each artifact has **stable IDs** and a schema, with a validation gate between stages. Shot fields worth modelling: `shot_size, angle, lens, camera_height, camera_movement, framing, composition, subject, characters[], action, duration` [H12]. Keep per-model prompt "dialects" as versioned prompt templates in the model gateway. |
| Incompatible | OpenCode runtime, unlicensed code, and model choices with restrictive licenses (Krea 2 <$1M revenue, Qwen research-only variants; see §8). |

## 4. pjazdzyk/sns-comfy-ui-workflows: REUSE CODE (selective workflows) + license checklist

| Item | Finding |
|---|---|
| Facts | 36 paths, 3 commits (2026-10-04/05), MIT "© 2026 Piotr Jażdżyk", plus `LICENSES/Comfy-Org-workflow_templates-MIT.txt` [I3][I4][I6]. 0★. Not maintained beyond publication. |
| Content | 11 tested ComfyUI workflows [I4][I5]: 01 Krea2 T2I + face/hand fix + SeedVR2; 02 Qwen 2.1 typography; 03a/b LTX-2.3 I2V/T2V **with audio**; 03c LTX-2.3 image+audio **lip-sync**; 03d Wan2.2 I2V; 03e Wan2.2 first/last frame; 04 SeedVR2 + RIFE video finisher; 05 Wan Animate 2 motion transfer; 06 Qwen multi-ref edit; 07 4x-UltraSharp upscale. Also a character-dataset generator, an ai-toolkit LoRA template, `cbuild.py` (a Python graph builder that emits **both API and UI format** using `/object_info`) [I9], and `download_models.py` [I8]. |
| Licensing table (high value) | `LICENSING.md` gives per-model commercial status, checked by the author on 2026-10-04 against primary sources [I7]. Summary: **03d, 03e, 04, 05 = commercial OK (Apache/MIT)**. 01 = only under $1M revenue, and requires a content filter. 03a/b/c = only under $10M revenue, with AI labelling and consent for lip-sync. **02, 06, 07 and the character-LoRA pipeline = not commercial.** See §8. |
| Security | `download_models.py` takes URLs from each workflow's `properties.models` and checks only the **size** (HEAD `x-linked-size`). There is **no sha256 pin and no host allowlist** [I8], so a tampered workflow JSON redirects the downloads. Workflow 01 pulls Impact-Subpack, which is AGPL and installs `ultralytics` [I7]. |
| Compliance ideas | README has an EU AI Act Art. 50 section ("since 2 August 2026" per the README; we did not open the Act itself). Every image is labelled AI-generated and carries IPTC `trainedAlgorithmicMedia` XMP [I5][I3]. Adopt both. |
| Reuse plan | Import 03d/03e/04/05 as **starting templates** into our versioned workflow registry. Then re-export them in API format with readable node IDs, re-verify each model license, and pin model hashes ourselves. |

## 5. OpenMontage (fork ALE986/openmontage → upstream OpenMontageInc/OpenMontage): BORROW IDEAS ONLY

| Item | Finding |
|---|---|
| Fork | `fork: true`, 0★, last push 2026-07-05. The compare API shows `ahead_by: 0, behind_by: 507` [J1][J2]. It is a stale copy with nothing of its own. **IGNORE.** |
| Upstream facts | Created 2026-03-29. **88,936★ / 12,155 forks**, 379 open issues, last commit 2026-12-15, 2,767 paths. **AGPL-3.0** (GNU AGPL v3 text) [K1][K3][K4][K6]. |
| Architecture | **Agent-first: "There is no code orchestrator. Your AI coding assistant IS the orchestrator"** [K5]. Layers [K5]: (1) `pipeline_defs/*.yaml` manifests, 13 of them (explainer, animation, avatar-spokesperson, character-animation, cinematic, clip-factory, documentary-montage, hybrid, **localization-dub**, podcast-repurpose, screen-demo, talking-head, framework-smoke) [K4]. (2) `skills/` Markdown "director" files per stage. (3) Python `tools/` registry: video/audio/graphics/subtitle/avatar/enhancement/analysis, plus `provider_routing.py`, `provider_pricing.py` and `cost_tracker.py`. Also: JSON checkpoints, Backlot (local FastAPI storyboard server), and composition with Remotion or HyperFrames (HTML+GSAP) or FFmpeg [K4][K5]. Stage flow: research → proposal → script → scene_plan → assets → edit → compose [K5]. |
| Deps | Python: pyyaml, pydantic 2, jsonschema, python-dotenv, Pillow, numpy, requests, certifi, google-auth, google-genai, openai ≥2.44, fastapi, uvicorn, watchfiles, websockets, pythainlp [K7]. Node: `remotion` and `@remotion/*` ^4.0.484, react 18, d3-geo, topojson [K8]. `.env.example` is 155 lines and names roughly 50 provider keys (fal, MiniMax, Replicate, Kling, Google, ElevenLabs, OpenAI, xAI, Runway, Pika, LTX, HeyGen, Suno, Azure, …) [K10]. |
| License impact | AGPL-3.0: if we modify it and let users interact with it over a network, we must offer them the source (§13). We must not link or vendor it into the NestJS backend or the workers. **Remotion:** free for "individuals and companies up to three people"; above that a Company License is needed (Automators $0.01/render with a $100/mo minimum; Creators $25/seat/mo; Enterprise from $500/mo) [K12]. |
| Security | Ships agent-steering files for every major coding assistant (`AGENTS.md`, `CLAUDE.md`, `CODEX.md`, `CURSOR.md`, `.cursor/rules`, `.windsurfrules`, `.claude/skills`) [K4]. The README contains a section of instructions addressed to AI agents [K5]. **Never vendor it into our repo:** those files would steer our own coding agents. The ~50 provider keys are a broad credential surface. Positive: `tests/test_network_guard.py` proves that tests cannot make paid outbound calls [K11]. |
| Ideas to borrow (re-implement, no code) | (1) **Scored provider selection** for the AI Model Gateway. Weights: task fit 30 %, quality 20 %, control 15 %, reliability 15 %, cost 10 %, latency 5 %, continuity 5 % [K5]. (2) **Budget governance:** estimate → reserve → reconcile; modes observe/warn/cap; per-action approval threshold (default $0.50); total cap (default $10) [K5]. This maps onto our coin/cost ledger. (3) **Decision audit trail** with the alternatives considered [K5]. (4) **Quality gates:** human approval at creative checkpoints; pre-compose validation; post-render QA with ffprobe, frames at 4 positions checked for black frames and broken overlays, and audio checked for silence and clipping [K5]. (5) **Localization-dub pipeline:** transcript-first; translated subs, dubbed audio, optional lip-sync; per-locale glossary; budget default $3/run, max 15 min wall time [K9]. (6) Platform output profiles: 9:16 1080×1920 for TikTok/Reels/Shorts, etc. [K5]. (7) A network-guard test pattern for every paid-provider adapter [K11]. |

## 6. melayyoub/openvideo-studio: BORROW IDEAS ONLY

| Item | Finding |
|---|---|
| Facts | Created 2025-09-03. Last commit 2026-12-16. 155 paths. MIT "© 2025-2026 Reallexi LLC" [L1][L3][L4][L6]. It is a **local ComfyUI distribution/installer**, not an app [L5][L7]. |
| Architecture | `install.ps1` / `install.sh` → `wan2_installer.py` clones ComfyUI, builds `.venv` with a CUDA 12.8/12.1/11.8, DirectML or CPU torch build, installs pinned custom nodes and downloads Wan 2.2 / LTX models. `wan2_cli.py` launches it on loopback [L5][L7]. `config/nodes.json` pins ComfyUI-LTXVideo, VideoHelperSuite, KJNodes and TRELLIS2 at **commit SHAs** [L9]. `patches/` monkey-patches third-party nodes [L4]. |
| Deps | Python plus PowerShell scripts. `package.json` holds only npm script aliases [L10]. Models come from the HF repos `Comfy-Org/Wan_2.2_ComfyUI_Repackaged`, `Lightricks/LTX-Video` and `comfyanonymous/flux_text_encoders` [L8]. |
| Security / risk | Binds to `127.0.0.1` by default, but `--listen-all` binds `0.0.0.0` [L5]. ComfyUI itself has no built-in auth (**UNVERIFIED (model knowledge)**). Repo #1 warns that an internet-exposed ComfyUI "will run whatever anyone who finds it submits" [G14]. Quick start uses `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass` [L5]. About 50 example workflows include **face swap** (`florence2_face_swap_*`, `vfaceswap`, `seemless-swapping`) and **voice clone** (`ace_step_music_voiceclone`) [L4]. `reallexi_handoff/` contains duplicate `(1)`/`(2)` files and a workflow named after a real person ("Character_Lock_Sam_Ayoub") [L4]. These are likeness and deepfake policy risks, and poor hygiene. |
| Ideas to borrow | Pin custom nodes by commit SHA in a manifest. Write a model-provenance doc that separates the code license from the weights license [L8][L9]. Use per-accelerator environments. Run a dry-run installer in CI. |
| Incompatible | Windows/workstation installer logic. Our GPU workers should be Linux containers with baked, pinned images. |

---

## 7. Additional projects (discovered)

| # | Project | Use for VYORA | License (verified) | Activity | Adoption | **Verdict** |
|---|---|---|---|---|---|---|
| A1 | **video-dev/hls.js** | HLS playback in Next.js web (MSE). Safari/iOS can play HLS natively (**UNVERIFIED (model knowledge)**) | **Apache-2.0** (LICENSE "© 2017 Dailymotion") [X3]; npm 1.7.5 published 2026-12-08 [X1] | Last commit 2026-12-15 [X4] | 17.1k★, 2.8k forks, 92 issues [X2] | **REUSE CODE** (npm dependency; Apache NOTICE in third-party notices) |
| A2 | **video_player** (flutter/packages) | Baseline Flutter player for the vertical feed (Android/iOS/web/macOS) | **BSD-3-Clause**, Flutter Favorite [X6] | 2.14.1 published 2026-10-02 [X5]; monorepo last commit 2026-12-16 [X7] | 3,730 likes, 4.56 M downloads/30 d [X6] | **REUSE CODE** (default player). Build our own controller pool for the PageView: preload ±1-2 items, dispose out of window |
| A3 | **media-kit/media-kit** (`media_kit`, `media_kit_video`) | Fallback player: wider codec support and HW decode via libmpv FFI [X10] | Dart package **MIT** [X8][X10]. **Native libmpv: mpv is GPLv2+ by default, LGPLv2.1+ only if built without GPL files** [X11]. Which build media_kit ships is **not stated** in its README [X10] | Repo last commit 2026-11-23 [X12]. But `media_kit` 1.2.6 was last published **2025-12-13** and `media_kit_video` 2.0.1 on 2025-12-02 [X8] | 1.9k★, **356 open issues** [X9]; 922 likes, 492k downloads/30 d [X8] | **BORROW IDEAS ONLY** for now. Adopt only if `video_player` falls short, and only after confirming that the bundled libmpv is an LGPL build (App Store LGPL compliance) |
| A4 | **shaka-project/shaka-packager** | Self-hosted HLS/DASH/CMAF-style packaging plus DRM (Widevine, PlayReady, FairPlay, Marlin; CENC, SAMPLE-AES) [X13] | **BSD-3-Clause** (© 2014 Google LLC) [X14] | Last commit 2026-11-04 [X15] | 2.7k★, 580 forks [X13] | **REUSE CODE** (as an external CLI in the transcode worker). Only needed if we package ourselves rather than use Cloudflare Stream |
| A5 | **tctien342/comfyui-sdk** (`@saintno/comfyui-sdk`) | TypeScript ComfyUI client for a NestJS GPU-job service. Features: `ComfyPool` multi-instance queueing, WebSocket progress, node bypass, `cfli codegen` typed WorkflowBuilder generated from `/object_info` [X17] | **MIT** (© 2024 Saintno) [X17]; npm 0.3.1 [X18] | Last commit and release **2026-04-09** (8 months idle) [X19][X18] | 269★, 29 forks, 8 issues [X16] | **REUSE CODE** (pin the exact version and wrap it behind our own `ComfyAdapter` interface; ready to fork, since the bus factor is 1) |
| A6 | **gsantiago/subtitle.js** (`subtitle`) | Stream-based SRT parse/stringify for importing creator-supplied subtitles [X20] | **MIT** [X21] | 4.2.2 published 2025-11-16 [X21] | 436★ [X20] | **REUSE CODE (optional)**. WebVTT support is only "partial" [X20], so write our own small WebVTT writer for HLS captions |
| A7 | **bytedance/LatentSync** | Self-hosted lip-sync for dubbing | Code **Apache-2.0** [X23]. **Weights OpenRAIL++** (use-based restrictions that must be passed downstream) [X24]. Landmarks come from **InsightFace**, whose models "are available for non-commercial research purposes only" [X22][X26] | Last commit **2025-06-20** (stale ~18 months) [X25]; v1.6 2025-06-11 [X22] | 6.4k★, 1.0k forks [X22] | **BORROW IDEAS ONLY**. InsightFace is a commercial blocker. v1.6 needs **18 GB VRAM** for inference (v1.5: 8 GB) [X22] |
| A8 | **TMElyralab/MuseTalk** | Self-hosted, real-time-capable lip-sync for dubbing | Code **MIT**: "no limitation for both academic and commercial usage". Weights: "available for any purpose, even commercially". HF card `license: mit` [X27][X28]. **Caveats:** "communicate with the HDTF owner about commercialization issues". Whisper, sd-vae-ft-mse, DWPose, S3FD and face-parsing "must comply with their license" (not verified individually) [X27] | Last commit 2026-11-30 [X29]; MuseTalk 1.5 (2025-03-28) [X27] | 7.3k★, 1.1k forks, 164 issues [X27] | **REUSE CODE (conditional)**. Self-hosted lip-sync PoC candidate **after legal review** of HDTF and each third-party weight. Otherwise use a paid API (Sync Labs; covered in the separate API research) |

**Also checked (short):**

| Project | Finding | Verdict |
|---|---|---|
| fluent-ffmpeg/node-fluent-ffmpeg | **Archived 2025-05-22**. README: "no longer maintained and no longer works properly with recent ffmpeg versions". npm marks it deprecated [X30][X31] | **IGNORE**. Call `ffmpeg`/`ffprobe` with `child_process.spawn` and argument arrays, as repo #1 does [G11] |
| preload_page_view (pub.dev) | Apache-2.0, last published **2023-05-14** [X32] | **IGNORE** (stale; a stock `PageView` plus our own preload window is enough) |
| better_player_plus (pub.dev) | Apache-2.0, 2.2.1 published 2026-12-15, 160/160 points, Android/iOS only [X33] | Keep as a candidate if we need built-in HLS caching. Its features are **UNVERIFIED** |
| flutter_cache_manager (pub.dev) | MIT, 3.6.0 published 2026-12-07, 1,932 likes [X34] | **REUSE CODE**, for posters/thumbnails, not HLS segments |
| Comfy-Org/ComfyUI | **GPL-3.0** [X35]; last commit 2026-12-16 [X36] | **REUSE as an unmodified separate service** over HTTP/WS. Never import its Python into our code. Track custom-node licenses: some are AGPL, e.g. Impact-Subpack [I7] |

---

## 8. Model-weight license caveats surfaced by this batch

Sources: [I7] is a third-party summary that its author checked on 2026-10-04; we have **not** re-verified it. [G5] is the ai-video-pipeline README. Hugging Face API rows ([X24], [X28]) and the InsightFace README ([X26]) are primary sources.

| Model | Commercial? | Conditions / notes | Src |
|---|---|---|---|
| Wan 2.2 (I2V-A14B, TI2V-5B), Wan Animate 2, lightx2v LoRAs, UMT5 | ✅ Apache-2.0 | The model card adds an "accountable use" paragraph | [I7][G5] |
| SeedVR2 3B/7B; RIFE 4.x | ✅ Apache-2.0; MIT | — | [I7] |
| FLUX.1 schnell | ✅ Apache-2.0 | — | [G5] |
| **FLUX.1 Kontext dev** | ❌ non-commercial | Repo #1 flags it in-app | [G5] |
| ACE-Step 3.5B; Kokoro 82M; faster-whisper | ✅ Apache-2.0; Apache-2.0; MIT | — | [G5] |
| **LTX-2.3 / LTX-2.x** | ⚠ only under **$10M** annual revenue | Outputs must be disclaimed as machine-generated (A.5). No deepfakes without consent (A.7). Not for competing models/products. Terms must be passed on when redistributing | [I7] |
| **Krea 2** | ⚠ only under **$1M** revenue | Licensee **must implement a content filter** (§4.2). Krea may terminate on 30 days' notice. Enterprise license listed at $1,000/month per model (per [I7], not opened by us) | [I7] |
| **Qwen-Image 2.1** (+ PE encoders) | ❌ research/evaluation only | Apache alternatives: Qwen-Image-2512 and Qwen-Image-Edit-2511 | [I7] |
| 4x-UltraSharp (v1/v2) | ❌ CC BY-NC-SA 4.0 | Use SeedVR2 or Real-ESRGAN (BSD-3 per [G5]) instead | [I7][G5] |
| YOLO face/hand detectors (adetailer) | ⚠ Ultralytics claims AGPL / Enterprise License | Bypass the detailer group in hosted use | [I7] |
| Gemma 3 abliterated LoRA (LTX prompt enhancer) | ⚠ conflicts with the Gemma Prohibited Use Policy | Disable that LoRA | [I7] |
| LatentSync 1.5/1.6 weights | ⚠ OpenRAIL++ | Plus the InsightFace non-commercial models it depends on | [X24][X26] |
| MuseTalk weights | ✅ per README/HF (MIT) | HDTF training-data and third-party component caveats | [X27][X28] |
| MusicGen | ❌ CC-BY-NC weights | Do not use | [G5] |

**Implication:** the **model registry** in the Super Admin gateway must store, per model: license ID, commercial flag, revenue cap, disclosure duty, consent duty, content-filter duty and an AUP link. Routing must refuse any model that is non-commercial or over its revenue cap.

---

## 9. Cross-repo guidance for VYORA (do not combine blindly)

1. **Pick one ComfyUI integration pattern.** NestJS job (Postgres-backed queue) → `ComfyAdapter` (A5 SDK, or a port of #1's `comfy_client`) → ComfyUI running as a separate GPL process on private-network GPU workers. Never use `--listen 0.0.0.0` on a public interface.
   - Workflows are stored as **API-format JSON with readable node IDs**, versioned in Postgres or R2.
   - Validate them against `/object_info` before submitting [G10][X17].
2. **Cache and resume.** Cache-key every generation on `sha256(workflow_version + model_id + prompt + seed + resolution)`. Stages are idempotent `ensure_*` steps with fingerprints [G5][G17].
3. **Consistency recipe:** character sheet → keyframe (image/edit model) → I2V, with separate composition and motion prompts [G5][G12]. Use the typed artifact chain from §3 as the Studio data model.
4. **Post-production worker:** run FFmpeg via `spawn` argument arrays; probe NVENC and fall back to libx264; xfade dissolves; loudness-normalise to about −14 LUFS; word-level timings from faster-whisper (MIT) feed WebVTT; export OTIO for the editor round-trip [G5][G11][G13].
5. **Governance (OpenMontage ideas, re-implemented):** scored provider routing, cost estimate/reserve/reconcile with caps, a decision log, a post-render QA gate (ffprobe, black-frame, silence/clipping checks) and network-guard tests for paid adapters [K5][K11].
6. **Compliance by default:** label AI output visibly and in metadata (IPTC `trainedAlgorithmicMedia`) [I5]. Get consent for likeness and voice before any lip-sync, face or voice feature [I7][L4]. Ship no face-swap feature unless the founder decides otherwise.
7. **Playback:** Next.js uses hls.js (A1). Flutter uses `video_player` (A2) with our own controller pool. Packaging is Cloudflare Stream or ffmpeg/shaka-packager (A4) depending on the CDN decision.
8. **Supply-chain hygiene:**
   - Pin every dependency, custom node (commit SHA) and model (sha256 + host allowlist) [G15][L9].
   - Never vendor repos that carry agent-instruction files (`AGENTS.md`, `CLAUDE.md`, `.cursor/rules`) [K4].
   - Spell-check requirement names (see [H6]).

---

## 10. Sources (all opened 2026-12-16 unless noted)

**06pratyush/ai-video-pipeline**
- [G1] https://api.github.com/repos/06pratyush/ai-video-pipeline
- [G2] https://api.github.com/repos/06pratyush/ai-video-pipeline/languages
- [G3] https://api.github.com/repos/06pratyush/ai-video-pipeline/commits?per_page=5
- [G4] https://api.github.com/repos/06pratyush/ai-video-pipeline/git/trees/main?recursive=1
- [G5] https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/README.md
- [G6] https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/LICENSE
- [G7] https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/backend/requirements.txt
- [G8] https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/frontend/package.json
- [G9] https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/backend/origins.py
- [G10] https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/backend/pipeline/comfy_client.py
- [G11] https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/backend/pipeline/ffmpeg_tools.py
- [G12] https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/backend/pipeline/render_spec.py
- [G13] https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/backend/pipeline/otio_export.py
- [G14] https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/config/remote.example.json
- [G15] https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/installer/catalog.json
- [G16] https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/backend/routes/updates.py
- [G17] https://raw.githubusercontent.com/06pratyush/ai-video-pipeline/main/app/backend/pipeline/stages.py

**BitraAI/ai-film-director**
- [H1] https://api.github.com/repos/BitraAI/ai-film-director
- [H2] https://api.github.com/repos/BitraAI/ai-film-director/languages
- [H3] https://api.github.com/repos/BitraAI/ai-film-director/commits?per_page=5
- [H4] https://api.github.com/repos/BitraAI/ai-film-director/git/trees/main?recursive=1
- [H5] https://raw.githubusercontent.com/BitraAI/ai-film-director/main/README.md
- [H6] https://raw.githubusercontent.com/BitraAI/ai-film-director/main/requirements.txt
- [H7] https://raw.githubusercontent.com/BitraAI/ai-film-director/main/pyproject.toml
- [H8] https://raw.githubusercontent.com/BitraAI/ai-film-director/main/opencode.json
- [H9] https://raw.githubusercontent.com/BitraAI/ai-film-director/main/.env and https://raw.githubusercontent.com/BitraAI/ai-film-director/main/.env.example
- [H10] https://pypi.org/simple/websockect-client/ (HTTP 404) and https://pypi.org/simple/websocket-client/ (HTTP 200)
- [H11] https://raw.githubusercontent.com/BitraAI/ai-film-director/main/LICENSE (HTTP 404)
- [H12] https://raw.githubusercontent.com/BitraAI/ai-film-director/main/schemas/shot.schema.yaml

**pjazdzyk/sns-comfy-ui-workflows**
- [I1] https://api.github.com/repos/pjazdzyk/sns-comfy-ui-workflows
- [I2] https://api.github.com/repos/pjazdzyk/sns-comfy-ui-workflows/languages
- [I3] https://api.github.com/repos/pjazdzyk/sns-comfy-ui-workflows/commits?per_page=5
- [I4] https://api.github.com/repos/pjazdzyk/sns-comfy-ui-workflows/git/trees/main?recursive=1
- [I5] https://raw.githubusercontent.com/pjazdzyk/sns-comfy-ui-workflows/main/README.md
- [I6] https://raw.githubusercontent.com/pjazdzyk/sns-comfy-ui-workflows/main/LICENSE
- [I7] https://raw.githubusercontent.com/pjazdzyk/sns-comfy-ui-workflows/main/LICENSING.md
- [I8] https://raw.githubusercontent.com/pjazdzyk/sns-comfy-ui-workflows/main/scripts/download_models.py
- [I9] https://raw.githubusercontent.com/pjazdzyk/sns-comfy-ui-workflows/main/scripts/cbuild.py

**ALE986/openmontage (fork)**
- [J1] https://api.github.com/repos/ALE986/openmontage
- [J2] https://api.github.com/repos/OpenMontageInc/OpenMontage/compare/OpenMontageInc:main...ALE986:main

**OpenMontageInc/OpenMontage (upstream)**
- [K1] https://api.github.com/repos/OpenMontageInc/OpenMontage
- [K2] https://api.github.com/repos/OpenMontageInc/OpenMontage/languages
- [K3] https://api.github.com/repos/OpenMontageInc/OpenMontage/commits?per_page=5
- [K4] https://api.github.com/repos/OpenMontageInc/OpenMontage/git/trees/main?recursive=1
- [K5] https://raw.githubusercontent.com/OpenMontageInc/OpenMontage/main/README.md
- [K6] https://raw.githubusercontent.com/OpenMontageInc/OpenMontage/main/LICENSE
- [K7] https://raw.githubusercontent.com/OpenMontageInc/OpenMontage/main/requirements.txt
- [K8] https://raw.githubusercontent.com/OpenMontageInc/OpenMontage/main/remotion-composer/package.json
- [K9] https://raw.githubusercontent.com/OpenMontageInc/OpenMontage/main/pipeline_defs/localization-dub.yaml
- [K10] https://raw.githubusercontent.com/OpenMontageInc/OpenMontage/main/.env.example
- [K11] https://raw.githubusercontent.com/OpenMontageInc/OpenMontage/main/tests/test_network_guard.py
- [K12] https://www.remotion.dev/license

**melayyoub/openvideo-studio**
- [L1] https://api.github.com/repos/melayyoub/openvideo-studio
- [L2] https://api.github.com/repos/melayyoub/openvideo-studio/languages
- [L3] https://api.github.com/repos/melayyoub/openvideo-studio/commits?per_page=5
- [L4] https://api.github.com/repos/melayyoub/openvideo-studio/git/trees/main?recursive=1
- [L5] https://raw.githubusercontent.com/melayyoub/openvideo-studio/main/README.md
- [L6] https://raw.githubusercontent.com/melayyoub/openvideo-studio/main/LICENSE
- [L7] https://raw.githubusercontent.com/melayyoub/openvideo-studio/main/docs/architecture.md
- [L8] https://raw.githubusercontent.com/melayyoub/openvideo-studio/main/docs/model-provenance.md
- [L9] https://raw.githubusercontent.com/melayyoub/openvideo-studio/main/config/nodes.json
- [L10] https://raw.githubusercontent.com/melayyoub/openvideo-studio/main/package.json

**Additional projects**
- hls.js:
  - [X1] https://registry.npmjs.org/hls.js
  - [X2] https://github.com/video-dev/hls.js
  - [X3] https://raw.githubusercontent.com/video-dev/hls.js/master/LICENSE
  - [X4] https://github.com/video-dev/hls.js/commits.atom
- video_player:
  - [X5] https://pub.dev/api/packages/video_player
  - [X6] https://pub.dev/api/packages/video_player/score
  - [X7] https://github.com/flutter/packages/commits.atom
- media_kit and mpv:
  - [X8] https://pub.dev/api/packages/media_kit, https://pub.dev/api/packages/media_kit/score, https://pub.dev/api/packages/media_kit_video
  - [X9] https://github.com/media-kit/media-kit
  - [X10] https://raw.githubusercontent.com/media-kit/media-kit/main/README.md
  - [X11] https://raw.githubusercontent.com/mpv-player/mpv/master/Copyright
  - [X12] https://github.com/media-kit/media-kit/commits.atom
- shaka-packager:
  - [X13] https://github.com/shaka-project/shaka-packager
  - [X14] https://raw.githubusercontent.com/shaka-project/shaka-packager/main/LICENSE
  - [X15] https://github.com/shaka-project/shaka-packager/commits.atom
- comfyui-sdk:
  - [X16] https://github.com/tctien342/comfyui-sdk
  - [X17] https://raw.githubusercontent.com/tctien342/comfyui-sdk/main/README.md and https://raw.githubusercontent.com/tctien342/comfyui-sdk/main/LICENSE
  - [X18] https://registry.npmjs.org/@saintno/comfyui-sdk
  - [X19] https://github.com/tctien342/comfyui-sdk/commits.atom
- subtitle.js:
  - [X20] https://github.com/gsantiago/subtitle.js
  - [X21] https://registry.npmjs.org/subtitle
- LatentSync and InsightFace:
  - [X22] https://github.com/bytedance/LatentSync
  - [X23] https://raw.githubusercontent.com/bytedance/LatentSync/main/LICENSE
  - [X24] https://huggingface.co/api/models/ByteDance/LatentSync-1.6 (and `-1.5`)
  - [X25] https://github.com/bytedance/LatentSync/commits.atom
  - [X26] https://raw.githubusercontent.com/deepinsight/insightface/master/README.md
- MuseTalk:
  - [X27] https://github.com/TMElyralab/MuseTalk
  - [X28] https://huggingface.co/api/models/TMElyralab/MuseTalk
  - [X29] https://github.com/TMElyralab/MuseTalk/commits.atom
- fluent-ffmpeg:
  - [X30] https://github.com/fluent-ffmpeg/node-fluent-ffmpeg
  - [X31] https://registry.npmjs.org/fluent-ffmpeg
- Other Flutter packages:
  - [X32] https://pub.dev/api/packages/preload_page_view (+ `/score`)
  - [X33] https://pub.dev/api/packages/better_player_plus (+ `/score`)
  - [X34] https://pub.dev/api/packages/flutter_cache_manager (+ `/score`)
- ComfyUI:
  - [X35] https://raw.githubusercontent.com/Comfy-Org/ComfyUI/master/LICENSE
  - [X36] https://github.com/Comfy-Org/ComfyUI/commits.atom
- Cited only through [I5], not opened by us: https://artificialintelligenceact.eu/article/50/ ; https://www.krea.ai/open-source-pricing (via [I7]).
