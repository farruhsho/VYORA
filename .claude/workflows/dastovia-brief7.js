export const meta = {
  name: 'dastovia-brief7',
  description: 'DASTOVIA brief 7: verified model registry, a model router and resumable production runner that do not need Claude, provider-neutral film skills, the Character Bible, and the plan of the fair film benchmark',
  phases: [
    { title: 'Build', detail: 'registry, router and runner, skills, Character Bible, benchmark plan, in parallel' },
    { title: 'Review', detail: 'one adversarial code review, one review of facts and fairness' },
    { title: 'Fix', detail: 'apply the findings, validate everything, run the tests' },
  ],
}

const REPO = args.repo
const LAB = 'C:/project/vyora-lab'

const CTX = `You are a senior engineer on DASTOVIA, an AI vertical short-drama platform (NestJS backend, Next.js web, Flutter app) that also produces its own series. REPOSITORY (the only git checkout you write to): ${REPO} , a git worktree on Windows 11; never write to C:/project/vyora outside it. MEDIA LAB (outside git, big files): ${LAB}. Today is 2026-12-17.
FIRST read ${REPO}/docs/FOUNDER_BRIEF_7_MODELS_INDEPENDENCE.md: this work implements it. Its goal: film production that keeps going without Claude's usage quota, with a verified, pinned model registry and a fair benchmark of model pipelines.
WHAT ALREADY EXISTS (reuse, do not redo)
- Research of this month: ${REPO}/docs/research/models-video-image-2026-12.md, models-voice-music-2026-12.md, audio-lipsync-llm.md, video-providers.md. Read by headings.
- The backend already designed its registry tables (apps/backend/prisma/schema.prisma, model AiModel near line 6617: key "provider.family@version", providerModelId, version, modality, taskTypes, lifecycle, capabilities Json, commercialUseAllowed, termsCheckedAt, sourceUrls, verifiedAt; plus AiModelPrice, BenchmarkRun, ModelRecommendation). Package W4-1 of docs/IMPLEMENTATION_PLAN.md builds that gateway later and will import our registry file. Never edit apps/** or packages/**.
- Production today: ComfyUI on 127.0.0.1:8188 with FLUX.2 klein 4B stills and Wan 2.2 video; the measured recipe is ${LAB}/results/RECIPE.md for stills and voices and ${REPO}/production/skills/shoot-shot.md for video (since 2026-12-22 Wan 2.2 I2V A14B through tools-series/shoot14b.py; Wan 2.2 TI2V-5B, wan_batch.py and wan_fast.py are history, D-038), and the quality bar ${LAB}/results/rank-playbook.md. Scripts in ${LAB}/tools-series (wan14b_batch.py, wan_batch.py, wan_fast.py, recipe_stills.py, tts_ru.py, stt.py, lipsync_ls15.py, lipsync_muse15.py, lips_compose.py, judge.py, syncnet_score.py, synccheck.py, sheet.py, finish_1080.sh, talk.sh). The series bible: ${REPO}/docs/series/rang-pepel/series.json and README.md; episodes, cast, voices, music: ${LAB}/episodes/rang-pepel/. Today Claude workflows orchestrate the shoot (${REPO}/.claude/workflows/dastovia-rang-pepel.js and dastovia-rang-pepel-shoot.js; read their prompts, they hold the production knowledge).
- Machine, measured 2026-12-17: RTX 4070 Laptop GPU 8 GB VRAM, Intel i7-13650HX, 15.6 GB RAM (about 5 GB free while other jobs run), C: 21.6 GB free, D: 2.1 GB free, Python 3.13.6, no Ollama, no llama.cpp, no LM Studio.
- Web search today (confirm on official pages before you rely on it): Qwen4-Max is hosted only (2026-11-16). Qwen4-35B-A3B has open weights, Apache-2.0, on Hugging Face (2026-12-04), multimodal MoE, long context. Qwen-Image-3.0 and -Pro are hosted only, no weights. Wan 3.0 (wan3.0-video, wan3.0-video-prime) is hosted, no weights; Wan 2.2 is the last open Wan. HappyWan and HappyWan Prime ("happywan", "happywan-prime") appear in our research [M7] from the Model Studio overview, but a general web search found nothing: verify.
RULES
- The GPU belongs to the series shoot right now (${LAB}/GPU_LOCK.txt), and a wave of backend engineers uses most of the RAM. Do not use the GPU, do not queue ComfyUI jobs, do not stop any process you did not start, do not download model weights, do not install anything (no pip install, npm install, winget, choco). Python standard library only; run Python with "python -I" when it reads lab files.
- Never call a paid API and never create an account. An integration without a key is a real adapter that reports "awaiting configuration". Stub servers exist only inside tests and are flagged is_test.
- Never invent facts or results: no made-up prices, licences, benchmark numbers or hardware figures. Unknown is null with a note. Every fact from the web carries its source URL and the date you checked it.
- Keys come only from environment variables or the gitignored file ${REPO}/.env.production.local. They never appear in logs, journals, files or your output.
- Characters are fictional adults only, every one 18 or older, and every one shown sensually is 25 or older; no likeness of a real person; licensed or self-made voices only.
- Never run git commands that change state. Write only inside your owned paths; anything you need elsewhere goes to changeRequests with the exact change.
- Do not spend the session researching. Implement, run, test, deliver. Finish within about two hours.

SHARED FORMATS (all agents use exactly these)
1. Model registry: ${REPO}/production/models/registry.json = {"schemaVersion":1,"updated":"2026-12-17","models":[ENTRY...]}. ENTRY = {
 "key": "provider.family@version" (exactly like AiModel.key; a key never changes its meaning; a new version is a new key),
 "provider": "alibaba|anthropic|bfl|bytedance|kling|google|lightricks|local-oss|...", "family": "qwen4|qwen-image|wan|happywan|flux2|qwen3-tts|latentsync|whisper|claude|...", "version": "string",
 "providerModelId": "the exact id an API or a runtime takes (e.g. wan3.0-video, qwen4-max, Wan-AI/Wan2.2-I2V-A14B)",
 "modality": "text|image|video|speech|music|lipsync|multimodal",
 "tasks": ["text.reasoning","text.screenplay","text.critic","vision.review","image.t2i","image.edit","video.t2v","video.i2v","video.r2v","video.extend","video.edit","speech.tts","speech.stt","music","lipsync","upscale"],
 "runtime": {"kind":"api|local|cli","endpoint":null,"regions":[],"local":{"tool":"comfyui|llama.cpp|ollama|python|ffmpeg","files":[{"name":"","url":"","sizeGb":null,"sha256":null}]}},
 "weights": "open|hosted_only|gated|none",
 "license": {"name":"","url":"","commercialUse":"yes|no|conditional|unknown","conditions":""},
 "pricing": [{"unit":"second|image|1M_input_tokens|1M_output_tokens|1K_chars|minute","usd":0,"tier":"","source":""}] (empty list for local),
 "limits": {"contextTokens":null,"maxOutputTokens":null,"resolutions":[],"durationSec":{"min":null,"max":null},"fps":null},
 "capabilities": {"t2v":false,"i2v":false,"r2v":false,"extend":false,"edit":false,"nativeAudio":false,"speech":false,"lipsync":false,"refImagesMax":null,"languages":[]},
 "hardware": {"minVramGb":null,"ramGb":null,"diskGb":null,"fitsThisMachine":"yes|no|offload|unknown|n/a","notes":""},
 "availability": "callable|preview|announced|not_found",
 "status": "pinned|candidate|rejected|unverified",
 "benchmark": {"runs":[],"summary":null},
 "sources": ["url"], "lastVerified": "YYYY-MM-DD", "notes": "" }
2. Production profiles: ${REPO}/production/models/profiles.json = {"schemaVersion":1,"default":"local-free","profiles":{"local-free":{TASK:[KEY,...]},"qwen-cloud":{...},"claude-first":{...}}}. Each list is an ordered fallback chain of exact registry keys. The router uses only these keys; it never substitutes another version or family silently.
3. Task contract: {"id":"project/episode/step/name","project":"rang-pepel","kind":"<task from the list above or prep|edit|mix|render|qc>","skill":"production/skills/<file>.md","needs":{"task":"<task>","profile":"local-free","model":null (or an exact key to pin)},"inputs":{"files":{},"params":{}},"outputs":["absolute or lab-relative paths"],"accept":[{"check":"exists"},{"check":"ffprobe","minDurationSec":4.5,"width":720,"height":1280},{"check":"json_schema","schema":"path"},{"check":"human","what":"..."}],"budgetUsd":0,"gpu":true,"dependsOn":["task id"]}. A file of tasks is {"schemaVersion":1,"project":"...","tasks":[...]}.
4. Journal: state directory from env DASTOVIA_PRODUCTION_STATE, default ${LAB}/state. Append-only journal.jsonl, one JSON event per line: task_started, attempt {task, provider, model key, tokensIn, tokensOut, seconds, costUsd, errorClass}, fallback {from, to, reason}, task_done {outputs with sha256}, task_failed {reason}. Status is computed by replaying the journal.
5. Paid work needs the owner's written authorization: ${REPO}/production/authorizations.json = {"schemaVersion":1,"grants":[{"provider":"alibaba","maxUsd":0,"expires":"YYYY-MM-DD","grantedBy":"founder","note":""}]}. With no grant the runner refuses any call whose price is above 0.`

