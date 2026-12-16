export const meta = {
  name: 'vyora-media-lab',
  description: 'VYORA media lab in three stages (args.stage = kit | tests | build): cinematic kit and character identity tests; real tests of the video tools; reports, Video Agent, Character Engine and audit',
  phases: [
    { title: 'Cinematic kit', detail: 'GPU: ComfyUI stack, original adult cast, photoreal stills, reference sheets, image-to-video clips' },
    { title: 'Character tests', detail: 'GPU: identity-consistency methods measured with commercial-safe face similarity' },
    { title: 'Video tests', detail: 'isolated installs and real renders on the cinematic kit' },
    { title: 'Report', detail: 'docs/video/* and docs/characters/*' },
    { title: 'Build', detail: 'Video Agent (engine + CLI + MCP) and Character Engine service' },
    { title: 'Audit', detail: 'every claim checked against files on disk' },
  ],
}

// Verification of the 9 named repos and the 7 research areas finished in session 1; stages exchange data through files in the lab folder.
const STAGE = (args && args.stage) || 'kit'
const REPO = (args && args.repo) || 'C:/project/vyora'
const LAB = 'C:/project/vyora-lab'
const KIT = 'C:/project/vyora-lab/kit-cinematic'
const COMFY = 'C:/project/vyora-lab/comfyui'
const PY = 'C:/project/vyora-lab/tools/.venv/Scripts/python.exe'

const CTX = `You work in the VYORA media lab. VYORA is an AI-powered vertical short-drama platform (repo ${REPO}, a git worktree; it is the only VYORA checkout you may write to; no git commands that change state). Founder briefs that drive THIS work: docs/FOUNDER_BRIEF_2_VIDEO_TOOLS.md (Russian: verify and really run open-source video tools, then build the VYORA Video Agent) and docs/FOUNDER_BRIEF_4_CHARACTER_IDENTITY.md (beautiful cinematic ORIGINAL adult characters with a persistent identity lock and consistency QC), plus docs/FOUNDER_BRIEF_5_QUALITY_BRANDING_MARKETING.md for the quality pipeline. The research and verification phase is COMPLETE: its notes are ${LAB}/results/research-*.md and ${LAB}/results/*.verify.md. Read the sections you need (grep the headings first); never redo that research. Read the parts that matter for your task. Today is 2026-12-16.
FOUNDER QUALITY BAR: everything must look CINEMATIC and PHOTOREAL, like a premium vertical drama: film lighting, shallow depth of field, color grading, real skin texture, motivated camera moves. The founder explicitly rejected flat or illustrative graphics. Judge every output against this bar and say honestly when it falls short.
MACHINE: Windows 11, NVIDIA RTX 4070 Laptop GPU with 8 GB VRAM (driver 592), 16 GB RAM, i7-13650HX, about 65 GB free disk. No Docker and no WSL distro. Node 24 + npm, Python 3.13 with uv ("python -m uv"; it can fetch other Pythons, e.g. "python -m uv venv --python 3.12 .venv"), git, and a full FFmpeg/ffprobe on PATH. Bash tool = Git Bash; use forward slashes.
LAB LAYOUT: ${LAB}/repos/<key> (clones), ${LAB}/outputs/<key>/ (renders, logs, metrics), ${LAB}/results/<key>.md (raw notes), ${COMFY} (THE single shared ComfyUI install for all GPU image/video models, to save disk; GPU agents add models and custom nodes there), ${KIT} (the cinematic standard kit, built by the kit agent). ${LAB}/testkit is an OLD synthetic smoke-test kit: only for checking that a pipeline runs, never for quality judgements.
SHARED TOOLS: run heavy commands through "${PY} ${LAB}/tools/measure.py <outputs/key/metrics-NAME.json> -- <command...>" (wall time, peak RAM, peak VRAM). Validate EVERY produced video with "${PY} ${LAB}/tools/probe.py <video.mp4> <outputs/key/NAME.probe.json>" (streams, resolution, fps, duration, black, silence, loudness, 3 extracted frames). LOOK at the frames and images with the Read tool and judge them.
MEMORY: only 1-3 GB of RAM is free when the founder's own apps (Android Studio, Chrome) are open. Never close or kill the founder's apps. Check free memory before a model run, prefer fp8 / int8 / GGUF weights, use --lowvram and --cache-none style options, run one model at a time, and if a run fails for lack of memory, record it as a fact and drop to a smaller setting.
SAFETY RULES (mandatory):
- Clone with "git clone --depth 50"; read the install surface (scripts, setup files, requirements, install .bat/.sh) before installing. Don't install anything that looks suspicious; report why.
- Install only into isolated envs (a uv venv in the project folder, local node_modules with --ignore-scripts first). Nothing global, no admin, never expose VYORA secrets.
- Model weights only from the official repo or organisation of the model authors, or the official ComfyUI-org repackaged weights (e.g. Comfy-Org on Hugging Face). Record each weight's LICENSE and size. Never sign up, never enter API keys, never use paid APIs or credits; record "requires paid API/account: X" instead.
- Disk: the whole lab stays under 50 GB. Check "df -h /c" before downloads >2 GB. Prefer quantized (fp8/GGUF) weights that fit 8 GB VRAM. Delete envs and weights of rejected tools after documenting them.
- Only agents in the GPU phases run CUDA workloads (the workflow serializes them). Soft limit ~45 min per generation run.
CONTENT RULES for people in generated images and video: every character is an ORIGINAL fictional ADULT who is unambiguously 25 or older (state the age in the prompt, give adult facial features, use no youthful descriptors). Wardrobe is tasteful and fully clothed (elegant, glamorous or fashion styling is fine; no nudity, no sexual content). Never use celebrity, real-person or existing-character names, and nothing that imitates a real person's likeness. Use negative prompts against minors and deformities.
HONESTY: never invent results. Every claim that something works must point to files in outputs/<key>/ (images/MP4 + probe/metrics json). Record exact commands, versions, errors and timings. Report impossible tests with the concrete reason.
FREEDOM CLASSES: A = fully free and local; B = free software needing strong hardware (local AI/GPU); C = free tier with limits; D = paid. Never call B/C/D fully free. Always separate the CODE license from the WEIGHTS license.\nRESUME RULE (saves tokens on reruns): before working, check whether YOUR assigned output files already exist and are complete (not truncated, and they cover the whole task). If they do, do NOT redo the work: read them and return the structured result from them. If they're partial, finish only what is missing.`


