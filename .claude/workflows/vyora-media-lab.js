export const meta = {
  name: 'vyora-media-lab',
  description: 'VYORA media lab: cinematic local kit + original adult test cast, character identity-consistency tests, verify/test 9 named video repos + alternatives, license audit, build Video Agent + Character Engine, adversarial audit',
  phases: [
    { title: 'Verify', detail: 'static verification of the 9 founder-named repos' },
    { title: 'Research', detail: '5 video areas + 2 character areas (no installs)' },
    { title: 'Cinematic kit', detail: 'GPU: one ComfyUI stack; original adult test cast; photoreal stills, reference sheets, image-to-video clips' },
    { title: 'Character tests', detail: 'GPU: identity-consistency methods measured with commercial-safe face similarity' },
    { title: 'Video tests', detail: 'isolated install + real renders on the cinematic kit (CPU<=3, GPU=1)' },
    { title: 'Report', detail: 'docs/video/* and docs/characters/*' },
    { title: 'Build', detail: 'VYORA Video Agent (engine + CLI + MCP) and Character Engine service' },
    { title: 'Audit', detail: 'every claim checked against files on disk' },
  ],
}

const LAB = 'C:/project/vyora-lab'
const KIT = 'C:/project/vyora-lab/kit-cinematic'
const COMFY = 'C:/project/vyora-lab/comfyui'
const PY = 'C:/project/vyora-lab/tools/.venv/Scripts/python.exe'

