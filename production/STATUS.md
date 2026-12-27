# Brief 7 status: production without Claude's quota

> **2026-12-27 (D-049):** Wan 2.2 I2V A14B, Qwen3-TTS and the text encoder of FLUX.2 klein are deleted from the laptop. Everything here about shooting, stills and voices with them works only after a new download (sources: `production/models/registry.json`).

Written 2026-12-18 (the work ran 2026-12-17 and 2026-12-18) after the review fixes. It covers each deliverable of the
"Final requirement" of `docs/FOUNDER_BRIEF_7_MODELS_INDEPENDENCE.md`. The founder's answer on spending is recorded in
`docs/DECISIONS.md` D-032: **free only** ("Только бесплатно"). So no grant is written, `production/authorizations.json`
has `"grants": []`, and nothing priced can run.

**Update 2026-12-23: the local video model changed.** The founder had Wan 2.2 TI2V-5B and the LongLive LoRAs deleted on
2026-12-22 (D-038). The pinned local model for `video.i2v` is now `local-oss.wan@2.2-i2v-a14b-gguf-q5_k_m+lightx2v-4step`, the model on
the disk with which episode 1 v2 of "РАНГ: ПЕПЕЛ" was shot (30 shots). How to shoot with it:
`production/skills/shoot-shot.md`. No local model is pinned for `video.t2v`. Benchmark pipelines A, B and B-local are
blocked until they are built again for it (section 7). The web studio cannot run it yet (K-048). The
review of the same day corrected the skills (cast of D-039, format of the shot list, order of the steps); tests then: runner 92 of 92,
skill tools 13 of 13. The rest of this file is
the state of 2026-12-18 unless a line says otherwise.

Each item has one of these states:

| State | Meaning |
|---|---|
| **done** | The code or document exists, is wired in, and its checks passed on this machine. |
| **built, awaiting a key** | A real adapter that reports "awaiting configuration". It is tested only against local stub servers flagged `is_test`, and has never called the real service. |
| **waits for the GPU** | Ready, but the GPU belongs to the series shoot. `C:/project/vyora-lab/GPU_LOCK.txt` was held by the e01 director of photography from 2026-12-17 19:15. |
| **waits for the founder** | A decision, a grant, a login or a download that only the founder can give. |

## Checks run for this status (2026-12-17/18, on this machine)

| Command (from the repo root) | Result |
|---|---|
| `python -m unittest discover -s production/tests -t production` | 91 tests, OK (about 43 s) |
| `python production/dp.py validate` | exit 0 (again on 2026-12-23). Registry OK (60 models), profiles OK, authorizations OK, and the 7 tasks files OK (6 benchmark contracts and `jobs/rang-pepel/character-refs.json`). It also prints 3 warnings that list the non-pinned keys of each profile. |
| `python production/dp.py hardware` | RTX 4070 Laptop 8.0 GB VRAM (4.07 GB free), RAM 15.63 GB (2.89 GB available), C: 9.84 GB free, D: 2.12 GB free; ffmpeg and claude are present, Ollama and llama-server are not |
| `python production/dp.py models --task video.i2v` | 2026-12-23: 19 models. Only `local-oss.wan@2.2-i2v-a14b-gguf-q5_k_m+lightx2v-4step` is pinned. |
| `python production/dp.py route-test --dry-run --profile local-free --task text.reasoning` | A chain of 2 local Qwen3.5 GGUF candidates. Both report "awaiting configuration: LOCAL_LLM_BASE_URL is not set" and "skipped by the router: ... not pinned". Nothing was sent. |
| `python -I production/skills/tools/check_skills.py` / `test_tools.py` | OK. 16 example contracts in 14 skills; 12 tests OK. |
| `python -I production/benchmarks/2026-12-film/tools/test_bench.py`, `build_contracts.py --check`, `make_planner_briefs.py --check` | 17 tests OK; contracts up to date; briefs up to date |
| `python -I production/jobs/rang-pepel/build_character_refs.py --check` | OK. 47 tasks: 1 staging task, 1 founder-decision gate, 40 generation tasks (160 candidates) and 5 sheets. |
| A stdlib scan of every path in backticks in `docs/series/rang-pepel/CHARACTER_BIBLE.md` | 164 tokens. Every real path exists. The rest are task ids, patterns, files the Bible itself lists as missing, and one log that the first pick creates (details under "Character Bible"). |

## The deliverables

### 1. Working Qwen4 integration: built, awaiting a key (and blocked by D-032)

