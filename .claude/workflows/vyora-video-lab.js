export const meta = {
  name: 'vyora-video-lab',
  description: 'VYORA video tools lab: verify 9 named repos + find alternatives, install & run real tests on a standard kit, license audit, build the VYORA Video Agent, adversarial check of claims',
  phases: [
    { title: 'Verify', detail: 'static verification of the 9 named repos (source, activity, issues, license, paid deps)' },
    { title: 'Alternatives', detail: '5 research areas: auto-editing, photo-to-video/programmatic engines, local AI video gen, audio, editors + Claude Code control' },
    { title: 'Test', detail: 'isolated install + real render on the standard test kit; CPU<=3 concurrent, GPU strictly 1' },
    { title: 'Report', detail: 'docs/video/*.md (5 required documents)' },
    { title: 'Build', detail: 'VYORA Video Agent: @vyora/video-engine + CLI + MCP server, real 1080x1920 promo' },
    { title: 'Audit', detail: 'adversarial check of every claim against files on disk' },
  ],
}

const LAB = 'C:/project/vyora-lab'
const PY = 'C:/project/vyora-lab/tools/.venv/Scripts/python.exe'
const CTX = `You work in the VYORA video tools lab. VYORA is an AI-powered vertical short-drama platform (repo C:/project/vyora; its founder brief for THIS work is docs/FOUNDER_BRIEF_2_VIDEO_TOOLS.md, in Russian: read it). Today is 2026-12-16.
MACHINE: Windows 11, NVIDIA RTX 4070 Laptop GPU with 8 GB VRAM (driver 592), 16 GB RAM, i7-13650HX. No Docker and no WSL distro. Node 24 + npm, Python 3.13 with uv ("python -m uv"; it can fetch other Pythons, e.g. "python -m uv venv --python 3.11 .venv"), git, and a full FFmpeg/ffprobe build on PATH. Bash tool = Git Bash; use forward slashes.
LAB LAYOUT: ${LAB}/testkit (the standard inputs, READ-ONLY: 5 photos 1080x1920, 3 clips: 1080x1920 30fps with audio / 1920x1080 landscape / 720x1280 25fps silent, script.txt, audio/music.wav 40 s, audio/voiceover_sapi.wav, subtitles.srt; read testkit/README.md), ${LAB}/repos/<key> (clones), ${LAB}/outputs/<key>/ (your renders, logs, metrics), ${LAB}/results/<key>.md (your raw notes).
SHARED TOOLS (use them, so numbers are comparable): run any heavy command through "${PY} ${LAB}/tools/measure.py <outputs/key/metrics-NAME.json> -- <command...>" (it records wall time, peak RAM and peak VRAM). Validate EVERY produced video with "${PY} ${LAB}/tools/probe.py <video.mp4> <outputs/key/NAME.probe.json>" (it records streams, resolution, fps, duration, black segments, silence, loudness, and extracts 3 frames as PNGs). Then LOOK at the extracted PNG frames with the Read tool to judge visual quality, subtitle readability and watermarks.
THE STANDARD TEST TASK: from the test kit, produce a 30-45 s vertical promo MP4, 1080x1920 if the tool supports it, with music, a voice-over, subtitles, transitions and dynamic cutting. Use as much of this as the tool can do. Record which parts the tool did and which it could not do.
SAFETY RULES (mandatory):
- Clone with "git clone --depth 50 <url> ${LAB}/repos/<key>" and no recursive submodules unless needed and inspected.
- BEFORE installing, read the install surface: package.json scripts (pre/postinstall), setup.py/pyproject, requirements, install scripts. Look for downloads from unofficial hosts, obfuscated code, access to credentials/env/browser data, or curl|sh. If it looks suspicious, DO NOT install it; report why.
- Install only into the project's own isolated environment: a uv venv inside its repo folder, or local node_modules with "npm install --ignore-scripts" first (enable scripts only if needed and reviewed). Never install anything globally, never use admin, never expose the VYORA .env or any secret.
- Download model weights only from the official repo or organisation named by the project (e.g. the authors' Hugging Face org). Record their size. Never sign up, never enter API keys, never use paid APIs or paid credits. If a feature needs one, record "requires paid API/account: X" instead.
- Disk: keep the total lab under 60 GB. Check free space ("df -h /c") before big downloads. After documenting a rejected or failed project, delete its venv and weights (keep outputs and notes).
- Only GPU-designated test agents may run CUDA workloads. Soft limit: ~45 min per generation run; if it runs longer, stop it and report partial results.
HONESTY: never invent results. A claim that something works must point to an MP4 in outputs/<key>/ with its probe.json and metrics json. Record exact install/run commands, versions, errors and timings. A project that doesn't exist, doesn't run, is abandoned or needs unavailable dependencies is reported exactly so.
FREEDOM CLASSES (use exactly these): A = fully free and local (open source, no required paid API or subscription, core works locally); B = free software but needs strong hardware (local AI models, GPU/VRAM); C = free tier with limits (credits, duration or quality caps); D = paid (subscription, API fees, credits). Never call B, C or D "fully free".`