const SUMMARY = { type: 'object', properties: { files: { type: 'array', items: { type: 'string' } }, summary: { type: 'string' }, issues: { type: 'array', items: { type: 'string' } } }, required: ['files', 'summary', 'issues'] }
const TEST = {
  type: 'object',
  properties: {
    key: { type: 'string' }, installed: { type: 'boolean' }, ran: { type: 'boolean' }, installCommands: { type: 'string' }, runCommands: { type: 'string' },
    outputs: { type: 'array', items: { type: 'string' } }, probeSummary: { type: 'string' },
    featuresVerified: { type: 'array', items: { type: 'string' } }, featuresFailedOrMissing: { type: 'array', items: { type: 'string' } },
    cinematicQuality: { type: 'string', description: 'honest judgement against the founder bar, from looking at frames' },
    performance: { type: 'string' }, costPerVideo: { type: 'string' }, freedomClass: { type: 'string', enum: ['A', 'B', 'C', 'D', 'n/a'] },
    defects: { type: 'string' }, verdict: { type: 'string', enum: ['integrate', 'use-as-reference', 'optional-paid', 'reject'] }, notesFile: { type: 'string' },
  },
  required: ['key', 'installed', 'ran', 'installCommands', 'runCommands', 'outputs', 'probeSummary', 'featuresVerified', 'featuresFailedOrMissing', 'cinematicQuality', 'performance', 'costPerVideo', 'freedomClass', 'defects', 'verdict', 'notesFile'],
}
const PLAN = {
  type: 'object',
  properties: {
    tests: { type: 'array', items: { type: 'object', properties: {
      key: { type: 'string' }, url: { type: 'string' }, role: { type: 'string' }, whatToTest: { type: 'string' }, needsGpu: { type: 'boolean' },
    }, required: ['key', 'url', 'role', 'whatToTest', 'needsGpu'] } },
    rationale: { type: 'string' },
  },
  required: ['tests', 'rationale'],
}
const KIT_RESULT = {
  type: 'object',
  properties: {
    ready: { type: 'boolean' }, comfyuiUrl: { type: 'string', description: 'how to start it and its local URL' },
    imageModel: { type: 'string' }, videoModel: { type: 'string' }, licenses: { type: 'string' },
    characters: { type: 'array', items: { type: 'string' }, description: 'character ids with folder paths' },
    kitFiles: { type: 'array', items: { type: 'string' } },
    quality: { type: 'string' }, performance: { type: 'string' }, problems: { type: 'string' },
  },
  required: ['ready', 'comfyuiUrl', 'imageModel', 'videoModel', 'licenses', 'characters', 'kitFiles', 'quality', 'performance', 'problems'],
}
const CHAR_TEST = {
  type: 'object',
  properties: {
    method: { type: 'string' }, ran: { type: 'boolean' }, license: { type: 'string' }, commercialUse: { type: 'string' },
    scenes: { type: 'integer' }, meanSimilarity: { type: 'string' }, minSimilarity: { type: 'string' },
    perCharacter: { type: 'string' }, deviations: { type: 'string' }, visualQuality: { type: 'string' },
    performance: { type: 'string' }, outputs: { type: 'array', items: { type: 'string' } }, verdict: { type: 'string' },
  },
  required: ['method', 'ran', 'license', 'commercialUse', 'scenes', 'meanSimilarity', 'minSimilarity', 'perCharacter', 'deviations', 'visualQuality', 'performance', 'outputs', 'verdict'],
}