const CTX = `You work in the VYORA media lab. VYORA is an AI-powered vertical short-drama platform (repo C:/project/vyora). Founder briefs that drive THIS work: docs/FOUNDER_BRIEF_2_VIDEO_TOOLS.md (Russian: verify and really run open-source video tools, then build the VYORA Video Agent) and docs/FOUNDER_BRIEF_4_CHARACTER_IDENTITY.md (beautiful cinematic ORIGINAL adult characters with a persistent identity lock and consistency QC). Read the parts that matter for your task. Today is 2026-12-16.
FOUNDER QUALITY BAR: everything must look CINEMATIC and PHOTOREAL, like a premium vertical drama: film lighting, shallow depth of field, color grading, real skin texture, motivated camera moves. The founder explicitly rejected flat or illustrative graphics. Judge every output against this bar and say honestly when it falls short.
MACHINE: Windows 11, NVIDIA RTX 4070 Laptop GPU with 8 GB VRAM (driver 592), 16 GB RAM, i7-13650HX, about 79 GB free disk. No Docker and no WSL distro. Node 24 + npm, Python 3.13 with uv ("python -m uv"; it can fetch other Pythons, e.g. "python -m uv venv --python 3.12 .venv"), git, and a full FFmpeg/ffprobe on PATH. Bash tool = Git Bash; use forward slashes.
LAB LAYOUT: ${LAB}/repos/<key> (clones), ${LAB}/outputs/<key>/ (renders, logs, metrics), ${LAB}/results/<key>.md (raw notes), ${COMFY} (THE single shared ComfyUI install for all GPU image/video models, to save disk; GPU agents add models and custom nodes there), ${KIT} (the cinematic standard kit, built by the kit agent). ${LAB}/testkit is an OLD synthetic smoke-test kit: only for checking that a pipeline runs, never for quality judgements.
SHARED TOOLS: run heavy commands through "${PY} ${LAB}/tools/measure.py <outputs/key/metrics-NAME.json> -- <command...>" (wall time, peak RAM, peak VRAM). Validate EVERY produced video with "${PY} ${LAB}/tools/probe.py <video.mp4> <outputs/key/NAME.probe.json>" (streams, resolution, fps, duration, black, silence, loudness, 3 extracted frames). LOOK at the frames and images with the Read tool and judge them.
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
const VERIFY = {
  type: 'object',
  properties: {
    key: { type: 'string' }, url: { type: 'string' }, exists: { type: 'boolean' }, lastActivity: { type: 'string' },
    license: { type: 'string' }, commercialUse: { type: 'string' }, whatItReallyDoes: { type: 'string' }, claimsVsReality: { type: 'string' },
    issuesPrs: { type: 'string' }, requirements: { type: 'string' }, freedomClass: { type: 'string', enum: ['A', 'B', 'C', 'D', 'n/a'] },
    worthTesting: { type: 'boolean' }, needsGpu: { type: 'boolean' }, installPlan: { type: 'string' }, redFlags: { type: 'string' },
  },
  required: ['key', 'url', 'exists', 'lastActivity', 'license', 'commercialUse', 'whatItReallyDoes', 'claimsVsReality', 'issuesPrs', 'requirements', 'freedomClass', 'worthTesting', 'needsGpu', 'installPlan', 'redFlags'],
}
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
const RESEARCH = {
  type: 'object',
  properties: {
    area: { type: 'string' },
    candidates: { type: 'array', items: { type: 'object', properties: {
      name: { type: 'string' }, url: { type: 'string' }, codeLicense: { type: 'string' }, weightsLicense: { type: 'string' }, commercialUse: { type: 'string' },
      lastActivity: { type: 'string' }, freedomClass: { type: 'string' }, interfaces: { type: 'string' }, hardware: { type: 'string' },
      strengths: { type: 'string' }, weaknesses: { type: 'string' }, testPriority: { type: 'integer' }, needsGpu: { type: 'boolean' },
    }, required: ['name', 'url', 'codeLicense', 'weightsLicense', 'commercialUse', 'lastActivity', 'freedomClass', 'interfaces', 'hardware', 'strengths', 'weaknesses', 'testPriority', 'needsGpu'] } },
    summary: { type: 'string' },
  },
  required: ['area', 'candidates', 'summary'],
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
const cpuLimit = makeLimiter(3)
const gpuLimit = makeLimiter(1)

// ---------- Verify + research (no installs, no GPU) ----------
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
const verifyPromises = NAMED.map(([key, url]) => agent(`${CTX}\n\nYOUR TASK: Verify the repository ${url} (key "${key}") WITHOUT installing it. Don't trust that it exists just because it was suggested. Use the GitHub REST API via WebFetch (load WebFetch/WebSearch via ToolSearch if deferred): /repos/OWNER/REPO (exists? archived? stars, pushed_at), /license, /commits?per_page=10, /releases, /issues?state=all&per_page=30, /pulls?state=all&per_page=20, and the raw main source files. A shallow clone into ${LAB}/repos/${key} to read the code is fine (it may already exist from an earlier run; reuse it). Determine: whether it exists; what the code REALLY does vs the README; activity; issue and PR health; license and commercial use (code + bundled models, fonts, music); dependencies; Windows/Linux/Docker compatibility; paid API, sign-up or credit requirements; which features run fully locally and free; red flags; worthTesting; needsGpu. Write notes to ${LAB}/results/${key}.verify.md.`,
  { label: `verify:${key}`, phase: 'Verify', schema: VERIFY }).then((v) => ({ key, url, v }), (e) => ({ key, url, v: null, error: String(e && e.message || e) })))

