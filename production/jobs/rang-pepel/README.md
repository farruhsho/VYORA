# Jobs of «РАНГ: ПЕПЕЛ»: character references

These jobs make every character reference that founder brief 7 asks for and that does not exist yet, for the cast of the series. What exists, what is missing and why is in `docs/series/rang-pepel/CHARACTER_BIBLE.md`. **Nothing here has been run.** The jobs wait until the series shoot releases the GPU (`C:/project/vyora-lab/GPU_LOCK.txt`).

## What is in the file

`character-refs.json` (task-contract format 3, 46 tasks; `python production/dp.py validate` reports it OK):

- **1 staging step**, `rang-pepel/cast/refs/comfy-inputs` (CPU, `gpu` false). The runner's ComfyUI provider queues a workflow as it is and uploads nothing, so this step copies the 12 canonical reference pictures into `C:/project/vyora-lab/comfyui/input/` under the names the workflows load (`kit_<character>_<file>.png`, the lab's own `upload()` naming). It refuses if a reference changed since the build. 6 of the 12 are already there and identical; 6 are not (`stage_inputs.py --dry-run` lists them). Every image task depends on it.
- **40 image tasks**, `rang-pepel/cast/refs/<character>-<view>`. Each makes **4 candidates** (seeds 41-44) with **FLUX.2 klein 4B fp8 in ComfyUI** on 127.0.0.1:8188. That is the model of every locked reference of this cast: `needs.model` is pinned to its exact registry key `local-oss.flux2@klein-4b-fp8`, which the builder reads from `production/models/registry.json` (it fails if the profile `local-free` routes `image.t2i`/`image.edit` anywhere else). Each task has its own ComfyUI API workflow in `workflows/<character>-<view>.json`, the klein graph of `cast/scripts/stills.py` for one prompt and 4 seeds (4 steps, cfg 1.0, euler, Flux2Scheduler, references as ReferenceLatent at 1 MP). Its SaveImage nodes are `s0`..`s3` in seed order, so the provider's files map to the 4 outputs in order. Profile `local-free`, `budgetUsd` 0, `gpu` true. The prompt carries the character's identity lock text (passport) word for word, the marks sentence and the side rule. Image 1 is the character's locked `front.png`, or the locked view the new one continues.
  - Aren 7: hair from behind, wardrobe from behind, the e03 white-cloak costume, the iron ring, skin and fabric detail, pain, tears.
  - Mira 6: hair from behind, wardrobe from behind, the brooch (open decision 1), the bare fist of the e03 memory, skin and fabric detail, tender scolding.
  - Gast 5: hair from behind, wardrobe from behind, the chain of office, skin and fabric detail, the polite cold smile.
  - Jorn 10: three-quarter, profile, full body, hand mark, beard and braids, wardrobe from behind, skin and fabric detail, roar, drained, remorse.
  - Ida 11: three-quarter, profile, full body, hand mark, fan, hair from behind, wardrobe from behind, skin and fabric detail, spiteful laugh, fear, wet eyes.
  - Shepherd 1: casting of his front portrait (no reference, the `props.json` prompt word for word).
  - Sizes: head-and-shoulders views and expressions 1088x1440, like the locked views they join; full-length, wardrobe, hands and accessories 1088x1920 (9:16).
  - Candidates go to `C:/project/vyora-lab/episodes/rang-pepel/cast/_tries/<character>_<view>_s<seed>.png`. Nothing existing is overwritten (the builder fails if a candidate path exists).
  - Accept: the 4 files exist, ffprobe size, then a **human** pick (what to look at is written in each task).
- **5 sheet steps**, `rang-pepel/cast/sheet/<character>` (CPU, `gpu` false, adapter `lab_script` with `tools-series/sheet.py`). After the picks, they put every canonical reference of a character on one labelled sheet, `cast/<character>/reference_sheet.jpg`. That is brief 4's "canonical visual reference sheet" and brief 7's "expression sheet". Each depends on that character's image tasks.

Every task names its skill (`production/skills/character-references.md`, `casting.md`, `identity-qc.md`). It also names the shots that will use the reference (`usedBy`), the canonical path the pick goes to (`pickTo`) and the sha256 of every input picture (`refsSha256`, `comfyInputs`).

**Time.** The estimate uses the seconds per still measured for this cast (`cast/cast.json`): 7 s with no reference at 1088x1440, 13 s with one reference, 19 s with two at 1088x1920. That gives about 1,864 s of sampling for the 34 tasks that have a measurement. Add 6 tasks (two references at 1088x1440) that have no measurement, plus model loading. This is an estimate from measured parts, not a measurement of these jobs.

## Run

From the repository root, after the shoot, when `GPU_LOCK.txt` is gone:

```
python production/dp.py run production/jobs/rang-pepel/character-refs.json
python production/dp.py status production/jobs/rang-pepel/character-refs.json
python production/dp.py resume production/jobs/rang-pepel/character-refs.json
```