**What exists**
- In `production/models/registry.json`:
  - `alibaba.qwen4@max-2026-11-16` and `alibaba.qwen4@35b-a3b-2026-12-04` (hosted, with priced rows and sources);
  - two local GGUF entries, `local-oss.qwen4@35b-a3b-gguf-q4_k_m-ggml-org` and `...-ud-iq2_xxs-unsloth`.
- `providers/qwen_cloud.py` handles chat through the OpenAI-compatible endpoint, with thinking parameters through `normalize.chat_body_extras`.
- Tests: `tests/test_router.py`, `tests/test_review_fixes.py` and the provider tests run against `is_test` stubs.

**Why it is not working yet**
- **No key.** `DASHSCOPE_API_KEY` is not set, and the route test says "awaiting configuration".
- **No grant.** There is no grant for `alibaba`, and D-032 says free only.
- **Not pinned.** The Qwen4 keys are `candidate`, so a profile chain skips them unless the run passes `--allow-candidates` or a task pins one.

**Local Qwen4: no on this machine.**
- The smallest published GGUF set is 21.27 GB: Unsloth UD-IQ1_S, 9,752,076,384 + 11,520,258,240 bytes, read from the Hugging Face tree on 2026-12-17.
- The engram table (11.5 GB) sits in system RAM. This machine has about 3 GB of RAM free, 8 GB of VRAM, and no llama.cpp, Ollama or LM Studio.

**What it needs:** the founder's key, a grant (a change to D-032), and pinning after the benchmark.

### 2. Video model adapters: built. Local runs wait for the GPU; hosted runs wait for a key and the founder.

**Local (ComfyUI)**
- `adapters/comfyui.py` covers queue, history, view and cancel, and holds the GPU lock with a unique owner.
- The pinned local video model is `local-oss.wan@2.2-i2v-a14b-gguf-q5_k_m+lightx2v-4step` (2026-12-23). All its files are under `comfyui/models` (names and sizes checked; no sha256 except the text encoder).
- It runs through the lab script `tools-series/shoot14b.py`, not through a ComfyUI graph of the adapter: a task names the script in `params.labScript` and has `"gpu": false`, because the script takes `GPU_LOCK.txt` itself (example contract in `production/skills/shoot-shot.md`).
- It has produced the footage of episode 1 v2 when started by hand. Status: **the runner has not driven it yet**; its contract is validated, not run.
- A pinned model whose weights are missing now reports "awaiting files" instead of failing at queue time. ACE-Step 1.5, the music model, is in this state: its weights were deleted on 2026-12-17 to free disk.

**Hosted**
- `providers/qwen_cloud.py` covers Wan 3.0, HappyWan, Wan 2.2 flash/plus and Qwen-Image 3.0: async submit, poll, and download.
- A remote task id is journaled before polling. A resume polls the same id and never submits twice.
- When polling, a timeout or a download fails, the task stops as `remote_pending` and keeps its spend reservation.
- Status: **built, awaiting a key** and blocked by D-032.
- Known gap: the adapter accepts only http(s) or oss:// media. A local keyframe must be uploaded first; that is a change request in the benchmark README.

**Not wired:** the other hosted video models (Seedance, Veo, Kling, LTX, PixVerse) are registry `candidate` entries only. There is no adapter for them.

### 3. Character Bible: done (with 3 founder decisions open)

**The document:** `docs/series/rang-pepel/CHARACTER_BIBLE.md`. It holds the identity lock text, the references and their state, the voices, the lock rules and an identity-QC list for every major character. All characters are fictional adults: Aren 29, Mira 28, Gast, Jorn and Ida as written there, and the shepherd 78. There is no real likeness, and the voices are designed with Qwen3-TTS VoiceDesign (Apache-2.0).

**Path check:** every real path it names exists. What did not resolve:
- **Task ids:** `sheet/<hero>`, `rang-pepel/cast/decision/1`.
- **Patterns:** `LAB/e0N/script.md`, `<id>/front.png`.
- **Files the Bible itself says do not exist yet:**
  - `LAB/props/brooch.png`
  - `cast/mira/hand_fist.png`
  - `LAB/props/hammer.png`
  - `cast/shepherd/front.png`
- **A log the first pick creates:** `LAB/cast/_review/picks.jsonl`.

**The jobs that make the missing references:** `production/jobs/rang-pepel/character-refs.json`, 40 generation tasks. They **wait for the GPU**.

**Decision gate:** the Mira brooch job now depends on a gate task, `rang-pepel/cast/decision/1`. It runs only if the founder approves the one-leaf brooch. Its prompt no longer carries the face passport.