const RESULT = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    done: { type: 'boolean', description: 'true only when everything in YOUR TASK exists and its checks really passed' },
    files: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
    checks: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } },
    facts: { type: 'array', items: { type: 'string' }, description: 'the most important verified facts or decisions, one line each, with source' },
    blockers: { type: 'array', items: { type: 'string' }, description: 'what only the founder can unblock (keys, money, disk, accounts)' },
    changeRequests: { type: 'array', items: { type: 'string' } },
    notDone: { type: 'array', items: { type: 'string' } },
  },
  required: ['id', 'done', 'files', 'summary', 'checks', 'facts', 'blockers', 'changeRequests', 'notDone'],
}
const FINDINGS = {
  type: 'object',
  properties: {
    findings: { type: 'array', items: { type: 'object', properties: {
      severity: { type: 'string', enum: ['critical', 'major', 'minor'] }, file: { type: 'string' }, problem: { type: 'string' }, failureScenario: { type: 'string' }, fix: { type: 'string' },
    }, required: ['severity', 'file', 'problem', 'failureScenario', 'fix'] } },
    verified: { type: 'array', items: { type: 'string' }, description: 'what you checked and found correct' },
  },
  required: ['findings', 'verified'],
}

const TASKS = [
  {
    id: 'models',
    label: 'build:models',
    owns: 'production/models/registry.json, production/models/profiles.json, docs/research/models-brief7-2026-12.md',
    task: `Verify every model brief 7 names, on official pages first (github.com/QwenLM, huggingface.co/Qwen and huggingface.co/Wan-AI model cards, docs.qwencloud.com changelog, Alibaba Cloud Model Studio docs and pricing, Anthropic docs), and build the registry.
1. Brief 7 list: Qwen4-Max, Qwen4-35B-A3B, "Qwen3.8" (find what really exists in the Qwen3.x line and name the real replacements, e.g. the small open models that fit 8 GB VRAM), Qwen-Image-3.0, Qwen-Image-3.0-Pro, official Qwen audio and speech models (Qwen3-TTS which we use, ASR, Omni), Wan 2.2 (every open variant: T2V-A14B, I2V-A14B, TI2V-5B, S2V-14B, Animate-14B), Wan 3.0 and Prime, HappyWan and HappyWan Prime. State plainly which names do not exist (the brief warns about "Qwen 2.2" and "Qwen 4.5").
2. For each: local weights or hosted only, API id and endpoint, price with unit, commercial licence, max duration, resolutions, t2v/i2v/r2v, character consistency features (reference images), audio and speech, video extension, hardware. For Qwen4-35B-A3B find the real GGUF or other quantized sizes and say exactly whether it fits this machine (8 GB VRAM + 15.6 GB RAM + 21.6 GB disk) and with which runtime and offload.
3. Also enter what production uses today (FLUX.2 klein 4B, Wan 2.2 checkpoints in the lab, Qwen3-TTS, LatentSync 1.5, MuseTalk 1.5, whisper-large-v3-turbo; find names and licences in ${LAB}/results/RECIPE.md, ${LAB}/toolkit/LICENSES.md and ${LAB}/episodes/rang-pepel/LICENSES.md), the open Qwen-Image-2512 and Qwen-Image-Edit-2511, the Claude models for the claude_cli and anthropic_api providers (claude-opus-5-5, claude-sonnet-5-5, claude-haiku-5-5), and the competitive hosted video models of models-video-image-2026-12.md (Seedance 2.5, Kling 4.0, Veo 3.1, PixVerse V7, LTX-2.5, HappyHorse 1.1) copied from that file with its sources and its date, marked as not re-verified today.
4. Write registry.json and profiles.json (local-free: only open, local, commercially usable models; qwen-cloud: Qwen4-Max for reasoning, Qwen-Image-3.0, Wan 3.0, HappyWan; claude-first: Claude then Qwen4-Max then local). Status "pinned" only for what production really uses today; everything else "candidate", "unverified" or "rejected" with the reason.
5. Write docs/research/models-brief7-2026-12.md: a short answer per question of brief 7, the table of real vs not-found names, exact hardware requirements and fit for this machine, licensing summary, prices, sources with dates. Short and plain.
In changeRequests list what W4-1 must add to the AiModel tables so the registry imports without losing data (licence name and URL, weights availability, runtime kind, hardware, pinned status).`,
  },
  {
    id: 'router',
    label: 'build:router',
    owns: 'production/dastovia_production/**, production/dp.py, production/tests/**, production/contracts/**, production/README.md, production/authorizations.json, production/models/fixtures/**',
    task: `Build the provider-independent production runner in Python 3.13, standard library only, as package production/dastovia_production with the entry script production/dp.py (python production/dp.py <command>).
- registry.py: load and validate registry.json and profiles.json (formats 1 and 2), look up exact keys, resolve a profile chain; refuses a key that is not in the registry; never swaps versions.
- hardware.py: GPU name and VRAM (nvidia-smi), RAM, free disk per drive; can_download(size_gb, keep_free_gb=12) that says no when the download would leave less than keep_free_gb; "dp.py hardware" prints it and writes the result as JSON when asked.
- providers/: claude_cli.py (the local "claude" command in headless mode, "claude -p --output-format json"; find it with shutil.which; report not installed cleanly), anthropic_api.py (Messages API, key ANTHROPIC_API_KEY), qwen_cloud.py (Qwen Cloud / Alibaba Model Studio: OpenAI-compatible chat for Qwen4-Max, and the DashScope async task API for Wan 3.0, HappyWan and Qwen-Image-3.0: submit with header X-DashScope-Async: enable, poll GET /api/v1/tasks/{id}, download result URLs which expire in 24 h; key DASHSCOPE_API_KEY, region-specific base URL from env; take the endpoints from docs/research/models-video-image-2026-12.md section on the Alibaba adapter and the official docs), local_openai.py (any local OpenAI-compatible server: llama.cpp llama-server, Ollama, LM Studio; base URL from env LOCAL_LLM_BASE_URL).
- Every provider classifies errors into: quota_or_billing (HTTP 429, 402, 403 with billing or org-not-allowed text such as "oauth_org_not_allowed", "payment is past due", "insufficient_quota", "usage limit", Claude CLI messages about usage limits), auth, unavailable (connection refused, 5xx, timeout), content_refusal, bad_request. router.py: tries the profile chain in order; falls back ONLY on quota_or_billing, unavailable and auth; never on content_refusal or bad_request; records every attempt and fallback in the journal with model key, tokens, seconds and cost computed from the registry price; checks production/authorizations.json before any priced call.
- adapters/: comfyui.py (queue a workflow JSON, poll /history, download outputs; respects ${LAB}/GPU_LOCK.txt: if the lock belongs to another owner it waits or refuses, never steals), ffmpeg.py (probe, concat, loudness), lab_scripts.py (run the existing ${LAB}/tools-series scripts with arguments, capture logs).
- contracts.py + production/contracts/task.schema.json and tasks.schema.json (format 3), validated by a small validator of your own (no jsonschema package).
- journal.py (format 4, append-only, fsync), runner.py: runs a tasks file in dependency order, skips tasks already done whose outputs still match their sha256, checks "accept" rules, stops at "human" checks and lists them, resumes after a crash or a quota stop exactly where it stopped, and writes a handoff summary (what is done, what failed, what waits) that a person or another model can read.
- cli: hardware, models (list, filter by task, show), validate (registry, profiles, every tasks file under production/), route-test (sends one tiny prompt through a profile chain; --dry-run shows the chain without calling), run <tasks.json>, status <tasks.json>, resume <tasks.json>, costs.
- production/authorizations.json with no grants (format 5).
- Tests in production/tests (unittest, run with "python -m unittest discover -s production/tests -t production" from the repo root): local stub HTTP servers flagged is_test that answer like the real APIs. Prove: fallback on 429, on 402, on 403 with "oauth_org_not_allowed"; no fallback on content refusal; no fallback to a key outside the profile; resume after a simulated crash keeps done tasks and their files; the budget gate blocks a priced call without a grant and allows it within one; no key ever appears in the journal or logs; hardware refuses a download that would leave less than 12 GB.
- Live checks allowed: dp.py hardware; dp.py validate; dp.py route-test --dry-run; and if the claude command exists, exactly one tiny call through claude_cli ("Reply with OK") to prove parsing. Nothing else live.
- production/README.md: how a person, Qwen Code or any other agent continues production with these commands when Claude is not available; how to add a key; how to add a local model; how to grant a budget.
Use production/models/fixtures/ for test registries; the real registry.json and profiles.json are written by another engineer at the same time: validate them at the end and report problems in changeRequests rather than editing them.`,
  },
  {
    id: 'skills',
    label: 'build:skills',
    owns: 'production/skills/**, production/CONTEXT.md, AGENTS.md, QWEN.md',
    task: `Turn the production knowledge that today lives in Claude workflow prompts into provider-neutral skills that Qwen4-Max, a local Qwen model, a person, or Claude can follow.
1. Read ${REPO}/.claude/workflows/dastovia-rang-pepel.js, dastovia-rang-pepel-shoot.js, dastovia-rank-series.js (if present), ${LAB}/results/RECIPE.md, ${LAB}/results/rank-playbook.md, ${REPO}/docs/series/rang-pepel/README.md and ${REPO}/docs/FOUNDER_BRIEF_4_CHARACTER_IDENTITY.md (by headings).
2. Write production/skills/README.md (index and the order of a production) and one file per step: write-episode.md (script in 5-second scenes with the hook rules), shot-list.md, casting.md (several adult candidates, scoring, selection, lock), character-references.md (the reference set brief 7 requires), still-prompt.md (the measured still recipe), shoot-shot.md (the measured Wan 2.2 recipe and its limits), voice-and-lipsync.md, score-and-mix.md, edit.md, critic.md, identity-qc.md (every defect brief 7 lists: identity drift, eye distortion, skin artifacts, wrong teeth, broken hands, clothing changes, missing accessories, lighting inconsistency, flicker, motion defects, with how to detect each and the rule "reject and regenerate only the affected shot"), reshoot.md, dub.md, model-benchmark.md. Each file: purpose, inputs, outputs (exact paths), steps, the prompt template with {placeholders}, acceptance checks, what to do on failure, which task kind and profile of production/models/profiles.json it needs (see the shared formats). Keep the real numbers of the recipe; invent none.
3. production/CONTEXT.md: the context pack (at most 250 lines) that the router puts in front of any model: what DASTOVIA and the series are, the quality bar (cinematic, photoreal, never flat or illustrative; real generated video with spoken dialogue, lip sync, strong score and dubs; never zoomed stills), the safety rules (adults only, no real likeness, licensed voices, no paid calls without a grant), where state, journal, skills and outputs live, and the resume steps.
4. Root AGENTS.md: the tool-neutral version of CLAUDE.md for any coding agent (Qwen Code, Codex, others): the resume protocol, the keep-the-record-current rule, the engineering rules, the repository map, and a pointer to CLAUDE.md as the full text. Root QWEN.md: one short page for Qwen Code that points to AGENTS.md and production/README.md. Do not edit CLAUDE.md.`,
  },
  {
    id: 'bible',
    label: 'build:bible',
    owns: 'docs/series/rang-pepel/CHARACTER_BIBLE.md, production/jobs/rang-pepel/**',
    task: `Build the Character Bible of «РАНГ: ПЕПЕЛ» to the standard of brief 7, from what exists, and prepare the jobs that make what is missing.
1. Read ${REPO}/docs/series/rang-pepel/series.json and README.md, and look at ${LAB}/episodes/rang-pepel/cast, voices, props.json, LICENSES.md and the episode scripts (read images to judge them). Read ${REPO}/docs/FOUNDER_BRIEF_4_CHARACTER_IDENTITY.md by headings.
2. Write docs/series/rang-pepel/CHARACTER_BIBLE.md. For every major character: name, age (confirm 18+; anyone shown sensually 25+), role, the identity lock text used in prompts, and each item brief 7 requires with its state (exists, with the exact path / missing): canonical face reference, front, side and three-quarter portraits, full-body reference, expression sheet, hair reference, wardrobe reference, accessories, skin and fabric details, voice identity (voice file, the TTS settings, licence), body proportions, signature visual characteristics. Then the lock rules (what may never change between shots) and a per-character QC list for identity-qc.
3. Write production/jobs/rang-pepel/character-refs.json in task-contract format 3: for every missing reference, a task with 4 candidates on the local-free profile (FLUX.2 klein through ComfyUI with the identity lock text, 9:16 or the sheet layout of ${LAB}/tools-series/sheet.py), an accept rule "human" for selection, gpu true, budgetUsd 0. They run after the series shoot; do not run them now.
4. Write production/jobs/rang-pepel/README.md: what these jobs do and the command that runs them (python production/dp.py run production/jobs/rang-pepel/character-refs.json).`,
  },
  {
    id: 'bench',
    label: 'build:bench',
    owns: 'production/benchmarks/2026-12-film/**',
    task: `Design the fair film benchmark of brief 7 so it can run the moment the series shoot frees the GPU and the founder decides on keys and budget.
1. Pick 3 test scenes from «РАНГ: ПЕПЕЛ» episodes 1 to 3 (read ${REPO}/docs/series/rang-pepel/series.json and ${LAB}/episodes/rang-pepel/e0N/script.md and shots.json): one dialogue close-up that needs lip sync, one action beat with physical contact and motion, one wide shot with two characters and the location. Fix for each: screenplay lines, character references (paths from the cast), wardrobe, location, shot list, 9:16, target duration, and the identical prompt text every pipeline gets.
2. Pipelines: A = the existing production (FLUX.2 klein + Wan 2.2 + our lip sync), B = Qwen4 planning + Qwen-Image-3.0 references + Wan 2.2 (also B-local: Qwen-Image-2512 open weights instead of 3.0, only if it fits this machine; say whether it does), C = Qwen4 + Qwen-Image-3.0 + Wan 3.0, D = Qwen4 + Qwen-Image-3.0 + HappyWan or HappyWan Prime. Same inputs everywhere. At least 3 takes per scene per pipeline; never judge one generation.
3. Metrics, each with how it is measured: character consistency (face embedding similarity to the canonical reference; find what ${LAB}/tools-series/judge.py and ${LAB}/models-series/cv offer), facial realism, attractiveness and memorability of the adult characters (blind rating by 3 judges, 1 to 5), micro-details, clothing consistency, motion, camera, lighting, visual artifacts (the identity-qc defects), audio and lip sync (syncnet_score.py / synccheck.py), generation time, cost per usable clip (cost of all takes divided by accepted takes), commercial licensing. Blind scoring: files renamed so judges do not see the pipeline.
4. Write README.md (the plan, fairness rules, what is runnable now and what waits for a key, a GPU or money), scenes.json, contracts.json (task-contract format 3: one task per pipeline x scene x take; hosted tasks carry budgetUsd and need a grant), rubric.md, score_sheet.csv (empty template), and cost.md: the exact cost estimate of pipelines B, C and D in USD at 720p and at 1080p from the registry prices in docs/research/models-video-image-2026-12.md (each price with its source), plus the time estimate of A and B-local on this GPU from ${LAB}/results/RECIPE.md. Do not run anything on the GPU.`,
  },
]