phase('Research')
const AREAS = [
  { key: 'auto-editing', focus: 'automatic/AI editing: assembly from photos and clips, text-instructed editing, silence removal (auto-editor), highlight detection, auto-shorts from long video, auto-captions, vertical reframing with subject tracking, effects/transitions, scene detection (PySceneDetect).' },
  { key: 'engines-photo-to-video', focus: 'programmatic video engines and photo-to-video: editly, MoviePy, Remotion (CHECK the company license), Motion Canvas / Revideo, MLT (melt), GStreamer editing services, cinematic Ken Burns/parallax slideshows, color grading with LUTs in FFmpeg (lut3d, open-licensed .cube LUTs), film grain and light-leak techniques. Which is the best timeline renderer for a Node/TypeScript backend worker producing CINEMATIC results?' },
  { key: 'ai-video-generation', focus: 'local/open AI video generation for an 8 GB VRAM RTX 4070 Laptop GPU via ComfyUI: text-to-video, image-to-video, video-to-video, scene generation. Wan 2.1/2.2 (1.3B, 5B TI2V, GGUF), Wan VACE / Phantom / MAGREF / Stand-In (identity-preserving reference-to-video), LTX-Video / LTX-2 (distilled, fp8; CHECK the weights license and revenue thresholds), HunyuanVideo (territory restrictions), CogVideoX, FramePack, Mochi. Separate the code and weights licenses; give realistic VRAM, time per clip and cinematic-quality expectations.' },
  { key: 'audio', focus: 'local audio for cinematic drama: TTS (Kokoro-82M, Piper per-voice licenses, F5-TTS weights license, XTTS/Coqui CPML non-commercial, Chatterbox, Fish Speech, MeloTTS, OpenVoice: licenses + language coverage incl. Russian/Uzbek + emotional delivery), STT (faster-whisper, whisper.cpp, WhisperX word timestamps), local subtitle translation (Opus-MT/MarianMT, NLLB license, Argos), consent-based voice identity, lip-sync (LatentSync, MuseTalk, Wav2Lip non-commercial; weights licenses), noise removal (DeepFilterNet, RNNoise, Demucs), music (Stable Audio Open license, MusicGen CC-BY-NC weights) and loudness normalisation.' },
  { key: 'editors-and-claude-control', focus: '(1) open-source browser multitrack timeline editors to embed in a Next.js app (OpenCut, designcombo react-video-editor (license?), twick, react-timeline-editor, Omniclip, etc.): drag-and-drop, trim/split, transitions, titles, animation, color correction, audio mixer, preview, MP4 export and where export runs. (2) Tools that let Claude Code drive editing: MCP servers for FFmpeg/video/ComfyUI (which really exist, licenses, activity), CLIs, Python/REST APIs, automatic verification. Recommend the VYORA Video Agent design (Claude Code + MCP + CLI + verify loop).' },
  { key: 'character-identity-tech', focus: 'technologies for PERSISTENT CHARACTER IDENTITY in images and video (brief 4): reference adapters (IP-Adapter Plus/FaceID for SDXL and FLUX; note that InsightFace antelopev2/buffalo models are NON-COMMERCIAL), InstantID, PuLID / PuLID-FLUX, PhotoMaker, per-character LoRA training on 8 GB VRAM (kohya sd-scripts, ai-toolkit, OneTrainer, FluxGym), FLUX Kontext dev (weights license!), Qwen-Image-Edit (Apache-2.0, size/VRAM), OmniGen2, ACE++, Wan VACE/Phantom/Stand-In for video identity, commercial providers\' reference features (Kling Elements, Runway References, Veo reference images, Seedance multi-reference, Hailuo subject reference). FACE SIMILARITY for automated consistency checks with COMMERCIAL-SAFE licenses: OpenCV Zoo YuNet (detection) + SFace (recognition, Apache-2.0), AdaFace, FaceNet variants (check weights/dataset terms), DINOv2/CLIP embeddings for outfit/scene similarity, plus thresholds used in practice. Recommend the best commercial-safe stack for 8 GB VRAM and for cloud providers.' },
  { key: 'character-design', focus: 'character design for successful vertical short dramas WITHOUT copying real actors or other studios: casting archetypes for romance, revenge, mystery and CEO dramas; what makes leads attractive and memorable on a phone screen (facial harmony, signature features, hair, wardrobe, color palettes, lighting styles like Rembrandt/butterfly/rim light, lenses 50-85mm, shallow DOF); female beauty styles and male styles from brief 4; expressions and chemistry staging; prompt-engineering patterns for photoreal cinematic portraits; a QC checklist (anatomy, eyes, teeth, hands, skin texture, proportions, continuity); and the age-safety rules (adults only, 25+ in tests, no ambiguous ages). Output a character profile schema (field list) and a reference-sheet spec (front, 3/4, profile, full body, expression set, neutral lighting, outfits).' },
]
const researchPromise = parallel(AREAS.map((a) => () => agent(`${CTX}\n\nYOUR TASK: Research the strongest CURRENT options in this area: ${a.focus}\nUse GitHub (API via WebFetch), Hugging Face model cards (license field), official docs and real examples (load WebSearch/WebFetch via ToolSearch if deferred). For each candidate, verify: it exists, the CODE license and the WEIGHTS license separately, commercial use, last activity, interfaces, hardware needs, freedom class. Mark the 2-4 best ones testPriority 1 for real testing on this machine. Don't install anything. Write notes to ${LAB}/results/research-${a.key}.md.`,
  { label: `research:${a.key}`, phase: 'Research', schema: RESEARCH })))