**Waits for the founder:** decisions 1-3 in section 7 of the Bible:
1. the brooch design;
2. the sleeve badges of Jorn and Ida;
3. Jorn's braids and ear.

### 4. Updated film production skills: done

- **The skills:** `production/skills/`, 14 skills plus a README:
  - casting, character-references, critic, dub, edit, identity-qc, model-benchmark, reshoot;
  - score-and-mix, shoot-shot, shot-list, still-prompt, voice-and-lipsync, write-episode.
- **Shared rules:** `production/CONTEXT.md`.
- **Instructions for agents without Claude:** `QWEN.md` and `AGENTS.md`.
- **Checks:** `check_skills.py` validates the 16 example contracts with the runner's own validator.
- **New lint rule:** `lint_shots.py` has L23, which says a lip-sync keyframe must start with closed lips (RECIPE.md section 5). It flags shots in the existing episodes as warnings: e01 6, e02 6 and e03 3 (s05b, s08b, s11a). e03 is not shot yet, so the change request goes to the shoot owner.

### 5. Independent model router: done

The router is `production/dp.py` with the package `dastovia_production`, Python standard library only.

**Exact keys and fallback**
- It uses exact registry keys, ordered profile chains (`local-free` is the default, plus `qwen-cloud` and `claude-first`), or the key a task pins.
- **It falls back only on:** quota or billing, unavailable, auth, `not_pinned` and `budget_refused`.
- **It never falls back on:** a content refusal, a bad request, `remote_pending` or `unknown`.

**Pins, budget and spend**
- **Pin gate:** a profile chain uses only `pinned` keys unless the run passes `--allow-candidates`. `--free-only` refuses every priced key.
- **Budget gate:** it checks the written grants. The estimate is computed from what is really sent (Cyrillic tokens, input images, thinking tokens, `n`, input-video seconds).
- **Spend ledger:** one ledger for the whole lab, with reserve and settle under an inter-process lock.

**Claude CLI**
- The child process gets no API key, Bedrock/Vertex switch or cloud credential, so it can only use the signed-in plan.
- The CLI's "usage policy" refusals are `content_refusal`. Context-limit errors are `bad_request`.

**Evidence and state**
- The unittest suite (91 tests), including `tests/test_review_fixes.py` for every review finding.
- On 2026-12-17 17:20 a live route test on the lab journal gave `unavailable` for the local Qwen3.5 models (no server) and `auth` for the Claude CLI: the headless CLI is not logged in on this machine.

### 6. Resumable production workflows: done

**Journal:** append-only, ASCII lines, one write under a file lock, fsync. The state is computed by replaying it (format 4).

**When a task runs again**
- A finished task is redone when its definition changed (`defHash`) or an upstream output changed (`inputsHash`). Its dependents are redone after it.
- A hand-edited output is kept as `<name>.changed-<stamp>` before the redo.
- A task interrupted after it wrote good outputs is adopted, not run again.

**Concurrency**
- A second runner on the same file is refused.
- The GPU lock has a unique owner. Lab tools inherit it through `DASTOVIA_GPU_LOCK_OWNER`.
- A stale lock is only reported. `dp.py gpu-unlock --stale` removes it.

**Statuses:** human stops (`approve` / `reject`), `waiting_gpu`, `waiting_authorization` and `needs_allow_candidates`. A parked task does not stop the others; exit code 3 means a task is parked.

**Evidence:** `tests/test_runner.py` and `tests/test_review_fixes.py` (`RunnerReviewTests`).

**For an agent that is not Claude:** the handoff is `<state>/handoff/<project>--<file>.md|json`, which is redacted.

### 7. Comparison report: does NOT exist. The benchmark has not run.

**What is ready**
- The fair film benchmark is fully specified and validated: `production/benchmarks/2026-12-film/`.
  - 3 scenes (dialogue, action, wide) with frozen inputs.
  - Pipelines A, B, B-local, C and D, and planners P0-P3. Since 2026-12-23 the contracts hold only C and D; A, B and B-local are marked `blockedBy`.
  - 3 takes per cell, blind judging, a rubric, metrics, and an aggregator (`tools/aggregate.py`) that would write `results/REPORT.md`.
- `results/` does not exist. **No take has been generated, judged or scored, and there are no benchmark numbers.**

**Why it has not run**
- Under D-032 only free arms may run. Of those, A (FLUX.2 klein + Wan 2.2 TI2V-5B, local) **is blocked: its video model was deleted** (D-038). It has to be built again for Wan 2.2 I2V A14B: the video stage in `pipelines.json`, `common.generate.local` in `scenes.json`, and `tools/run_local.py`.
- B-local (Qwen-Image-2512 open weights) **does not fit this machine**: about 29.8 GB of weights against 9.84 GB free on C:.
- So today no free arm can run.
- C, D and the hosted planners P1-P2 are built and refused without a grant.