const ownsLine = (t) => `YOUR OWNED PATHS (write only here): ${t.owns}.`

const built = await parallel(TASKS.map((t) => () => agent(`${CTX}

${ownsLine(t)}
YOUR TASK (${t.id}):
${t.task}

Return the report in the schema: files you wrote, the checks you ran with their real output, facts, blockers for the founder, changeRequests and what is not done.`, { label: t.label, phase: 'Build', schema: RESULT }).catch((e) => ({ id: t.id, done: false, files: [], summary: 'agent failed: ' + e.message, checks: [], facts: [], blockers: [], changeRequests: [], notDone: [t.task.slice(0, 200)] }))))

const reports = built.map((r, i) => r || { id: TASKS[i].id, done: false, files: [], summary: 'no result', checks: [], facts: [], blockers: [], changeRequests: [], notDone: [] })

const [codeReview, factReview] = await parallel([
  () => agent(`${CTX}

YOUR TASK: adversarial review of the production runner. Read production/dastovia_production/**, production/dp.py, production/tests/**, production/contracts/**, production/README.md. Run the tests ("python -m unittest discover -s production/tests -t production" from the repo root) and "python production/dp.py validate". Hunt for: a fallback that can switch to an unpinned model or version; a fallback on a content refusal; a priced call that can pass without a grant; a key that can reach the journal, a log, an exception text or stdout; resume that re-runs finished tasks or loses outputs; a journal that can be corrupted by a crash mid-write; the ComfyUI adapter stealing the GPU lock; error classification that misses the real quota and billing messages (HTTP 429/402, 403 "oauth_org_not_allowed", "payment is past due", Claude CLI usage-limit text); Windows path and encoding bugs (cp1251 consoles); anything faked. Do not edit files. Report each finding with a concrete failure scenario and the fix.

REPORTS OF THE BUILDERS: ${JSON.stringify(reports.filter((r) => r.id === 'router'))}`, { label: 'review:code', phase: 'Review', schema: FINDINGS }).catch(() => null),
  () => agent(`${CTX}

YOUR TASK: adversarial review of facts and fairness. Read production/models/registry.json, production/models/profiles.json, docs/research/models-brief7-2026-12.md, production/skills/**, production/CONTEXT.md, AGENTS.md, QWEN.md, docs/series/rang-pepel/CHARACTER_BIBLE.md, production/jobs/rang-pepel/**, production/benchmarks/2026-12-film/**.
- Re-check at least 12 registry facts on the official pages (weights, licence, price, duration, resolution, availability, especially Qwen4-35B-A3B, Qwen-Image-3.0, Wan 3.0, HappyWan). Any fact without a source, or with a source that does not say it, is a finding.
- profiles.json: local-free must hold only open, local, commercially usable models; no chain may mix versions silently.
- Skills: compare the numbers with ${LAB}/results/RECIPE.md; anything invented or contradicting the recipe is a finding. CONTEXT.md and AGENTS.md must not contradict CLAUDE.md.
- Character Bible: every character an adult as stated in series.json; paths really exist (check them); no real-person likeness.
- Benchmark: the same inputs for every pipeline, at least 3 takes, blind scoring, costs computed from sourced prices (recompute them), nothing runnable without a grant that costs money.
Do not edit files.

REPORTS OF THE BUILDERS: ${JSON.stringify(reports.filter((r) => r.id !== 'router'))}`, { label: 'review:facts', phase: 'Review', schema: FINDINGS }).catch(() => null),
])