// ---------- Cinematic kit (GPU, first) ----------
const kitPromise = researchPromise.then((rs) => {
  const research = rs.filter(Boolean)
  const relevant = research.filter((r) => ['ai-video-generation', 'character-identity-tech', 'character-design', 'engines-photo-to-video', 'audio'].includes(r.area) || /video-generation|identity|design|engines|audio/.test(r.area))
  return gpuLimit(() => agent(`${CTX}\n\nYOUR TASK (GPU): Build the CINEMATIC STANDARD KIT at ${KIT} and the shared local generation stack. Research findings to use:\n${JSON.stringify(relevant).slice(0, 60000)}\n
1) STACK: install ComfyUI at ${COMFY} (official repo github.com/comfyanonymous/ComfyUI or the official portable build; uv venv with a CUDA PyTorch build for the RTX 4070) and only the custom nodes you need (e.g. ComfyUI-GGUF, a video helper suite), after reviewing them. Pick the photoreal IMAGE model and the IMAGE-TO-VIDEO model that give the most cinematic result in 8 GB VRAM and 16 GB RAM, with weights whose license permits commercial use of outputs. Candidates: FLUX.1-schnell (Apache-2.0) GGUF, an SDXL photoreal model under CreativeML OpenRAIL++-M, Z-Image-Turbo (check), Wan 2.2 TI2V-5B / Wan 2.1 (Apache-2.0) GGUF, LTX-Video distilled (check its license). Record every license. Run ComfyUI headless (e.g. "python main.py --listen 127.0.0.1 --port 8188 --lowvram" in the background) and drive it through its HTTP API (/prompt, /history, /view) with workflow JSON files saved to ${KIT}/workflows/. Stop the server when done (later GPU agents restart it). Write ${KIT}/STACK.md with the exact start commands.
2) TEST SERIES + CAST (original, adults): invent a short romance-mystery vertical drama (title, logline, 4 adult characters per brief 4: a female lead (about 27-30), a male lead (about 30-34), two supporting adults (one about 26-30, one about 45-55)), each with a profile.json using the character-design research (name, age, role, personality, facial structure, eyes, hair, skin, distinctive details, body proportions, height, wardrobe, voice identity). Female and male leads must be strikingly attractive, charismatic and distinct from each other (no "same face" problem). Follow the CONTENT RULES.
3) CANONICAL REFERENCE SHEETS: for each character, generate several candidates, pick the best (LOOK at them), then make a reference set in ${KIT}/characters/<id>/: front portrait, three-quarter, side profile, full body, 3 expressions, neutral-lighting portrait. Use the most identity-consistent technique available to you now (e.g. a fixed seed plus a detailed identity prompt, or a commercial-safe reference adapter). Record how consistent the set looks; the dedicated character-test phase measures it properly later.
4) KIT CONTENT for the video tests (same structure as the old kit so tools can swap it in): photos/photo_1..5.jpg = 5 cinematic 1080x1920 scene stills featuring the cast (city night, rain, luxury interior, sunset rooftop, close-up emotional moment); clips/ = 3 image-to-video clips generated from stills (clip_1 vertical about 5 s, clip_2 LANDSCAPE 16:9 to test vertical reframing, clip_3 another vertical shot, ideally a different fps). If local i2v can't reach acceptable quality in 8 GB, still produce the best clips you can, explain the limits, and add a cinematic camera move made with FFmpeg over a still, labeled as such. Also: script.txt (a 35-40 s trailer VO script for the test series), audio/music.wav (keep or improve the synthetic 120 BPM bed from ${LAB}/testkit/audio/music.wav; no unlicensed music), audio/voiceover.wav (local TTS if you can set one up quickly with a commercial-safe license, else copy the SAPI approach from ${LAB}/testkit and say so), subtitles.srt timed to the VO, README.md (what everything is, its licenses, how it was generated, and the cast list).
LOOK at every still and frame. Regenerate anything that's ugly, uncanny, deformed or not cinematic. Time-box the whole task to about 2.5 hours of GPU work, and log timings with measure.py into ${LAB}/outputs/kit/. Return the structured result.`,
    { label: 'kit:cinematic', phase: 'Cinematic kit', schema: KIT_RESULT }))
    .then((kit) => ({ research, kit }), (e) => ({ research, kit: null, error: String(e && e.message || e) }))
})

