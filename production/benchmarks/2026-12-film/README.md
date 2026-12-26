# Film benchmark 2026-12: four production pipelines on «РАНГ: ПЕПЕЛ»

Founder brief 7 (docs/FOUNDER_BRIEF_7_MODELS_INDEPENDENCE.md) asks for a fair, blind comparison of our current production pipeline with the Qwen and Wan cloud models, on real scenes of the series, before any switch. This folder is the complete plan, ready to run as soon as the series shoot frees the GPU and the founder decides on the key and the budget.

**Status, 2026-12-17: designed and tested, nothing generated.** No GPU job, no paid call, no download. The only measurement made is a CPU run of the metrics on the existing production select (section 7).

**Change of 2026-12-23: pipelines A, B and B-local are blocked.** Their video model Wan 2.2 TI2V-5B was deleted on 2026-12-22 on the founder's order (D-038); production shoots with Wan 2.2 I2V A14B now ([shoot-shot.md](../../skills/shoot-shot.md)). `pipelines.json` says so in `blockedBy`, and the contracts were built again without them: they hold C, D and the planners. Before A and B can run, three things have to be built again as a new frozen version: the video stage in pipelines.json, `common.generate.local` in scenes.json (still 704x1280, 73 frames, LongLive LoRAs), and `tools/run_local.py` (still calls wan_batch.py; it has to call shoot14b.py, lip sync the 576x1024 clip and enlarge it). The texts below about A and B, and the time of A in cost.md, describe the plan of 2026-12-17.

## 1. The three scenes (scenes.json)

All three come from episode 1 of «РАНГ: ПЕПЕЛ», with the bible's locked cast, wardrobe and location. Every pipeline gets the identical text and the identical three reference images (Qwen-Image-3.0 accepts at most 3).

| Scene | Source | What it tests | Character | References (lab paths) | Target |
|---|---|---|---|---|---|
| dialogue | e01 s11a | close-up with a spoken Russian line, lip sync: «Арен… ты ведь просил отойти.» (voice 2.647 s, starts at 0.1 s) | Mira Lann, 28 | cast/mira/awe.png, cast/mira/front.png, props/hall_dark.png | 3.0 s, 9:16 |
| action | e01 s01a | physical contact and fast motion: Aren is shoved onto the marble, palms and knees hit stone, ash, handheld jolt | Aren Tal, 29 | cast/aren/three_quarter.png, cast/aren/anger.png, props/crystal_lit.png | 3.0 s, 9:16 |
| wide | bible s02, e01 s03a restaged | wide two-shot in the Hall of Ranks: Mira shields the kneeling Aren, the crystal behind; her line is off-screen (faces too small for lip sync) | Aren and Mira | cast/aren/full_body.png, cast/mira/full_body.png, props/crystal_lit.png | 3.0 s, 9:16 |