function makeLimiter(n) {
  let active = 0
  const q = []
  const next = () => {
    if (active >= n || !q.length) return
    active++
    const { fn, res, rej } = q.shift()
    fn().then(res, rej).finally(() => { active--; next() })
  }
  return (fn) => new Promise((res, rej) => { q.push({ fn, res, rej }); next() })
}
const cpuLimit = makeLimiter(2)
const gpuLimit = makeLimiter(1)

// ================= Stage 1: cinematic kit, then character identity tests (GPU, one at a time) =================
if (STAGE === 'kit') {
  phase('Cinematic kit')
  const kit = await agent(`${CTX}\n\nYOUR TASK (GPU): Build the CINEMATIC STANDARD KIT at ${KIT} and the shared local generation stack. Read first: ${LAB}/results/research-ai-video-generation.md (sections 5-7), research-character-design.md (A9-A13), research-character-identity-tech.md (section 7), research-audio.md (section 1), research-engines-photo-to-video.md (section 2.2).\n
1) STACK: ComfyUI is already cloned at ${COMFY} with a uv venv and CUDA PyTorch, and ${KIT}/scripts/download_weights.sh has been downloading the chosen weights (log: ${LAB}/outputs/kit/download.log): Z-Image-Turbo int8, FLUX.2 klein 4B fp8, the Wan 2.2 TI2V-5B set. Verify what is complete, finish what is missing, install only the custom nodes you need after reviewing them. Pick the photoreal IMAGE model and the IMAGE-TO-VIDEO model that give the most cinematic result in 8 GB VRAM and 16 GB RAM, with weights whose license permits commercial use of outputs. Candidates: FLUX.1-schnell (Apache-2.0) GGUF, an SDXL photoreal model under CreativeML OpenRAIL++-M, Z-Image-Turbo (check), Wan 2.2 TI2V-5B / Wan 2.1 (Apache-2.0) GGUF, LTX-Video distilled (check its license). Record every license. Run ComfyUI headless (e.g. "python main.py --listen 127.0.0.1 --port 8188 --lowvram" in the background) and drive it through its HTTP API (/prompt, /history, /view) with workflow JSON files saved to ${KIT}/workflows/. Stop the server when done (later GPU agents restart it). Write ${KIT}/STACK.md with the exact start commands.
2) TEST SERIES + CAST (original, adults): invent a short romance-mystery vertical drama (title, logline, 4 adult characters per brief 4: a female lead (about 27-30), a male lead (about 30-34), two supporting adults (one about 26-30, one about 45-55)), each with a profile.json using the character-design research (name, age, role, personality, facial structure, eyes, hair, skin, distinctive details, body proportions, height, wardrobe, voice identity). Female and male leads must be strikingly attractive, charismatic and distinct from each other (no "same face" problem). Follow the CONTENT RULES.
3) CANONICAL REFERENCE SHEETS: for each character, generate several candidates, pick the best (LOOK at them), then make a reference set in ${KIT}/characters/<id>/: front portrait, three-quarter, side profile, full body, 3 expressions, neutral-lighting portrait. Use the most identity-consistent technique available to you now (e.g. a fixed seed plus a detailed identity prompt, or a commercial-safe reference adapter). Record how consistent the set looks; the dedicated character-test phase measures it properly later.
4) KIT CONTENT for the video tests (same structure as the old kit so tools can swap it in): photos/photo_1..5.jpg = 5 cinematic 1080x1920 scene stills featuring the cast (city night, rain, luxury interior, sunset rooftop, close-up emotional moment); clips/ = 3 image-to-video clips generated from stills (clip_1 vertical about 5 s, clip_2 LANDSCAPE 16:9 to test vertical reframing, clip_3 another vertical shot, ideally a different fps). If local i2v can't reach acceptable quality in 8 GB, still produce the best clips you can, explain the limits, and add a cinematic camera move made with FFmpeg over a still, labeled as such. Also: script.txt (a 35-40 s trailer VO script for the test series), audio/music.wav (keep or improve the synthetic 120 BPM bed from ${LAB}/testkit/audio/music.wav; no unlicensed music), audio/voiceover.wav (local TTS if you can set one up quickly with a commercial-safe license, else copy the SAPI approach from ${LAB}/testkit and say so), subtitles.srt timed to the VO, README.md (what everything is, its licenses, how it was generated, and the cast list).
Deliver in this order, so a partial result is still useful: stack, cast, five photos, reference sheets, clips, audio. Write ${KIT}/README.md after the photos and update it as you go.
LOOK at every still and frame. Regenerate anything that is ugly, uncanny, deformed or not cinematic. Time-box to about 3 hours and log timings with measure.py into ${LAB}/outputs/kit/. Return the structured result.`,
    { label: 'kit:cinematic', phase: 'Cinematic kit', schema: KIT_RESULT })
  if (!kit || !kit.ready) { log('Kit not ready; character tests skipped'); return { kit } }

  phase('Character tests')
  const plan = await agent(`${CTX}\n\nYOUR TASK: Plan the character identity-consistency test matrix (no GPU work yourself). Kit result: ${JSON.stringify(kit)}\nRead ${LAB}/results/research-character-identity-tech.md (sections 5, 7a, 8). Choose 2-4 METHODS to compare on this machine: a prompt+seed baseline, plus the most promising commercial-safe ones (FLUX.2 klein multi-reference; a per-character LoRA or a reference-to-video method only if disk and memory allow). Define the scene matrix (at least 6 scenes per main character varying camera angle, expression, clothing, lighting, location and emotion, plus 2 two-character scenes) and the measurement protocol: OpenCV YuNet + SFace cosine against the canonical front and three-quarter references, calibrated on same-person and different-person pairs of our own cast, DINOv2 for outfit continuity, plus visual review notes. The first method's test agent builds the shared QC harness in ${LAB}/tools/identity-qc/ for the others. Return each method with a "name" and an exact "instructions" string.`,
    { label: 'char:plan', phase: 'Character tests', schema: { type: 'object', properties: { methods: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, instructions: { type: 'string' } }, required: ['name', 'instructions'] } }, protocol: { type: 'string' } }, required: ['methods', 'protocol'] } })
  const results = []
  for (const m of (plan && plan.methods) || []) {
    const key = m.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()
    results.push(await agent(`${CTX}\n\nYOUR TASK (GPU): Character identity-consistency test, method "${m.name}". Instructions: ${m.instructions}\nShared protocol: ${plan.protocol}\nUse the shared ComfyUI at ${COMFY} (start it per ${KIT}/STACK.md and stop it when done) and the canonical cast in ${KIT}/characters/. Put the outputs in ${LAB}/outputs/char-${key}/, including similarity.csv (scene, character, reference, cosine, pass/fail) and a RESULT.md. LOOK at the images. Report honestly, including failures. Time-box to about 60 minutes of GPU.`,
      { label: `char:${key}`, phase: 'Character tests', schema: CHAR_TEST }))
  }
  return { kit, plan, results }
}