// ---------- Character identity tests (GPU, after kit) ----------
const charPromise = kitPromise.then(({ research, kit }) => {
  if (!kit || !kit.ready) { log('Kit not ready; character tests skipped'); return { methods: [], results: [] } }
  phase('Character tests')
  const idTech = research.find((r) => /identity/.test(r.area))
  return agent(`${CTX}\n\nYOUR TASK: Plan the character identity-consistency test matrix (no GPU work yourself). Kit result: ${JSON.stringify(kit)}\nIdentity research: ${JSON.stringify(idTech).slice(0, 30000)}\nChoose 2-4 METHODS to compare on this machine: a prompt+seed baseline, plus the most promising commercial-safe ones (e.g. an IP-Adapter variant that doesn't depend on InsightFace, a per-character LoRA trained from the canonical sheet, a reference-to-video identity method). You may include ONE non-commercial method strictly as a quality benchmark, labeled "benchmark only, not for integration". Define the scene matrix (at least 6 scenes per main character, varying camera angle, expression, clothing, lighting, location and emotion, plus 2 two-character romance scenes) and the measurement protocol: commercial-safe face similarity (OpenCV YuNet + SFace cosine vs the canonical front/3-4 refs; also consider DINOv2 for outfit continuity), the thresholds, and human-style visual review notes. Return a JSON plan as the "methods" list, each with a "name" and an exact "instructions" string for a test agent.`,
    { label: 'char:plan', phase: 'Character tests', schema: { type: 'object', properties: { methods: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, instructions: { type: 'string' } }, required: ['name', 'instructions'] } }, protocol: { type: 'string' } }, required: ['methods', 'protocol'] } })
    .then((plan) => pipeline(plan.methods || [], (m) => gpuLimit(() => agent(`${CTX}\n\nYOUR TASK (GPU): Character identity-consistency test, method "${m.name}". Instructions: ${m.instructions}\nShared protocol: ${plan.protocol}\nUse the shared ComfyUI at ${COMFY} (start it per ${KIT}/STACK.md, and stop it when done) and the canonical cast in ${KIT}/characters/. Put the outputs in ${LAB}/outputs/char-${m.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}/, including a similarity.csv (scene, character, reference, cosine, pass/fail) produced by a script you write with OpenCV YuNet+SFace (download those ONNX models from the official opencv_zoo repo). LOOK at the images. Report honestly, including failures. Time-box to about 60 min of GPU.`,
      { label: `char:${m.name}`, phase: 'Character tests', schema: CHAR_TEST }))).then((results) => ({ plan, results })))
})