scenes.json holds, for each scene: the screenplay fields (Russian line, delivery, sound), characters (look, wardrobe and identity-mark checklists, ages), location text, shot list with timed beats, the keyframe prompt and the motion prompt (the dialogue and action prompts are the production prompts of e01 verbatim; the wide one is written from the bible's own text blocks), audio, and the sha256 of every source file. tools/make_scenes.py built it; inputs.lock.json freezes the sha256 of every input file (refs, voices, production control).

## 2. Pipelines (pipelines.json)

| Pipeline | Keyframe (960x1696) | Video (3 s, 9:16) | Lip sync (dialogue) | Runs where |
|---|---|---|---|---|
| A, production until 2026-12-22, **blocked** | FLUX.2 klein 4B fp8, ComfyUI, 4 steps | Wan 2.2 TI2V-5B + LongLive 4-step LoRAs, 704x1280x73 frames, 24 fps | LatentSync 1.5 (tools-series/talk.sh) | this machine, GPU |
| B, **blocked** | Qwen-Image-3.0 (Model Studio) | Wan 2.2 TI2V-5B, as A | LatentSync 1.5, as A | key + grant, then GPU |
| B-local, **blocked** | Qwen-Image-2512 open weights in ComfyUI | as A | as A | **does not fit this machine** (below) |
| C | Qwen-Image-3.0, the same keyframes as B | Wan 3.0 (wan3.0-video), 720P, native audio | native audio; plus C+LS = our LatentSync on C's picture | key + grant; C+LS needs the GPU |
| D | Qwen-Image-3.0, the same keyframes as B | HappyWan (happywan), 720P, native audio, workspace endpoint | native audio; plus D+LS | key + grant; D+LS needs the GPU |
| C-prime, D-prime (optional) | as C, D | wan3.0-video-prime, happywan-prime | as C, D | contracts.720P.variants.json |

**B-local does not fit.** The Qwen-Image-2512 diffusion model alone is 20.43 GB in fp8 (19.77 GB nvfp4, 40.86 GB bf16; Hugging Face tree of Comfy-Org/Qwen-Image_ComfyUI read 2026-12-17), plus a 9.38 GB Qwen2.5-VL-7B fp8 text encoder (lab file results/research-character-identity-tech.md). This machine had 6.5 GB free on C:, 2.2 GB on D:, 8 GB of VRAM and 15.6 GB of RAM on 2026-12-17. It needs about 30 GB more disk and would have to stream weights from RAM; its speed here is unknown because it was never run. Its tasks are left out of the contracts until the hardware fits (`build_contracts.py --include-blocked`), and tools/run_local.py refuses it.

**Planning (Qwen4) is measured on its own track,** so that a planning difference cannot hide inside a video score:

| Planner | Model | Runs where |
|---|---|---|
| P0 control | the existing e01 plan (plans_P0/*.json) | done |
| P1 | Qwen4-Max, hosted | key + grant |
| P2 | Qwen4-35B-A3B, hosted by Alibaba (the same open weights as P3) | key + grant |
| P3 | Qwen4-35B-A3B GGUF Q4_K_M, local | **blocked**: 32.9 GB of GGUF files (registry), no llama.cpp, Ollama or LM Studio installed |

Every planner gets the same brief (planner_briefs/<scene>.md, made by tools/make_planner_briefs.py from planner_prompt.md and scenes.json). The brief has the screenplay, cast, location and style, never the production prompts or the shot list. Plans must validate against plan.schema.json and are rated blind in the plan round.

## 3. Fairness rules

1. **Same inputs.** One keyframe prompt and one motion prompt per scene, identical for every pipeline; the same 3 reference images; no negative prompt; automatic prompt rewriting off wherever the API offers it (prompt_extend false); watermark off.
2. **Isolate one variable at a time.** A and B differ only in the keyframe model. B, C and D start each take from **the same** Qwen-Image-3.0 keyframe (task keyframe/BCD-<scene>-t<k>), so they differ only in the video model.
3. **Three takes, never one generation.** Seeds 1, 2, 3; take k uses keyframe seed k and video seed k. No cherry-picking of keyframes or clips. Mean of the takes (reliability) and best take (what production keeps) are both reported.
4. **No re-rolls, no substitution.** A failed or refused take is recorded as failed and counts as not usable. Every task pins its exact registry key with noFallback; the router never swaps models.
5. **Same judged window and same delivery.** Every take is judged on its first 3.0 s (72 frames at 24 fps), conformed identically to 1080x1920 H.264 by tools/blind.py, with metadata stripped. Hosted clips are 720P in the main round; the 1080P round is separate.
6. **Blind.** Random ids, a different id per round, a per-judge random order, a sealed key with its sha256; the person who makes the pack does not judge. A production select (e01 s01a_k2_w2) is mixed in as a calibration clip and never counted.
7. **Three judges, one of them a native Russian speaker.** Scores in score_sheet.csv, rules in rubric.md.
8. **All spend counts.** Cost per usable clip includes failed attempts and charges shared keyframes in full to each pipeline.
9. **Adults only.** Aren Tal (29) and Mira Lann (28) are fictional adults; no likeness of a real person; nothing sensual is asked for. Voices are the series' own designed voices (Qwen3-TTS 1.7B VoiceDesign, Apache-2.0, voices/voices.json).
10. **Known biases, disclosed.** (a) Pipeline A is the series' own production pipeline: its keyframe prompts, references and the rubric's look were tuned on it during the e01 shoot, so it has a home advantage; read A against B with that in mind. (b) The P0 plan is the e01 plan, and its prompts are the scene prompts every picture pipeline (A-D) receives: the planner track judges P1-P3 against the plan the pictures were made from. (c) Wan 3.0 delivers 30 fps (registry, from its API page); tools/blind.py conforms every take to 24 fps, which drops one frame in five from pipeline C and from no other (HappyWan is listed at 24 fps); motion smoothness of C is judged after that conversion, in the same 3.0 s window. (d) The dialogue keyframe now starts with the lips closed (RECIPE.md section 5; lint rule L23); the e01 production key it came from said "lips parting".

## 4. Metrics

rubric.md defines every metric, its scale and how it is measured: character consistency (judges plus SFace cosine to the canonical face), facial realism, appeal and memorability of the adult leads, micro-details, wardrobe and identity marks (checklists), motion (judges plus optical flow), camera, lighting (judges plus luma drift and flicker), artifacts (defect codes D01-D13 with severities), audio and lip sync (judges plus SyncNet and STT word recall), generation time, cost per usable clip, and commercial licence. tools/aggregate.py turns the sheets, the sealed key, the metrics and the journal into results/REPORT.md: quality index, usable takes, cost per usable clip, ties (difference under 2 x combined SE) and the Pareto set.

## 5. Files

| File | What |
|---|---|
| scenes.json | the 3 scenes, locked prompts, references, audio, checklists |
| pipelines.json | pipelines and planners, stage by stage, with registry matching |
| contracts.json | the 720P round in task-contract format 3: one task per pipeline x scene x take and stage (keyframe, video, lipsync, finish, metrics) plus the planner tasks |
| contracts.judging.json | blind pack, human scoring, aggregation of the 720P round; run after contracts.json |
| contracts.1080P.json, contracts.1080P.judging.json | optional second round at 1080P, own folder, own keyframes |
| contracts.720P.variants.json, contracts.720P.variants.judging.json | the 720P round plus the Prime arms (use instead of contracts.json) |
| rubric.md | judges, rounds, metrics, checklists, defect codes, usable rule, weights, ties |
| score_sheet.csv | empty score sheet, one row per judge, round and clip |
| cost.md | exact USD cost of B, C, D and the planners at 720P and 1080P from the registry, the grant to ask for, measured time of A on this GPU |
| inputs.lock.json | sha256 of every input file |
| plan.schema.json, metrics.schema.json | output schemas checked by the runner |
| planner_prompt.md, planner_briefs/, plans_P0/ | planner track |
| tools/ | make_scenes, freeze_inputs, build_contracts, run_local, metrics, blind, aggregate, cost, prices, make_planner_briefs, test_bench |

Outputs go to C:/project/vyora-lab/bench/2026-12-film/ (env DASTOVIA_LAB changes the lab root): <pipeline>/<scene>/t<k>/{keyframe.png, raw.mp4, lips_1080.mp4 or final_1080.mp4, metrics.json}, BCD/<scene>/t<k>/keyframe.png, plans/, blind/, scores/, results/; the 1080P round under 1080P/, the variants' judging under variants/.

## 6. What can run now and what waits

**Runs now (CPU, no key, no money):**

```
python -I production/benchmarks/2026-12-film/tools/test_bench.py -v
python -I production/benchmarks/2026-12-film/tools/freeze_inputs.py --verify --out <scratch>/inputs.verified.json
python -I production/benchmarks/2026-12-film/tools/build_contracts.py --check
python -I production/benchmarks/2026-12-film/tools/make_planner_briefs.py --check
python -I production/benchmarks/2026-12-film/tools/cost.py
python -I production/dp.py validate --tasks-root production/benchmarks/2026-12-film
python -I production/benchmarks/2026-12-film/tools/blind.py --out <scratch>/blind --dry-run --plans <scratch>/plans
python -I production/benchmarks/2026-12-film/tools/run_local.py contracts.json rang-pepel/bench-2026-12-film/finish/C-action-t1 --dry-run
```

and tools/metrics.py with `--no-sync` on any existing clip (it uses the lipsync-env interpreter for judge.py on the CPU).

**Since 2026-12-26 lipsync-env and the LatentSync weights are deleted from the lab** (founder's request, disk space). Before a run that needs lip sync or SyncNet, install them again. For OpenCV and MediaPipe alone, set `DASTOVIA_QC_PYTHON` to `C:/project/vyora-lab/repos/montage-env/Scripts/python.exe` (it has no torch). The inputs of the benchmark in `rang-pepel/e01` (`clips/s01a_k2_w2`, `keys/s01a_s2.*`, `keys/s11a_s3.json`, `work/{keys,wanjob}.py`, `work/w1.log`) were kept.

**Waits for the GPU** (C:/project/vyora-lab/GPU_LOCK.txt is held by the e01 shoot): every stage of A; the Wan, lip-sync and metrics stages of B; C+LS and D+LS; SyncNet inside the dialogue metrics. tools/run_local.py refuses to start while the lock names another owner (set DASTOVIA_GPU_LOCK_OWNER to the owner written in the lock when the benchmark holds it), and never overwrites an output. talk.sh needs ComfyUI stopped to free the VRAM (lip-sync tasks carry stopComfyUiFirst); the operator stops it between the Wan stage and the lip-sync stage, the tools never stop a process. About 28 to 30 minutes of GPU time for A, plus about 25 minutes for B's Wan stage and lip syncs (cost.md section 6).

**Waits for a key and a grant** (the founder's decision): B's keyframes, C, D, P1, P2.

- Environment variables, or the gitignored .env.production.local of the worktree: DASHSCOPE_API_KEY, and DASHSCOPE_WORKSPACE_ID with DASHSCOPE_REGION (or DASHSCOPE_BASE_URL). HappyWan works only on the workspace endpoint https://{WorkspaceId}.{region}.maas.aliyuncs.com.
- A grant in production/authorizations.json, written by the founder, for example `{"provider": "alibaba", "maxUsd": 6, "expires": "2027-01-31", "grantedBy": "<founder, in writing>"}` for the 720P round ($5.88636 of task budgets) or about $12 for the 1080P round ($11.151). Without it the runner refuses every priced call before sending anything.
- **One adapter change is still needed before C and D can run:** the qwen_cloud adapter sends video media only as http(s) or oss:// URLs and refuses local files, so the keyframe has to be uploaded first (change request to the router owner). Until then C and D video tasks fail before any request is sent, at no cost.

**Waits for hardware:** B-local and P3 (section 2).

**Free only (decision D-032, 2026-12-17).** The founder's answer was "Только бесплатно" (free only): no grant is written, `production/authorizations.json` stays without grants, and the hosted pipelines C and D (Wan 3.0, HappyWan, Qwen-Image-3.0) and the hosted planners (Qwen4-Max, Qwen4-35B-A3B) are not run. The benchmark that could run for free was A against B-local, and B-local does not fit this machine (section 2). Since 2026-12-22 A is blocked too, so today nothing can run for free, and **no comparison report exists until A is built again and B-local has hardware, or the founder changes D-032**. The contracts for C, D and P1-P2 stay built and validated; the runner refuses them without a grant (status `waiting_authorization`), and `--free-only` refuses them outright.

**Waits for people:** three judges, at least one a native Russian speaker, each scoring 25 picture clips (one is the calibration clip), 12 audio clips and 9 plans in the 720P round (43, 18 and 9 with A and B); how long that takes has not been measured.

## 7. Order of work when the GPU and the key are free

1. `python -I production/benchmarks/2026-12-film/tools/freeze_inputs.py --verify` (stop if any input changed).
2. Smoke test of one paid call: `dp.py run production/benchmarks/2026-12-film/contracts.json --only rang-pepel/bench-2026-12-film/keyframe/BCD-dialogue-t1` ($0.039), check the picture and the journal entry.
3. `dp.py run production/benchmarks/2026-12-film/contracts.json` (resumable; GPU tasks wait for the lock with --gpu-wait).
4. `dp.py run production/benchmarks/2026-12-film/contracts.judging.json`: builds the blind pack, then waits for the human scores.
5. Merge the three sheets into scores/score_sheet.csv, then `dp.py approve` the human task; aggregation writes results/REPORT.md.
6. Only for the winners: the 1080P round, or the Prime arms.

Measured on 2026-12-17 (CPU, 5.1 s): tools/metrics.py on the production control e01 s01a_k2_w2 gave keyframe face similarity 0.61; on the clip mean 0.53, minimum 0.36, last frame 0.45, a face in 100 % of frames, optical flow 4.5 %/s, sharpness 180, luma drift +11.0 and largest frame-to-frame luma jump 1.9. These are the reference values of pipeline A's best existing take, not benchmark results.