// ================= Stage 2: real tests of the named repos and the best alternatives =================
const testPrompt = (key, url, brief) => `${CTX}\n\nYOUR TASK: Install and REALLY test "${key}" (${url}) in isolation, then run the STANDARD TEST TASK on the cinematic kit ${KIT} (read ${KIT}/README.md): a 30-45 s vertical 1080x1920 promo for the test series with music, voice-over, subtitles, transitions and dynamic, cinematic cutting, delivered as the final MP4. Use whatever parts of that the tool can do, and record what it could not do.\n${brief}\nSteps: clone into ${LAB}/repos/${key} if needed; review the install surface; install in isolation; run its main functions; render real MP4(s) into ${LAB}/outputs/${key}/ via measure.py; probe each with probe.py; LOOK at the frames (cinematic quality, subtitle readability, watermarks); record time, RAM, VRAM and real cost per video. If install or run fails, make up to about 3 reasonable fix attempts, then report the exact failure. GPU models go through the shared ComfyUI at ${COMFY}. Write notes to ${LAB}/results/${key}.md (that file is the hand-off to the report stage).`
if (STAGE === 'tests') {
  phase('Video tests')
  const NAMED = [
    ['makemyclip-editor', 'https://github.com/MakeMyClip/editor'],
    ['ffmontage', 'https://github.com/IsselSaizo/FFMontage'],
    ['vikado', 'https://github.com/koneb71/vikado'],
    ['video-use', 'https://github.com/xmllist/video-use'],
    ['autoshorts', 'https://github.com/shubhxtech/AutoShorts'],
    ['ai-video-production-editor', 'https://github.com/LudwigKienle/ai-video-production-editor'],
    ['openvideo-studio', 'https://github.com/melayyoub/openvideo-studio'],
    ['caprocket', 'https://github.com/medhachim/CapRocket'],
    ['prathameshp107-video-editing', 'https://github.com/prathameshp107/video-editing'],
  ]
  const namedP = parallel(NAMED.map(([key, url]) => () => cpuLimit(() => agent(testPrompt(key, url, `Static verification is in ${LAB}/results/${key}.verify.md: read it first and follow its test plan and its warnings. The founder asked that every named project be installed and launched, so run at least the part that is safe to run; if the notes forbid running something (unsigned binaries, unlicensed code beyond private evaluation), respect that and write the reason instead of a result.`), { label: `test:${key}`, phase: 'Video tests', schema: TEST }))))
  const altP = agent(`${CTX}\n\nYOUR TASK: You are the lab lead. From ${LAB}/results/research-*.md pick 7-9 tools to REALLY test on the cinematic kit, so every VYORA video role has at least one strong free candidate tested: render engine with cinematic finishing, automatic editing (silence removal, scene detection, reframing), photo-to-video, STT and subtitles, local TTS, music, subtitle translation, a visual timeline editor, a Claude Code control path (MCP/CLI), and lip-sync if it fits. At most 3 GPU tests. Follow the "testPriority 1" lists and test plans in the notes. Skip the 9 founder-named repos. Prefer permissive code AND weights licences.`,
    { label: 'plan:video-tests', phase: 'Video tests', schema: PLAN })
    .then((plan) => parallel(((plan && plan.tests) || []).map((t) => () => (t.needsGpu ? gpuLimit : cpuLimit)(() =>
      agent(testPrompt(t.key, t.url, `Role: ${t.role}. What to test: ${t.whatToTest}`), { label: `test:${t.key}`, phase: 'Video tests', schema: TEST })))).then((results) => ({ plan, results })))
  const [named, alt] = await Promise.all([namedP, altP])
  return { named, alt }
}