// ---------- Video tests (after kit; CPU<=3, GPU=1) ----------
const testPrompt = (key, url, brief) => `${CTX}\n\nYOUR TASK: Install and REALLY test "${key}" (${url}) in isolation, then run the STANDARD TEST TASK on the cinematic kit ${KIT} (read ${KIT}/README.md): a 30-45 s vertical 1080x1920 promo for the test series with music, voice-over, subtitles, transitions and dynamic, cinematic cutting, delivered as the final MP4. Use whatever parts of that the tool can do, and record what it could not do.\n${brief}\nSteps: clone into ${LAB}/repos/${key} if needed; review the install surface; install in isolation; run its main functions; render real MP4(s) into ${LAB}/outputs/${key}/ via measure.py; probe each with probe.py; LOOK at the frames (cinematic quality, subtitle readability, watermarks); record time, RAM, VRAM and real cost per video. If install or run fails, make up to ~3 reasonable fix attempts, then report the exact failure. GPU models must go through the shared ComfyUI at ${COMFY}. Write raw notes to ${LAB}/results/${key}.md.`

const namedTestsPromise = Promise.all([Promise.all(verifyPromises), kitPromise]).then(([verified]) =>
  pipeline(verified, (item) => {
    const v = item.v
    if (!v || !v.exists || !v.worthTesting) return { ...item, test: null }
    return (v.needsGpu ? gpuLimit : cpuLimit)(() => agent(testPrompt(item.key, item.url, `Static verification found:\n${JSON.stringify(v)}`), { label: `test:${item.key}`, phase: 'Video tests', schema: TEST }))
      .then((t) => ({ ...item, test: t }), (e) => ({ ...item, test: null, error: String(e && e.message || e) }))
  }))

const altTestsPromise = kitPromise.then(({ research, kit }) => agent(`${CTX}\n\nYOUR TASK: You are the lab lead. From the research below, pick 8-12 tools to REALLY test on the cinematic kit, so every VYORA video role has at least one strong free candidate tested: editing/render engine with cinematic grading, automatic editing (silence removal, highlights, reframing), photo-to-video, local AI video generation (at most 2 GPU tests beyond what the kit agent already used; the kit result is below), STT/subtitles, local TTS, subtitle translation, a visual timeline editor, and a Claude Code control path (MCP/CLI). Skip the 9 founder-named repos (tested separately). Prefer classes A/B with permissive code AND weights licenses.\nKIT: ${JSON.stringify(kit)}\nRESEARCH:\n${JSON.stringify(research.filter((r) => !/character/.test(r.area))).slice(0, 80000)}`,
  { label: 'plan:video-tests', phase: 'Video tests', schema: PLAN })
  .then((plan) => pipeline((plan && plan.tests) || [], (t) => (t.needsGpu ? gpuLimit : cpuLimit)(() =>
    agent(testPrompt(t.key, t.url, `Role: ${t.role}. What to test: ${t.whatToTest}`), { label: `test:${t.key}`, phase: 'Video tests', schema: TEST })))
    .then((results) => ({ plan, results }))))

const [named, alt, chars, kitState] = await Promise.all([namedTestsPromise, altTestsPromise, charPromise, kitPromise])

