# Skill: model benchmark (the fair film comparison of brief 7)

Version 2, 2026-12-23 (pipelines A, B and B-local blocked: their video model was deleted). Sources: founder brief 7 ("Run a fair film production benchmark", "Model discovery must be dynamic", "Final requirement"); `docs/research/models-video-image-2026-12.md` sections 5-7 (why public leaderboards decide nothing, the questions only our benchmark answers); the shared formats of the production runner (registry, profiles, task contract, journal, authorizations).

## Purpose
Choose the best cost-quality combination of models for future films **from our own evidence**, never from marketing claims or a single generation. The same screenplay, references, wardrobe, locations, shot list, 9:16 frame, target duration and quality criteria go into every pipeline. The scores are blind, and the results go back into the model registry.

**Order (brief 7, final requirement): finish the current series first, then run the comparison, then select.**

## Task contract
- One task contract per **pipeline × scene × take**, of the kind of its step (`text.screenplay`, `image.t2i`, `video.i2v`, `lipsync` ...), plus `qc` tasks for scoring. Every task **pins** `needs.model` to the exact registry key of the pipeline under test, because a fallback would make the comparison unfair. If the pinned model is unavailable, the task fails and is recorded as unavailable. It never falls back.
- Hosted tasks carry `budgetUsd` and run **only with a grant** in `production/authorizations.json`. The runner refuses any priced call without one. Local tasks have budgetUsd 0 and need the GPU (after the series shoot).
- The plan and its contracts live in `production/benchmarks/2026-12-film/`, written by the benchmark engineer. On 2026-12-17 that folder holds `scenes.json`, `pipelines.json`, `contracts.json` (+ 1080p and 720p variants), `inputs.lock.json`, `planner_prompt.md`, `score_sheet.csv`, schemas and `tools/` (`freeze_inputs.py`, `blind.py`, `metrics.py`, `aggregate.py`, `prices.py`, `build_contracts.py`); its README is the entry point once written. This skill is how to run and judge them. Where the benchmark's own files are more specific, they win.