**Fixes applied in this review**
- Video takes depend only on their own keyframe.
- The planners carry an explicit `thinkingBudget`, so the estimate fits the task budget.
- The dialogue keyframe starts with closed lips.
- The rubric states that sides are picture sides, with the brooch as an exception.
- The README discloses A's home advantage, that P0's prompts feed every picture pipeline, Wan 3.0's 30 fps converted to 24, and D-032.

**What it needs:** a new version of A for the present model and then the GPU, more disk or a bigger machine (B-local), or a change to D-032 with a key and a grant (B, C, D, P1, P2). It also needs three human judges, one of them a native Russian speaker.

### 8. Exact hardware requirements: done (measured, or null with a note)

**This machine:** measured by `dp.py hardware` (figures above).

**Per model:** every registry entry has `hardware.{minVramGb, ramGb, diskGb, fitsThisMachine, notes}`. Unknown values are `null` with a note. Examples:
- Qwen4-35B-A3B GGUF: at least 21.27 GB disk; does not fit.
- Qwen-Image-2512 fp8: 20.43 + 9.38 GB; does not fit.
- ACE-Step 1.5: 10.03 GB, measured 21-50 s per 30-s take; weights not on disk now.

**Summary:** `docs/research/models-brief7-2026-12.md` section 3.

**Not measured:** the speed of any model that never ran here. It stays null.

### 9. Cost calculations: done as estimates. No real spend exists.

**Registry prices:** 86 price rows, each with a source URL. Hosted prices are list prices for Singapore international, read on 2026-12-17. The Wan 3.0 Prime and HappyWan Prime prices were not re-read.

**Benchmark costs:** `production/benchmarks/2026-12-film/cost.md`, generated by `tools/cost.py`:

| Round | Cost |
|---|---|
| 720P round | $5.751 + planner caps $0.13536 = **$5.88636** |
| 1080P round | **$11.151** |
| 720P with the Prime arms | **$13.311** |

The input-image rate above 1K is **null** (not published), so the keyframe figures are lower bounds.

**Live costs:** `python -I production/dp.py costs` shows **$0.0000** spent. The only calls so far are 3 failed route-test attempts, which cost nothing.

### 10. Licensing documentation: done

**In the registry:** every entry (60 on 2026-12-23) has `license` (name and URL) and `weights` (`open`, `gated` or `hosted_only`).
- The hosted Wan 2.2 flash/plus/animate-move entries are now `hosted_only`, because no source links them to published weights.
- For Wan 3.0 and HappyWan, speech, lip sync and languages are now `null`: their documentation does not state them.

**Elsewhere**
- **Licence summary:** `docs/research/models-brief7-2026-12.md` section 4.
- **Series assets:** the lab's `LICENSES.md`.
- **Voices:** designed with Qwen3-TTS VoiceDesign (Apache-2.0). No recording of a real person was used.

### 11. Remaining blockers

| Blocker | Who can unblock it |
|---|---|
| The GPU is held by the series shoot (`GPU_LOCK.txt`). The 40 reference jobs wait for it. | Whoever releases the shoot lock |
| Benchmark arm A describes the deleted Wan 2.2 TI2V-5B (2026-12-23). | An agent: a new frozen version for Wan 2.2 I2V A14B |
| D-032 "free only": no grant. Qwen4, Wan 3.0, HappyWan, Qwen-Image-3.0 and the C/D/P1/P2 arms cannot run. | Founder (a grant in `authorizations.json` and `DASHSCOPE_API_KEY` in the env or `.env.production.local`) |
| The headless Claude CLI is not logged in on this machine (route test: `auth`). | Founder (`claude` login; keep extra usage off) |
| No local LLM runtime (no llama.cpp, Ollama or LM Studio), and the Qwen3.5 GGUF files are not downloaded. So `local-free` has no working text model. | Founder's OK to install and download (disk) |
| Disk: C: 9.84 GB free, D: 2.12 GB free. B-local needs about 30 GB; ACE-Step weights (10 GB) need a new download. | Founder (free disk, or a bigger machine) |
| Pinning: the Qwen and hosted video keys stay `candidate` until the benchmark picks them. | Benchmark result, then a founder decision |
| Three human judges for the benchmark, one of them a native Russian speaker | Founder |
| Character Bible decisions 1-3 (brooch, sleeve badges, Jorn's braids and ear) | Founder |