// ---------- Reports ----------
phase('Report')
const [videoReport, charReport] = await parallel([
  () => agent(`${CTX}\n\nYOUR TASK: Write the founder's five required documents in C:/project/vyora/docs/video/: VERIFIED_VIDEO_REPOSITORIES.md, VIDEO_TOOLS_TEST_RESULTS.md, VIDEO_TOOLS_LICENSE_AUDIT.md, VIDEO_STUDIO_INTEGRATION_PLAN.md, VIDEO_STUDIO_IMPLEMENTATION_STATUS.md. Write them in English, each with a Russian summary ("Кратко") at the top. VERIFIED_VIDEO_REPOSITORIES.md gets the founder's table "Project | Really runs | Core features verified | Freedom class | License | Commercial use | Recommendation" for the 9 named repos AND every tested alternative, then per project: GitHub link, last activity, install/run commands, test result, defects, hardware, cost. TEST_RESULTS describes the cinematic kit and, per tool: the MP4 produced, probe facts, cinematic quality, audio sync, subtitle readability, speed, RAM/VRAM, watermarks, cost per video; list impossible tests with their reasons. LICENSE_AUDIT covers code / weights / fonts / music / voices separately, plus GPL/AGPL isolation (separate process or service, never linked into closed modules) and a safe-to-embed / separate-service-only / not-for-commercial-use verdict per tool. INTEGRATION_PLAN gives the best tool per role (editing engine, visual editor, AI video generation, subtitles, voice, automatic editing, Claude Code control), the architecture for ONE VYORA UI (worker queue, render service, timeline schema, Studio web editor, admin model registry, free local tools by default, paid providers as optional adapters) and the Video Agent 10-step loop. IMPLEMENTATION_STATUS: nothing integrated yet; the next step builds the engine. Use only the results below and the files under ${LAB}/results and ${LAB}/outputs; invent nothing.\nKIT: ${JSON.stringify(kitState)}\nNAMED: ${JSON.stringify(named)}\nALTERNATIVES: ${JSON.stringify(alt)}`,
    { label: 'report:video', phase: 'Report', schema: SUMMARY }),
  () => agent(`${CTX}\n\nYOUR TASK: Write C:/project/vyora/docs/characters/: CHARACTER_IDENTITY_SYSTEM.md (the design of the persistent Character Identity System and Character Bible for VYORA Studio: profile schema, reference library spec, versioning, approve/reject/regenerate/lock, continuity state per episode/scene, prompt assembly from identity + scene, consistency checks with thresholds, the QC stage with human review, auto-regeneration on defects, voice identity, provider capability mapping, and integration with the backend AI gateway, studio pipeline and Character Library UI), CHARACTER_CONSISTENCY_TEST_RESULTS.md (the acceptance test: cast, scenes, methods, similarity numbers per character and scene, deviations, visual review, what passed and what failed, honest limits; cite output paths) and CHARACTER_DESIGN_GUIDE.md (beauty and cinematic styling guidance, prompt patterns, lighting and lens recipes, QC checklist, adult-only and age-safety rules, the no-real-person-likeness rule). Each starts with a Russian summary ("Кратко"). Use only the data below and the files under ${LAB}; invent nothing.\nKIT: ${JSON.stringify(kitState)}\nCHARACTER TESTS: ${JSON.stringify(chars)}`,
    { label: 'report:characters', phase: 'Report', schema: SUMMARY }),
])