```json
{"id": "rang-pepel/bench-2026-12/C-scene2/take1", "project": "rang-pepel", "kind": "video.i2v",
 "skill": "production/skills/model-benchmark.md",
 "needs": {"task": "video.i2v", "profile": "qwen-cloud", "model": "alibaba.wan@3.0-video-2026-08-24"},
 "inputs": {"files": {"scene": "production/benchmarks/2026-12-film/scenes.json"}, "params": {"scene": 2, "take": 1, "pipeline": "C"}},
 "outputs": ["C:/project/vyora-lab/benchmarks/2026-12-film/C/scene2/take1.mp4"],
 "accept": [{"check": "exists"}, {"check": "ffprobe", "minDurationSec": 3.0, "width": 720, "height": 1280}],
 "budgetUsd": 0, "gpu": false, "dependsOn": []}
```
(An example: the real contracts come from the benchmark's own files, and the output path here is illustrative. With budgetUsd 0 and no grant, the runner refuses this priced call, which is the intended state until the founder grants a budget.)

## Inputs
`production/benchmarks/2026-12-film/scenes.json` (the test scenes from «РАНГ: ПЕПЕЛ» episodes 1-3: a dialogue close-up with lip sync, an action beat with contact and motion, and a wide shot with two characters and the location), `pipelines.json`, `inputs.lock.json` (sha256 of the frozen inputs), the cast references (`{SERIES}/cast/`), `production/models/registry.json`, `profiles.json` and `authorizations.json`.

## Outputs
- The takes of every pipeline × scene × take under the paths named in the benchmark's `contracts.json`, plus their blind copies and the separate name key (`tools/blind.py`).
- The filled `score_sheet.csv` (blind) and the measured metrics (`tools/metrics.py`), aggregated by `tools/aggregate.py`.
- The comparison report with sample outputs, cost per usable clip, time and licence state, in `production/benchmarks/2026-12-film/`.
- `benchmark.runs` entries in `production/models/registry.json` (written by the registry owner from the report), and a decision in `docs/DECISIONS.md` when the founder approves a change of the production models.

## Pipelines (brief 7)
| Pipeline | Planning | Stills / references | Video |
|---|---|---|---|
| A | existing production (these skills) | FLUX.2 klein 4B + cast references | today Wan 2.2 I2V A14B GGUF + lightx2v LoRAs (shoot-shot.md), our lip sync. **The contracts still describe Wan 2.2 TI2V-5B: blocked** |
| B | Qwen4 | Qwen-Image-3.0 | Wan 2.2 (local), as A: **blocked** |
| B-local | Qwen4 | Qwen-Image open weights, only if it fits this machine | Wan 2.2 (local), as A: **blocked** |
| C | Qwen4 | Qwen-Image-3.0 | Wan 3.0 (hosted) |
| D | Qwen4 | Qwen-Image-3.0 | HappyWan or HappyWan Prime, where available |
The registry says which of these exist, which are callable, and at what price. A model with `availability` other than `callable`, or with no key, makes its pipeline "awaiting configuration". That is reported, not faked.

**Before the benchmark can run, pipeline A has to be built again** on the present recipe, because the weights of Wan 2.2 TI2V-5B were deleted on 2026-12-22 (D-038). `pipelines.json` marks A, B and B-local `blockedBy`, so the contracts hold only C and D. What has to change, as a new frozen version and not as a quiet edit: `common.generate.local` in `scenes.json` (576x1024, 49 frames at 16 fps, the lightx2v LoRAs), the video stage in `pipelines.json`, and `tools/run_local.py`, which calls `wan_batch.py` and has to call `shoot14b.py`, lip sync the 576x1024 clip and enlarge it with `up_esr.py`. A clip gives 73 frames, one more than the judged 72.

## Steps
1. **Freeze the inputs**: scenes, prompts (identical text for every pipeline), references, seeds where a model takes them, 9:16, and the target duration. Record their sha256 (`tools/freeze_inputs.py` → `inputs.lock.json`). Nothing changes between pipelines except the models.
2. **Hardware first** (brief 7): `python production/dp.py hardware` before any local download. Never download weights that would leave less than 12 GB free (the runner refuses). Local runs wait for `{LAB}/GPU_LOCK.txt` to be free.
3. **Money second**: compute the cost of each hosted pipeline from the registry prices (`tools/prices.py`, and the benchmark's cost estimate). Ask the founder for a grant per provider with `maxUsd` and `expires`. No grant means no hosted run.
4. **Run at least 3 takes per scene per pipeline.** Never judge one generation. Every call is journaled with model key, seconds and cost.
5. **Blind the outputs**: copy every take to a neutral name (`clip_017.mp4`). Keep the key to the names in a separate file that the judges do not see.
6. **Measure** each take with the same tools (identity-qc.md):
   | Metric | How |
   |---|---|
   | character consistency | SFace cosine to the canonical `front.png` every 12 frames (`clipqc.py`); own hero nearest of all locked faces; plus a blind human look |
   | facial realism | blind rating 1-5 by 3 judges |
   | attractiveness and memorability of the adult characters | blind rating 1-5 by 3 judges (brief 4: never an AI score alone) |
   | micro-details | blind rating 1-5: skin pores, fabric, scar, accessories |
   | clothing consistency | defect 6 and 7 of identity-qc.md, counted per take |
   | motion | `judge.py` flow and camera-compensated flow; the action happened (yes/no); motion defects counted |
   | camera quality | requested versus delivered move (yes/partly/no); blind rating 1-5 |
   | lighting | brightness drift first to last frame (`clipqc.py` Y); blind rating 1-5 |
   | visual artifacts | the ten defects of identity-qc.md, counted per take |
   | audio | SyncNet offset and confidence for the dialogue scene (`syncnet_score.py`); native audio judged blind |
   | generation time | seconds per take from the journal (queue and render) |
   | cost per usable clip | the cost of **all** takes divided by the number of **accepted** takes |
   | commercial licensing | the registry `license` entry with its source; `unknown` blocks a pipeline from production |
7. **Score**: fill `score_sheet.csv` blind (the rubric is in the benchmark folder). Unblind only after every score is in.
8. **Report**: a comparison per metric and per scene with the sample outputs, the cost per usable clip, the time, and the licence state. Say what one run cannot tell (small samples, one scene type).
9. **Registry**: write the results into `benchmark.runs` of each model entry. A model becomes `pinned` for production only after the benchmark **and** the founder's approval, recorded in `docs/DECISIONS.md`. **Never silently replace a production model with a different version.** A new version is a new key and needs its own benchmark.

## Prompt template (for the planning step of pipelines B-D)
```
You plan one shot of a photoreal vertical drama for a benchmark. Use ONLY these inputs, unchanged: scene {scene_json},
character references {refs}, wardrobe {wardrobe}, location {location}, 9:16, target {seconds} s.
Return the image prompt and the motion prompt in the exact fields {fields}. Do not add characters, change wardrobe or invent props.
```
The planning model is part of the pipeline under test. Its output is saved and journaled like any other output.

## Acceptance checks
- 3 or more takes per scene per pipeline that ran. Pipelines that could not run are listed with the reason (no key, no grant, not callable, does not fit the hardware).
- The inputs are identical (sha256 recorded). The scores were blind (key file separate). Cost per usable clip is computed from journaled costs.
- No winner is named from one generation or from a leaderboard.

## On failure
- A pinned model returns quota, billing or availability errors: the task fails as unavailable for that pipeline. It does **not** fall back to another model.
- The budget runs out mid-run: stop that pipeline, report the partial result as partial, and do not extrapolate.
- A model refuses a legitimate drama shot: record the refusal as a result (refusal rate is a metric), and do not rewrite the scene for that model only.