The runner takes the GPU lock for each `gpu` task and never steals it: while the shoot holds it, the tasks wait (`waiting_gpu`). It stops at every human check (`waiting_human`) and lists them.

**Manual fallback.** Every image task carries `inputs.params.manualFallback`: the same graph, run through the lab's own `cast/scripts/stills.py`. That path uploads the references itself and writes a `.json` beside every candidate.

```
C:/project/vyora-lab/comfyui/.venv/Scripts/python.exe production/jobs/rang-pepel/run_stills.py production/jobs/rang-pepel/character-refs.json rang-pepel/cast/refs/jorn-three_quarter
```

`run_stills.py` refuses while `GPU_LOCK.txt` exists, unless env `DASTOVIA_GPU_LOCK_OWNER` names the lock's owner (exit 3). It also refuses when an input picture changed or a candidate already exists (exit 4). With `--dry-run` it only prints what it would make.

## Pick, approve, reject

For each task, look at the 4 candidates at full size. For Aren, Mira, Gast, Jorn and Ida, first run `cast/scripts/qc.py tries s4[1-4]` with the lipsync env python (`LAB/repos/lipsync-env/.venv/Scripts/python.exe`; it has OpenCV, the ComfyUI venv does not): SFace to `front.png`, same person above 0.363. Then go through the task's "what" and the character's identity-QC list in the Bible.

```
python -I production/jobs/rang-pepel/pick.py production/jobs/rang-pepel/character-refs.json rang-pepel/cast/refs/jorn-three_quarter 42 --by "<name>"
python production/dp.py approve production/jobs/rang-pepel/character-refs.json rang-pepel/cast/refs/jorn-three_quarter --by "<name>"
```

`pick.py` copies the candidate (and its `.json`, if there is one) to the canonical path and appends one line with its sha256 to `cast/_review/picks.jsonl`. It never overwrites an existing reference without `--replace "reason"`, which needs founder approval recorded in `docs/DECISIONS.md`.

To reject all four:

```
python -I production/jobs/rang-pepel/pick.py production/jobs/rang-pepel/character-refs.json rang-pepel/cast/refs/jorn-three_quarter none --by "<name>" --note "all four lost the braids"
python production/dp.py reject production/jobs/rang-pepel/character-refs.json rang-pepel/cast/refs/jorn-three_quarter --by "<name>" --reason "all four lost the braids"
```

Then give that task 4 new seeds in `production/jobs/rang-pepel/seeds.json`, as `{"rang-pepel/cast/refs/jorn-three_quarter": [51, 52, 53, 54]}`. Never reuse a seed of the same view. Rebuild before the next run, so the workflow and the output names change.

After the picks, rebuild so done references drop out of the file, and ask the cast owner to add the new views to `cast/cast.json`:

```
python -I production/jobs/rang-pepel/build_character_refs.py
python -I production/jobs/rang-pepel/build_character_refs.py --check
```

**Decisions 1 to 3 of the Bible are made (D-034, 2026-12-18): four leaves stay, the Gold rank insignia stays on the left sleeve of Jorn and Ida, Jorn's passport follows his picture.** The brooch candidates were only for a one-leaf decision. The runner enforces decision 1: `mira-brooch` depends on the gate task `rang-pepel/cast/decision/1` (`decision_gate.py` writes the question to `cast/_review/decision-1.json` and the run stops there for a human). Under D-034 the gate is rejected when the run reaches it (the runner only accepts a decision on a task that is waiting for a person), and the brooch job never runs; `props/brooch.png` is a crop of `front.png`. The brooch prompt carries no face passport: it is a macro of the brooch alone. The Jorn and Ida prompts keep their clothes "exactly as in image 1", the insignia included.

## Files

| File | What |
|---|---|
| `character-refs.json` | the tasks (generated; do not edit by hand) |
| `workflows/*.json` | one ComfyUI API workflow per image task (generated) |
| `build_character_refs.py` | Builds and checks the tasks and workflows from the locked lab files. It fails when a passport differs between files, an input is missing or changed, a candidate would be overwritten, a reference already exists, a prompt lacks the passport, a workflow differs from its task, or a budget is not 0. `--check` checks without rebuilding. `--model KEY` pins another exact registry key; `none` lets the profile decide. |
| `stage_inputs.py` | the staging step: copies references to ComfyUI's input folder; `--dry-run`, `--selftest` |
| `run_stills.py` | manual fallback: one image task through `cast/scripts/stills.py` (ComfyUI venv python), GPU-lock and input checks first |
| `pick.py` | the human pick: copy, log, never overwrite silently; `--selftest` proves it on temporary files |
| `seeds.json` | optional: new seeds for a rejected task (absent until needed) |

The scripts are Python standard library only. The lab modules that `run_stills.py` calls need the ComfyUI venv.