// ================= Stage 3: reports, build, audit =================
phase('Report')
const [videoReport, charReport] = await parallel([
  () => agent(`${CTX}\n\nYOUR TASK: Write the founder's five required documents in ${REPO}/docs/video/: VERIFIED_VIDEO_REPOSITORIES.md, VIDEO_TOOLS_TEST_RESULTS.md, VIDEO_TOOLS_LICENSE_AUDIT.md, VIDEO_STUDIO_INTEGRATION_PLAN.md, VIDEO_STUDIO_IMPLEMENTATION_STATUS.md. Write them in English, each with a Russian summary ("Кратко") at the top. VERIFIED_VIDEO_REPOSITORIES.md gets the founder's table "Project | Really runs | Core features verified | Freedom class | License | Commercial use | Recommendation" for the 9 named repos AND every tested alternative, then per project: GitHub link, last activity, install/run commands, test result, defects, hardware, cost. TEST_RESULTS describes the cinematic kit and, per tool: the MP4 produced, probe facts, cinematic quality, audio sync, subtitle readability, speed, RAM/VRAM, watermarks, cost per video; list impossible tests with their reasons. LICENSE_AUDIT covers code / weights / fonts / music / voices separately, plus GPL/AGPL isolation (separate process or service, never linked into closed modules) and a safe-to-embed / separate-service-only / not-for-commercial-use verdict per tool. INTEGRATION_PLAN gives the best tool per role (editing engine, visual editor, AI video generation, subtitles, voice, automatic editing, Claude Code control), the architecture for ONE VYORA UI (worker queue, render service, timeline schema, Studio web editor, admin model registry, free local tools by default, paid providers as optional adapters) and the Video Agent 10-step loop. IMPLEMENTATION_STATUS: nothing integrated yet; the next step builds the engine. Use only the results below and the files under ${LAB}/results and ${LAB}/outputs; invent nothing.`, { label: 'report:video', phase: 'Report', schema: SUMMARY }),
  () => agent(`${CTX}\n\nYOUR TASK: Write ${REPO}/docs/characters/: CHARACTER_IDENTITY_SYSTEM.md (the design of the persistent Character Identity System and Character Bible for VYORA Studio: profile schema, reference library spec, versioning, approve/reject/regenerate/lock, continuity state per episode/scene, prompt assembly from identity + scene, consistency checks with thresholds, the QC stage with human review, auto-regeneration on defects, voice identity, provider capability mapping, and integration with the backend AI gateway, studio pipeline and Character Library UI), CHARACTER_CONSISTENCY_TEST_RESULTS.md (the acceptance test: cast, scenes, methods, similarity numbers per character and scene, deviations, visual review, what passed and what failed, honest limits; cite output paths) and CHARACTER_DESIGN_GUIDE.md (beauty and cinematic styling guidance, prompt patterns, lighting and lens recipes, QC checklist, adult-only and age-safety rules, the no-real-person-likeness rule). Each starts with a Russian summary ("Кратко"). Use only the files under ${LAB} (kit README, outputs/char-*/RESULT.md and similarity.csv); invent nothing.`, { label: 'report:characters', phase: 'Report', schema: SUMMARY }),
])
phase('Build')
const [buildVideo, buildChar] = await parallel([
  () => agent(`${CTX}\n\nYOUR TASK: Implement the first real VYORA Video Agent in the VYORA repo (${REPO}), following docs/video/VIDEO_STUDIO_INTEGRATION_PLAN.md and VIDEO_TOOLS_TEST_RESULTS.md (read them first). You OWN exactly: packages/video-engine/**, tools/video-agent/**, and .mcp.json at the repo root. The root workspaces already include packages/*; install new dependencies with "npm install -w @vyora/video-engine <pkg>" only when no other install is running. Touch nothing else; other agents are building the rest in parallel.
(a) @vyora/video-engine (TypeScript strict, CommonJS build): zod timeline schema (video/image/title/subtitle/audio voice+music+sfx tracks, in/out, transitions, camera moves, text styles from the VYORA brand tokens in packages/design-tokens if present, 1080x1920 default + presets); asset analyzer (ffprobe, scene and silence detection); a rule-based CINEMATIC edit planner (beat-aligned cuts on the music, a duration target, every asset used, smart vertical reframing of landscape clips, an end card); an FFmpeg renderer with a cinematic look (a color grade via an open-licensed or self-authored LUT/curves, subtle film grain, motivated push-ins, tasteful transitions, burned-in brand-style subtitles plus sidecar .srt/.vtt, loudness about -14 LUFS with voice ducking over music); a verifier with an automatic fix-and-re-render loop; local-tool adapters chosen in the plan (TTS, faster-whisper, ComfyUI client for generation), with paid providers only as typed "awaiting configuration" adapters. Unit tests.
(b) tools/video-agent: the CLI "vyora-video" (analyze, plan, render, verify, auto) and an MCP server (stdio, @modelcontextprotocol/sdk) exposing those as tools so Claude Code can drive editing; register it in .mcp.json; a README with exact setup.
(c) PROVE IT: run "vyora-video auto" on ${KIT} into ${LAB}/outputs/vyora-video-agent/: a 30-45 s 1080x1920 cinematic promo with music, voice-over, subtitles, transitions and dynamic cuts. Probe it, LOOK at the frames, iterate until it meets the founder's cinematic bar as well as possible, and log timings with measure.py.
Then update docs/video/VIDEO_STUDIO_IMPLEMENTATION_STATUS.md with what works (with evidence paths) and what is pending.`, { label: 'build:video-agent', phase: 'Build', schema: SUMMARY }),
  () => agent(`${CTX}\n\nYOUR TASK: Implement the first real VYORA Character Engine service in the VYORA repo (${REPO}), following docs/characters/CHARACTER_IDENTITY_SYSTEM.md and the test results. You OWN exactly services/character-engine/**. Touch nothing else.
Build a Python service (uv-managed, pinned deps, FastAPI) that the NestJS backend will call as a worker. Endpoints: create/update a character identity profile (JSON schema mirrored in docs), generate appearance concepts, build the canonical reference sheet, generate a scene image with identity conditioning (the method chosen from the tests, driven through the local ComfyUI HTTP API at a configurable URL, using workflow templates you store in the service), check identity consistency (OpenCV YuNet + SFace similarity vs canonical refs with thresholds; outfit continuity via an embedding if chosen), and QC flags (detections for faces/hands/eyes where feasible, plus a human-review-required flag). Paid providers (Kling/Runway/Veo/etc. reference features) appear as typed adapters marked "awaiting configuration". Include pytest tests (unit tests with fixtures; one integration test that runs only when ComfyUI is reachable), a README with setup/run, and an OpenAPI export.
PROVE IT: with ComfyUI running, generate 2 new scenes for the female lead and 2 for the male lead through the service API, run the consistency check, and save the outputs and the check JSON to ${LAB}/outputs/character-engine/. LOOK at them.`, { label: 'build:character-engine', phase: 'Build', schema: SUMMARY }),
])
phase('Audit')
const audit = await agent(`${CTX}\n\nYOUR TASK: Adversarially audit the lab's claims. Read ${REPO}/docs/video/*.md and docs/characters/*.md. For EVERY claim that a tool ran, rendered, passed or scored a similarity: confirm the referenced files exist under ${LAB}/outputs and that the numbers match. Re-run probe.py on a sample of videos and on the Video Agent output; re-run the similarity script on a sample. Check the license claims of every tool recommended for integration (open the LICENSE file / model card). Run the video-engine unit tests, "vyora-video verify", and the character-engine pytest suite. Fix factual errors directly in the docs, and list each correction under "Audit corrections" at the end of VIDEO_TOOLS_TEST_RESULTS.md and CHARACTER_CONSISTENCY_TEST_RESULTS.md.`, { label: 'audit', phase: 'Audit', schema: SUMMARY })
return { videoReport, charReport, buildVideo, buildChar, audit }
