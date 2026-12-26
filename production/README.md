# DASTOVIA production runner (`production/dp.py`)

Founder brief 7 asks for film production that keeps going when Claude's usage quota runs out. This
folder holds the provider-independent runner. It uses Python 3.13 and the standard library only,
with nothing to install. A person, Qwen Code, Claude or any other agent drives it with the same commands.

```
python production/dp.py hardware                    # GPU, VRAM, RAM, free disk (add --json FILE to save it)
python production/dp.py validate                    # registry, profiles, authorizations, every tasks file
python production/dp.py models list --task video.i2v
python production/dp.py models show alibaba.qwen4@max-2026-11-16
python production/dp.py route-test --dry-run --profile claude-first   # the chain, its keys and budget, sends nothing
python production/dp.py route-test --model <exact key>                # one tiny "Reply with OK" call
python production/dp.py run     <tasks.json> [--profile local-free]
python production/dp.py status  <tasks.json>
python production/dp.py resume  <tasks.json> [--retry-failed]
python production/dp.py approve <tasks.json> <task id> --by <name>
python production/dp.py reject  <tasks.json> <task id> --by <name> --reason "eyes drift in the last second"
python production/dp.py costs   [--by model|provider|task]
python -m unittest discover -s production/tests -t production         # the tests (from the repo root)
```

Exit codes: 0 all done, 1 errors or failed tasks, 2 bad usage, 3 waiting for a person or for the GPU, 4 stopped
(a quota or billing limit, an outage, missing keys or the budget gate).

## What it guarantees

- **Exact models.** Every model is a key `provider.family@version` in `production/models/registry.json`. A
  profile in `production/models/profiles.json` lists, for each task, an ordered chain of exact keys. The router
  uses only that chain, or the one key a task pins in `needs.model`. It never swaps in another version or
  family, and it refuses a key that is not in the registry.
- **Only pinned models in a chain.** A profile chain uses only keys whose registry `status` is `pinned`; a
  `candidate` is skipped (journaled as `not_pinned`) unless the run says `--allow-candidates` (or
  `DASTOVIA_ALLOW_CANDIDATES=1`). A key a task pins in `needs.model` (or `--model`) is always allowed: that is the
  person's explicit choice. If the provider reports serving a different model than the key asked for, the
  result is refused as a `bad_request`. `dp.py validate` warns about every non-pinned key in a profile.