const VERIFY = {
  type: 'object',
  properties: {
    key: { type: 'string' }, url: { type: 'string' }, exists: { type: 'boolean' },
    lastActivity: { type: 'string', description: 'date of last commit/release' },
    license: { type: 'string', description: 'SPDX or "none"/"custom: ..."' },
    commercialUse: { type: 'string', description: 'yes / no / conditional (explain), incl. copyleft obligations and model/asset licenses' },
    whatItReallyDoes: { type: 'string' },
    claimsVsReality: { type: 'string' },
    issuesPrs: { type: 'string', description: 'open/closed counts and notable problems' },
    requirements: { type: 'string', description: 'runtime, OS, GPU/VRAM, paid APIs' },
    freedomClass: { type: 'string', enum: ['A', 'B', 'C', 'D', 'n/a'] },
    worthTesting: { type: 'boolean' },
    needsGpu: { type: 'boolean' },
    installPlan: { type: 'string' },
    redFlags: { type: 'string' },
  },
  required: ['key', 'url', 'exists', 'lastActivity', 'license', 'commercialUse', 'whatItReallyDoes', 'claimsVsReality', 'issuesPrs', 'requirements', 'freedomClass', 'worthTesting', 'needsGpu', 'installPlan', 'redFlags'],
}
const TEST = {
  type: 'object',
  properties: {
    key: { type: 'string' },
    installed: { type: 'boolean' }, ran: { type: 'boolean' },
    installCommands: { type: 'string' }, runCommands: { type: 'string' },
    outputs: { type: 'array', items: { type: 'string' }, description: 'absolute paths of produced MP4s' },
    probeSummary: { type: 'string', description: 'resolution, duration, audio, loudness, black/silence findings' },
    featuresVerified: { type: 'array', items: { type: 'string' } },
    featuresFailedOrMissing: { type: 'array', items: { type: 'string' } },
    quality: { type: 'string', description: 'visual quality, audio sync, subtitle readability, watermark: from looking at frames' },
    performance: { type: 'string', description: 'wall time, peak RAM, peak VRAM from metrics json' },
    costPerVideo: { type: 'string' },
    freedomClass: { type: 'string', enum: ['A', 'B', 'C', 'D', 'n/a'] },
    defects: { type: 'string' },
    verdict: { type: 'string', enum: ['integrate', 'use-as-reference', 'optional-paid', 'reject'] },
    notesFile: { type: 'string' },
  },
  required: ['key', 'installed', 'ran', 'installCommands', 'runCommands', 'outputs', 'probeSummary', 'featuresVerified', 'featuresFailedOrMissing', 'quality', 'performance', 'costPerVideo', 'freedomClass', 'defects', 'verdict', 'notesFile'],
}
const RESEARCH = {
  type: 'object',
  properties: {
    area: { type: 'string' },
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' }, url: { type: 'string' }, license: { type: 'string' }, commercialUse: { type: 'string' },
          lastActivity: { type: 'string' }, freedomClass: { type: 'string' }, interfaces: { type: 'string', description: 'CLI / Python API / REST / MCP / FFmpeg-based / GUI' },
          hardware: { type: 'string' }, strengths: { type: 'string' }, weaknesses: { type: 'string' },
          testPriority: { type: 'integer', description: '1 = must test, 2 = should, 3 = skip' }, needsGpu: { type: 'boolean' },
        },
        required: ['name', 'url', 'license', 'commercialUse', 'lastActivity', 'freedomClass', 'interfaces', 'hardware', 'strengths', 'weaknesses', 'testPriority', 'needsGpu'],
      },
    },
    summary: { type: 'string' },
  },
  required: ['area', 'candidates', 'summary'],
}
const PLAN = {
  type: 'object',
  properties: {
    tests: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          key: { type: 'string' }, url: { type: 'string' }, role: { type: 'string', description: 'which VYORA role it competes for' },
          whatToTest: { type: 'string' }, needsGpu: { type: 'boolean' },
        },
        required: ['key', 'url', 'role', 'whatToTest', 'needsGpu'],
      },
    },
    rationale: { type: 'string' },
  },
  required: ['tests', 'rationale'],
}
const SUMMARY = {
  type: 'object',
  properties: { files: { type: 'array', items: { type: 'string' } }, summary: { type: 'string' }, issues: { type: 'array', items: { type: 'string' } } },
  required: ['files', 'summary', 'issues'],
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
const cpuLimit = makeLimiter(3)
const gpuLimit = makeLimiter(1)

const testPrompt = (key, url, brief) => `${CTX}\n\nYOUR TASK: Install and REALLY test "${key}" (${url}) in isolation, then run the standard test task.\n${brief}\nSteps: clone into ${LAB}/repos/${key} if it isn't there yet; review the install surface (safety rules); install in its own venv/node_modules; run its main functions; produce real MP4(s) in ${LAB}/outputs/${key}/ via measure.py; probe each with probe.py; look at the frames; note RAM/VRAM/time, watermarks and the real cost per video. If the install or run fails, try reasonable fixes (a different Python version, CPU mode, documented flags) for up to ~3 attempts, then report the exact failure. Write raw notes to ${LAB}/results/${key}.md. Return the structured result.`

phase('Verify')
const NAMED = [
  ['makemyclip-editor', 'https://github.com/MakeMyClip/editor'],
  ['autoshorts', 'https://github.com/shubhxtech/AutoShorts'],
  ['caprocket', 'https://github.com/medhachim/CapRocket'],
  ['ffmontage', 'https://github.com/IsselSaizo/FFMontage'],
  ['video-use', 'https://github.com/xmllist/video-use'],
  ['prathameshp107-video-editing', 'https://github.com/prathameshp107/video-editing'],
  ['vikado', 'https://github.com/koneb71/vikado'],
  ['ai-video-production-editor', 'https://github.com/LudwigKienle/ai-video-production-editor'],
  ['openvideo-studio', 'https://github.com/melayyoub/openvideo-studio'],
]

const namedPromise = pipeline(
  NAMED,
  ([key, url]) => agent(`${CTX}\n\nYOUR TASK: Verify the repository ${url} (key "${key}") WITHOUT installing it yet. Do not trust that it exists just because it was suggested earlier. Use the GitHub REST API via WebFetch (load WebFetch/WebSearch via ToolSearch if deferred): /repos/OWNER/REPO (exists? archived? stars, pushed_at), /license, /commits?per_page=10, /releases, /issues?state=all&per_page=30, /pulls?state=all&per_page=20, /contents and the raw source files (the main modules, not just the README). You may also "git clone --depth 50" it into ${LAB}/repos/${key} to read the source locally. Do not install or run anything yet. Determine: does it exist; what the code REALLY does vs what the README claims; activity; issue and PR health; license and commercial use (code, plus any models, fonts or music it bundles or downloads); dependencies and system requirements; Windows 11 / Linux / Docker compatibility; whether it needs a paid API, sign-up or credits; which features could run fully locally for free; red flags. Decide worthTesting (true if it exists, is plausibly runnable here, and does something relevant) and needsGpu. Write notes to ${LAB}/results/${key}.verify.md.`,
    { label: `verify:${key}`, phase: 'Verify', schema: VERIFY }),
  (v, [key, url]) => {
    if (!v || !v.exists || !v.worthTesting) return { verify: v, test: null }
    const run = v.needsGpu ? gpuLimit : cpuLimit
    return run(() => agent(testPrompt(key, url, `Static verification already found:\n${JSON.stringify(v)}`), { label: `test:${key}`, phase: 'Test', schema: TEST }))
      .then((t) => ({ verify: v, test: t }), (e) => ({ verify: v, test: null, error: String(e && e.message || e) }))
  },
)

phase('Alternatives')
const AREAS = [
  { key: 'auto-editing', focus: 'AI and automatic editing: assembly from photos and clips, editing driven by text instructions, silence/pause removal (e.g. auto-editor), highlight and best-moment detection, automatic shorts creation from long video, auto-captions, automatic vertical reframing with face/subject tracking, effects/transitions/animations. Include tools for video understanding (scene detection, e.g. PySceneDetect).' },
  { key: 'engines-photo-to-video', focus: 'programmatic video engines and photo-to-video: FFmpeg-based declarative editors (e.g. editly), MoviePy, Remotion (CHECK its company license terms carefully), Motion Canvas / Revideo, MLT (melt), GStreamer editing services, Ken Burns pan/zoom slideshows, cinematic slideshow generators, image-to-video animation without AI and with AI, adding voice-over, music and titles. Which one is the best timeline renderer for a Node/TypeScript backend worker?' },
  { key: 'ai-video-generation', focus: 'local/open AI video generation that could run on an 8 GB VRAM RTX 4070 Laptop GPU or degrade gracefully: text-to-video, image-to-video, video-to-video, character consistency, scene generation, storyboard. Cover ComfyUI (server API, low-VRAM modes), Wan 2.1/2.2 (1.3B/5B, licenses), LTX-Video / LTX-2 (distilled, fp8; CHECK the model license: commercial thresholds), HunyuanVideo (license territory restrictions!), CogVideoX, Mochi, FramePack, AnimateDiff, Stable Video Diffusion (license), and image models for character sheets (FLUX schnell/dev licenses, SDXL). Separate the code license from the WEIGHTS license. Give realistic VRAM, seconds per clip and quality expectations.' },
  { key: 'audio', focus: 'audio for video: local TTS (Kokoro-82M, Piper and its per-voice licenses, F5-TTS (check the weights license), XTTS/Coqui (CPML non-commercial!), MeloTTS, OpenVoice, Chatterbox, Fish Speech: licenses and language coverage incl. Russian and Uzbek), STT (Whisper, faster-whisper, whisper.cpp, WhisperX word timestamps), subtitle translation (local MT like NLLB (license!), MarianMT/Opus-MT, Argos Translate), consent-based character voice dubbing, lip-sync (LatentSync, MuseTalk, Wav2Lip (non-commercial), check weights licenses), audio-video sync, noise removal (DeepFilterNet, RNNoise, Demucs), loudness normalisation.' },
  { key: 'editors-and-claude-control', focus: 'visual editors and Claude Code control. (1) Open-source browser-based multitrack timeline editors we could embed in a Next.js app (e.g. OpenCut, designcombo react-video-editor (check license), twick, react-timeline-editor, Omniclip, etc.): drag-and-drop, trim/split, transitions, titles, animations, color correction, audio mixer, preview, MP4 export; and where export runs (browser WebCodecs/ffmpeg.wasm vs server). (2) Tools that let Claude Code drive video editing directly: MCP servers for FFmpeg/video editing, CLIs, Python/REST APIs, local project control, automatic result verification. Check which MCP servers really exist, their licenses and activity. Recommend how to build our own VYORA Video Agent (Claude Code + MCP + CLI + verification loop).' },
]
const researchPromise = parallel(AREAS.map((a) => () => agent(`${CTX}\n\nYOUR TASK: Research the strongest CURRENT open-source tools for this area, beyond the 9 repos the founder named: ${a.focus}\nUse GitHub (API via WebFetch), official docs, demos and real usage examples (load WebSearch/WebFetch via ToolSearch if deferred). For each candidate, verify via the GitHub API: exists, license (code AND weights/assets), commercial use, last activity, interfaces, hardware needs, freedom class A-D. Mark the 2-4 best ones testPriority 1 for real testing on this machine. Do not install anything in this step. Write notes to ${LAB}/results/research-${a.key}.md.`,
  { label: `research:${a.key}`, phase: 'Alternatives', schema: RESEARCH })))

const altPromise = researchPromise.then((rs) => {
  const research = rs.filter(Boolean)
  return agent(`${CTX}\n\nYOUR TASK: You are the lab lead. From the research below, choose the candidate tools to REALLY test on this machine (8 GB VRAM GPU, 16 GB RAM). Pick 8-12 tests, so that every VYORA role has at least one strong free candidate tested: editing/render engine, automatic editing (silence removal, highlights, reframing), photo-to-video/slideshow, local AI video generation (at most 2 GPU tests, the most likely to work in 8 GB), STT/subtitles, local TTS, subtitle translation, visual timeline editor, and a Claude Code control path (MCP/CLI). Skip the 9 founder-named repos (tested separately). Prefer classes A/B and permissive licenses. Give each test a short unique key, its url, its role, what exactly to test, and needsGpu.\nRESEARCH:\n${JSON.stringify(research)}`,
    { label: 'plan-tests', phase: 'Alternatives', schema: PLAN })
    .then((plan) => ({ research, plan }))
})

const altTestsPromise = altPromise.then(({ research, plan }) => {
  const tests = (plan && plan.tests) || []
  log(`Alternatives: ${tests.length} candidate tests planned (${tests.filter((t) => t.needsGpu).length} GPU)`)
  return pipeline(tests, (t) => (t.needsGpu ? gpuLimit : cpuLimit)(() =>
    agent(testPrompt(t.key, t.url, `Role: ${t.role}. What to test: ${t.whatToTest}`), { label: `test:${t.key}`, phase: 'Test', schema: TEST })))
    .then((results) => ({ research, plan, results }))
})

const [named, alt] = await Promise.all([namedPromise, altTestsPromise])

phase('Report')
const report = await agent(`${CTX}\n\nYOUR TASK: Write the founder's five required documents in the VYORA repo under C:/project/vyora/docs/video/. Write them in English, each with a short Russian summary ("Кратко") at the top, because the founder writes in Russian.
1) VERIFIED_VIDEO_REPOSITORIES.md: the founder's table "Project | Really runs | Core features verified | Freedom class | License | Commercial use | Recommendation", covering all 9 named repos AND every tested alternative. Then for each project: GitHub link, last activity date, install and run commands, test result, defects found, hardware requirements, cost of use.
2) VIDEO_TOOLS_TEST_RESULTS.md: the standard test task and kit description, and per tool: what was produced (MP4 path, resolution, duration, audio, loudness, black/silence), visual quality, audio sync, subtitle readability, processing speed, RAM/VRAM, watermarks, real cost per video. State plainly every test that was impossible and the concrete reason.
3) VIDEO_TOOLS_LICENSE_AUDIT.md: code, model-weight, font, music and voice licenses separately; GPL/AGPL obligations and how to isolate them (separate process/service, no linking into closed modules); a "safe to embed / run as separate service only / do not use commercially" verdict per tool.
4) VIDEO_STUDIO_INTEGRATION_PLAN.md: the chosen best tool per role (editing engine, visual editor, AI video generation, subtitles, voice, automatic editing, Claude Code control), with the architecture for integrating them into ONE VYORA UI (backend worker queue, render service, timeline JSON schema, Studio web editor, admin model registry, free local tools by default and paid providers as optional configurable adapters), plus the VYORA Video Agent design (the 10-step loop from the brief: study inputs -> edit script -> pick fragments -> timeline -> edit -> voice + music -> subtitles -> render -> verify -> fix and re-render).
5) VIDEO_STUDIO_IMPLEMENTATION_STATUS.md: what is implemented so far (nothing in the product yet; the next build step creates the engine), what is pending, and what is blocked and why.
Every factual claim must come from the results below or from the notes and outputs on disk under ${LAB}/results and ${LAB}/outputs. Do not invent. Where results conflict, check the files.
NAMED REPO RESULTS:\n${JSON.stringify(named)}\nALTERNATIVES:\n${JSON.stringify(alt)}`,
  { label: 'report', phase: 'Report', schema: SUMMARY })

phase('Build')
const build = await agent(`${CTX}\n\nYOUR TASK: Implement the first real version of the VYORA Video Agent in the VYORA repo (C:/project/vyora), following C:/project/vyora/docs/video/VIDEO_STUDIO_INTEGRATION_PLAN.md (read it first, along with VIDEO_TOOLS_TEST_RESULTS.md). You OWN exactly these paths: packages/video-engine/** and tools/video-agent/** and .mcp.json at the repo root; you may also add "packages/video-engine" to the "workspaces" array of the root package.json (change nothing else there) and run "npm install" from the repo root once to link it. Do not touch any other file (other agents are building the rest of the product in parallel).
Build:
(a) @vyora/video-engine, a TypeScript (strict, CommonJS build with tsc) package: a zod timeline schema (tracks: video/image/title/subtitle/audio(voice, music, sfx); clips with in/out, transitions, Ken Burns, text styles from the VYORA brand; 9:16 1080x1920 default and other presets); an asset analyzer (ffprobe, scene detection, silence detection); a rule-based edit planner from a brief + assets + script (beat-aligned cuts using the music bed, a duration target, use of every asset, vertical reframing of landscape clips, an end card); an FFmpeg renderer (filtergraph from the timeline, loudness normalisation to about -14 LUFS for social video, burned-in subtitles in the brand style, plus a sidecar .srt/.vtt); a verifier (resolution, duration, audio present, black frames, silence, loudness, subtitle file) with an automatic fix-and-re-render loop; and adapters for local tools chosen in the plan (e.g. a local TTS and faster-whisper STT run as subprocesses from a pinned Python venv created by a setup script under tools/video-agent/python/), with paid providers present only as typed "awaiting configuration" adapters. Unit tests with vitest or node:test.
(b) tools/video-agent: a CLI "vyora-video" (commands: analyze, plan, render, verify, auto) and an MCP server (stdio, @modelcontextprotocol/sdk) exposing the same operations as tools, so Claude Code can drive editing. Register it in .mcp.json at the repo root. Write a README with exact setup and usage.
(c) PROVE IT: run "vyora-video auto" on ${LAB}/testkit to produce a 30-45 s 1080x1920 promo with music, voice-over (a local TTS if the plan chose one; else the kit's voiceover_sapi.wav, stated plainly), subtitles, transitions and dynamic cuts into ${LAB}/outputs/vyora-video-agent/. Probe it with probe.py, LOOK at the frames, fix defects and re-render until it passes. Record timings with measure.py.
Then update C:/project/vyora/docs/video/VIDEO_STUDIO_IMPLEMENTATION_STATUS.md with exactly what now works (with evidence paths) and what is pending.`,
  { label: 'build:video-agent', phase: 'Build', schema: SUMMARY })

phase('Audit')
const audit = await agent(`${CTX}\n\nYOUR TASK: Adversarially audit the lab's claims. Read C:/project/vyora/docs/video/*.md. For EVERY claim that a tool ran, rendered or passed: confirm the referenced MP4, probe.json and metrics json exist under ${LAB}/outputs, and that the numbers in the docs match the files. Re-run probe.py on a sample, and on the VYORA Video Agent output. Check license claims for at least the tools recommended for integration (open the LICENSE files or the API /license endpoint). Run the video-engine unit tests and the "vyora-video verify" command. Fix factual errors directly in the docs, and list each correction at the end of VIDEO_TOOLS_TEST_RESULTS.md under "Audit corrections". Return the corrections and any unresolved problems.`,
  { label: 'audit', phase: 'Audit', schema: SUMMARY })

return {
  named: named.map((n) => ({ key: n && n.verify && n.verify.key, exists: n && n.verify && n.verify.exists, license: n && n.verify && n.verify.license, verdict: n && n.test && n.test.verdict, ran: n && n.test && n.test.ran, error: n && n.error })),
  alternatives: ((alt && alt.results) || []).map((t) => t && { key: t.key, ran: t.ran, verdict: t.verdict, freedomClass: t.freedomClass }),
  report, build, audit,
}