const findings = [...((codeReview && codeReview.findings) || []), ...((factReview && factReview.findings) || [])]

const fix = await agent(`${CTX}

YOUR OWNED PATHS: everything the builders wrote: production/**, docs/research/models-brief7-2026-12.md, docs/series/rang-pepel/CHARACTER_BIBLE.md, AGENTS.md, QWEN.md.
YOUR TASK: apply the review findings below (all critical and major ones, the minor ones when they are cheap), finish anything a builder left undone if it is within the brief, then prove the whole result:
1. python -m unittest discover -s production/tests -t production (from the repo root) passes.
2. python production/dp.py validate passes for registry.json, profiles.json and every tasks file under production/.
3. python production/dp.py hardware, python production/dp.py models --task video.i2v and python production/dp.py route-test --dry-run --profile local-free --task text.reasoning print sensible output.
4. Every path the Character Bible names exists.
Then write production/STATUS.md: what is delivered for each item of brief 7's FINAL REQUIREMENT (working Qwen4 integration, video adapters, Character Bible, skills, router, resumable workflows, comparison report, hardware requirements, costs, licensing, blockers), each marked done / built and awaiting a key / waits for the GPU / waits for the founder, with the evidence. Be exact: the comparison report itself does not exist until the benchmark has run.

BUILDER REPORTS: ${JSON.stringify(reports)}
FINDINGS: ${JSON.stringify(findings)}`, { label: 'fix', phase: 'Fix', schema: RESULT }).catch((e) => ({ id: 'fix', done: false, summary: 'fix failed: ' + e.message }))

return { reports, findings: findings.length, codeReview: codeReview && codeReview.verified, factReview: factReview && factReview.verified, fix }