- **Fallback only where it is safe.** The router falls back to the next key on `quota_or_billing` (HTTP 429, 402,
  or a 403 with billing text such as `oauth_org_not_allowed`, "payment is past due", `insufficient_quota`,
  `Arrearage`, or the Claude CLI's usage-limit messages), on `unavailable` (connection refused, 5xx, timeout) and
  on `auth` (a bad key or one awaiting configuration). It never falls back on `content_refusal` or
  `bad_request`, because the next model would get the same problem. Two more classes stop the task without a
  fallback and without failing it: `remote_pending` (a hosted task was submitted and its result is not in hand
  yet: polling failed, timed out or the download broke; a resume polls the same remote id) and `unknown` (an
  error the classifier does not recognise; a person looks before anything else is tried). The Claude CLI's
  "usage policy" refusals are `content_refusal`; "prompt is too long" and context-limit errors are `bad_request`.
- **No money without the owner's written grant.** Before any priced call, the router checks
  `production/authorizations.json`. If there is no grant for that provider, or the price in the registry is
  unknown, the call is refused before anything is sent. The task's `budgetUsd` is a second cap, and the
  estimate counts what is really sent: Cyrillic at one token per character, a 16,384-token allowance per input
  image, Qwen thinking tokens, `extraBody.n`, and the seconds of an input video. A refused task is parked
  (`waiting_authorization`) and the rest of the file goes on. `--free-only` refuses every priced key, pins too.
- **One spend ledger for the whole lab.** Every priced call reserves its estimate in
  `<lab>/spend/ledger.jsonl` (env `DASTOVIA_SPEND_LEDGER`) before it is sent, under an inter-process lock, and
  settles it with the provider's reported usage or, if that is missing, at the estimate. Open reservations
  count against the grant, so two runners or two state directories can never overspend it together.
- **Resumable.** Each step is appended to the journal `<state>/journal.jsonl` and flushed to disk (fsync). Status
  is computed by replaying the journal. A finished task is skipped while its outputs still match their sha256.
  A crash or a quota stop resumes exactly where it stopped. A remote video task id is journaled as soon as it
  exists, so a resume polls the same task and does not pay for a second one. A finished task is redone when its
  definition changed (`defHash`) or an upstream output changed (`inputsHash`), and its dependents after it; a
  hand-edited output is kept as `<name>.changed-<stamp><ext>` before the redo. A task interrupted after it wrote
  good outputs is adopted, not run again. Two runners on the same tasks file are refused (`<file>.run.lock`).
- **The GPU belongs to whoever holds `C:/project/vyora-lab/GPU_LOCK.txt`.** A task with `"gpu": true` takes the
  lock only when the file is absent. If another owner holds it, the task waits (status `waiting_gpu`) and
  independent CPU and cloud tasks go on. The runner never steals or deletes another owner's lock. The owner
  string is unique per run (`<name> pid=<pid> host=<host> lock=<id>`); the runner hands it to the lab tools in
  `DASTOVIA_GPU_LOCK_OWNER`, so a child tool uses the lock without releasing it. If ComfyUI cannot confirm that
  a failed job left its queue, the lock is kept and the task stops as `remote_pending`. A lock whose owner
  process is dead is reported as stale; only `python production/dp.py gpu-unlock --stale` removes it.
  Exception: `shoot14b.py`, `decode14b.py`, `locked.py` and the `keys.py` of `e01_v2` take the lock themselves and
  do not know that variable: their tasks have `"gpu": false` (the validator checks the first three).
- **Keys never leak.** Keys are read only from environment variables or the gitignored
  `.env.production.local` in the repo root. Every journal line, handoff and captured log is redacted. Commands
  run by tasks do not receive the keys, so they cannot spend money behind the budget gate. The Claude CLI child
  gets no `ANTHROPIC_*`, Bedrock/Vertex/Foundry switch, cloud credential or other `*KEY*`/`*TOKEN*`/`*SECRET*`
  variable (only `CLAUDE_CODE_OAUTH_TOKEN`), so it can use only the signed-in plan, never per-token billing.
  Error text is redacted before it is cut, and a fragment of a key at the cut is redacted too.

The state directory comes from the environment variable `DASTOVIA_PRODUCTION_STATE`. The default is
`C:/project/vyora-lab/state`. It holds `journal.jsonl`, `logs/<task>.log` and `handoff/<project>--<file>.md|json`.

## Continuing production when Claude is not available

1. Open `<state>/handoff/<project>--<tasks file>.md`. It lists what is done, what failed and why, what waits for a
   person (with the exact check and the approve command), what waits for the GPU, and the skill file
   (`production/skills/*.md`) that holds the know-how for each open task.
2. Pick a profile that needs no Claude:
   - `--profile local-free`: local models only, costs nothing.
   - `--profile qwen-cloud`: Qwen Cloud first, which needs a key and a grant.
3. Run `python production/dp.py resume <tasks.json> --profile local-free`. Done tasks are kept and the rest run.
4. Look at what waits for a person, then run `approve` or `reject`. A rejected output is kept as
   `<name>.rejected-<time><ext>`, and that task runs again on the next `resume`.
5. Check spending with `python production/dp.py costs`.

To give Qwen Code (or another agent) the job, tell it: "Read production/README.md and
`<state>/handoff/...md`, then continue with `python production/dp.py resume <tasks.json> --profile qwen-cloud`.
Never edit the registry keys and never add grants yourself."

## Adding a key

Put the key in the environment, or in `.env.production.local` in the repo root. That file is gitignored by
`.env.*`. Never write a key anywhere else.

```
ANTHROPIC_API_KEY=...            # Anthropic Messages API (raw HTTP; DASTOVIA_ANTHROPIC_BASE_URL and ANTHROPIC_VERSION optional)
DASHSCOPE_API_KEY=...            # Qwen Cloud / Alibaba Model Studio: Qwen4-Max chat, Wan 3.0, HappyWan, Qwen-Image-3.0
DASHSCOPE_BASE_URL=https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com   # key, model and endpoint in one region
#   or DASHSCOPE_WORKSPACE_ID=... and DASHSCOPE_REGION=ap-southeast-1|us-east-1|eu-central-1|ap-northeast-1|cn-hongkong|cn-beijing
#   DASHSCOPE_COMPAT_BASE_URL overrides the chat URL (default {base}/compatible-mode/v1)
LOCAL_LLM_BASE_URL=http://127.0.0.1:8080/v1   # llama-server; Ollama :11434/v1; LM Studio :1234/v1
COMFYUI_URL=http://127.0.0.1:8188
```

Without its key, an adapter reports "awaiting configuration", and the router moves to the next key in the
chain. After adding a key, check it with `route-test --dry-run`, then with one `route-test --model <key>`.
The Claude CLI adapter uses the `claude` command already on PATH. Set `CLAUDE_CLI` to point at another one.
That command must be logged in for headless use: run `claude` once in a terminal and use `/login`.

## Adding a local model

1. Measure first: `python production/dp.py hardware --check-download <GB> --path C:/`. The runner refuses a
   download that would leave less than 12 GB free on that drive.
2. Add an entry to `registry.json` with a new key, for example `local-oss.qwen4@35b-a3b-gguf-q4_k_m`. Set
   `runtime.kind: "local"` and `runtime.local.tool` to `llama.cpp`, `ollama`, `lmstudio`, `vllm` or
   `openai-compatible` (all served by `local_openai`), or to `comfyui` (needs `params.workflow`, an API-format
   workflow JSON). List its files with name, url, sizeGb and sha256. Give `providerModelId` exactly as the server
   expects it, and add `sources` and `lastVerified`.
3. Add the key to a chain in `profiles.json`. Order matters: the first key is tried first.
4. Run `python production/dp.py validate`, then `route-test --profile <name> --dry-run`.

A key never changes its meaning. A new quantization, snapshot or version gets a new key.

## Granting a budget (owner only)

Paid work needs the owner's written authorization in `production/authorizations.json`:

```json
{"schemaVersion": 1, "grants": [
  {"provider": "alibaba", "maxUsd": 20, "expires": "2026-12-31", "grantedBy": "founder", "note": "benchmark pipelines C and D", "since": "2026-12-18"}
]}
```

`maxUsd` caps that provider's total cost in the lab-wide spend ledger (`<lab>/spend/ledger.jsonl`), settled
spend plus open reservations. The cost of each call is the registry price times the usage, counted from `since`
if it is given. `expires` is inclusive. Each task's
`budgetUsd` must also cover the estimated cost of its call. A price that is `null` in the registry is
refused even with a grant. With no grants, the file as committed, nothing priced runs.

## Task contracts (format 3)

The schemas are `production/contracts/tasks.schema.json` and `task.schema.json`. They are checked by the
runner's own validator, with no `jsonschema` package. A task names the work in one of two ways:

- **A model task:** `kind`, and `needs.task`, are one of the 16 model tasks. The router runs `needs.profile`,
  overridden by `--profile`, or the pinned `needs.model`. Text tasks get every text input file, labelled, as
  context. The text answer is written to `outputs[0]`, and files that providers return are moved to `outputs`.
- **A step:** `prep`, `edit`, `mix`, `render` or `qc`, or a free local model task that runs its own script. Set
  one of these in `inputs.params`:
  - `command`: a list. `python` means this interpreter and `bash` means Git Bash. It runs with the repo root as
    the working folder.
  - `labScript`: `{python, script, args}`.
  - `adapter`: `lab_script` (a bare script name from `tools-series`), `ffmpeg` (`op`: concat, loudnorm, probe,
    loudness) or `none` (a manual step).

  A priced model can never run through a command.

In strings, `{out[0]}`, `{files[name]}`, `{lab}`, `{repo}` and `{state}` are filled in. Relative paths are
relative to the lab, except paths that start with `production/` or `docs/`, which are relative to the repo.
The `accept` checks are `exists`, `ffprobe` (`minDurationSec`, `maxDurationSec`, `width`, `height`,
`hasAudio`), `json_schema` (`schema`, a path relative to the repo), `min_bytes`, `text_nonempty` and
`human` (`what`). A human check stops the task until `approve`.

## Code map

| File | What |
|---|---|
| `dastovia_production/registry.py` | Loads and validates formats 1 and 2, exact lookups and chains |
| `dastovia_production/router.py` | Chain, fallback rules, budget gate, journaled attempts and costs |
| `dastovia_production/budget.py` | Price estimates from the registry, the authorization grants, the spend ledger |
| `dastovia_production/normalize.py` | One mapping of task params to provider parameters, shared by the estimate and the adapters |
| `dastovia_production/filelock.py` | Inter-process file lock with stale-owner detection (journal, ledger, run lock) |
| `dastovia_production/providers/` | `claude_cli`, `anthropic_api`, `qwen_cloud` (chat, async video, image), `local_openai` |
| `dastovia_production/adapters/` | `comfyui` (queue, history, view, GPU lock), `gpu_lock`, `ffmpeg`, `lab_scripts` (scripts and commands) |
| `dastovia_production/runner.py` | Dependency order, skip by sha256, checks, human stops, resume, handoff |
| `dastovia_production/contracts.py`, `schema.py` | Format 3 validation, a small JSON Schema validator |
| `dastovia_production/journal.py` | Format 4, append-only, fsync, replay |
| `dastovia_production/hardware.py` | nvidia-smi, RAM, fixed drives, `can_download` |
| `tests/` | unittest suite with local stub servers (flagged `is_test`) that answer like the real APIs |
| `models/fixtures/` | The test registry and profiles. Their prices are invented test numbers, never real prices |

The Model Studio endpoints in `providers/qwen_cloud.py` were read on 2026-12-17 from the Wan 3.0 API
reference, the Qwen-Image API reference and the error-code page of
https://www.alibabacloud.com/help/en/model-studio/ . The Anthropic API version header defaults to `2026-10-21`.

## Exit codes and statuses

`run` and `resume` exit 0 when everything is done, 3 when a task is parked for a person
(`waiting_authorization`: no grant or no price; `needs_allow_candidates`: the chain has only candidates), 1 on
a failure, and 2 on a usage error. Other statuses: `waiting_human`, `waiting_gpu`, `remote_pending`, `blocked`
(an upstream task is not done). `python production/dp.py gpu-unlock --stale` removes a GPU lock only if its
owner process is dead on this host.