// ---------- Build ----------
phase('Build')
const [buildVideo, buildChar] = await parallel([
  () => agent(`${CTX}\n\nYOUR TASK: Implement the first real VYORA Video Agent in the VYORA repo (C:/project/vyora), following docs/video/VIDEO_STUDIO_INTEGRATION_PLAN.md and VIDEO_TOOLS_TEST_RESULTS.md (read them first). You OWN exactly: packages/video-engine/**, tools/video-agent/**, and .mcp.json at the repo root. You may add "packages/video-engine" to the root package.json "workspaces" array (change nothing else there) and run "npm install" at the repo root once. Touch nothing else; other agents are building the rest in parallel.
(a) @vyora/video-engine (TypeScript strict, CommonJS build): zod timeline schema (video/image/title/subtitle/audio voice+music+sfx tracks, in/out, transitions, camera moves, text styles from the VYORA brand tokens in packages/design-tokens if present, 1080x1920 default + presets); asset analyzer (ffprobe, scene and silence detection); a rule-based CINEMATIC edit planner (beat-aligned cuts on the music, a duration target, every asset used, smart vertical reframing of landscape clips, an end card); an FFmpeg renderer with a cinematic look (a color grade via an open-licensed or self-authored LUT/curves, subtle film grain, motivated push-ins, tasteful transitions, burned-in brand-style subtitles plus sidecar .srt/.vtt, loudness about -14 LUFS with voice ducking over music); a verifier with an automatic fix-and-re-render loop; local-tool adapters chosen in the plan (TTS, faster-whisper, ComfyUI client for generation), with paid providers only as typed "awaiting configuration" adapters. Unit tests.
(b) tools/video-agent: the CLI "vyora-video" (analyze, plan, render, verify, auto) and an MCP server (stdio, @modelcontextprotocol/sdk) exposing those as tools so Claude Code can drive editing; register it in .mcp.json; a README with exact setup.
(c) PROVE IT: run "vyora-video auto" on ${KIT} into ${LAB}/outputs/vyora-video-agent/: a 30-45 s 1080x1920 cinematic promo with music, voice-over, subtitles, transitions and dynamic cuts. Probe it, LOOK at the frames, iterate until it meets the founder's cinematic bar as well as possible, and log timings with measure.py.
Then update docs/video/VIDEO_STUDIO_IMPLEMENTATION_STATUS.md with what works (with evidence paths) and what is pending.`,
    { label: 'build:video-agent', phase: 'Build', schema: SUMMARY }),
  () => agent(`${CTX}\n\nYOUR TASK: Implement the first real VYORA Character Engine service in the VYORA repo (C:/project/vyora), following docs/characters/CHARACTER_IDENTITY_SYSTEM.md and the test results. You OWN exactly services/character-engine/**. Touch nothing else.
Build a Python service (uv-managed, pinned deps, FastAPI) that the NestJS backend will call as a worker. Endpoints: create/update a character identity profile (JSON schema mirrored in docs), generate appearance concepts, build the canonical reference sheet, generate a scene image with identity conditioning (the method chosen from the tests, driven through the local ComfyUI HTTP API at a configurable URL, using workflow templates you store in the service), check identity consistency (OpenCV YuNet + SFace similarity vs canonical refs with thresholds; outfit continuity via an embedding if chosen), and QC flags (detections for faces/hands/eyes where feasible, plus a human-review-required flag). Paid providers (Kling/Runway/Veo/etc. reference features) appear as typed adapters marked "awaiting configuration". Include pytest tests (unit tests with fixtures; one integration test that runs only when ComfyUI is reachable), a README with setup/run, and an OpenAPI export.
PROVE IT: with ComfyUI running, generate 2 new scenes for the female lead and 2 for the male lead through the service API, run the consistency check, and save the outputs and the check JSON to ${LAB}/outputs/character-engine/. LOOK at them.`,
    { label: 'build:character-engine', phase: 'Build', schema: SUMMARY }),
])

// ---------- Audit ----------
phase('Audit')
const audit = await agent(`${CTX}\n\nYOUR TASK: Adversarially audit the lab's claims. Read C:/project/vyora/docs/video/*.md and docs/characters/*.md. For EVERY claim that a tool ran, rendered, passed or scored a similarity: confirm the referenced files exist under ${LAB}/outputs and that the numbers match. Re-run probe.py on a sample of videos and on the Video Agent output; re-run the similarity script on a sample. Check the license claims of every tool recommended for integration (open the LICENSE file / model card). Run the video-engine unit tests, "vyora-video verify", and the character-engine pytest suite. Fix factual errors directly in the docs, and list each correction under "Audit corrections" at the end of VIDEO_TOOLS_TEST_RESULTS.md and CHARACTER_CONSISTENCY_TEST_RESULTS.md.`,
  { label: 'audit', phase: 'Audit', schema: SUMMARY })

return {
  kit: kitState && kitState.kit,
  named: named.map((n) => ({ key: n.key, exists: n.v && n.v.exists, license: n.v && n.v.license, ran: n.test && n.test.ran, verdict: n.test && n.test.verdict, error: n.error })),
  alternatives: ((alt && alt.results) || []).map((t) => t && { key: t.key, ran: t.ran, verdict: t.verdict, freedomClass: t.freedomClass }),
  characterTests: ((chars && chars.results) || []).map((c) => c && { method: c.method, ran: c.ran, meanSimilarity: c.meanSimilarity, verdict: c.verdict }),
  videoReport, charReport, buildVideo, buildChar, audit,
}
