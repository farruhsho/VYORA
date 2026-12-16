export const meta = {
  name: 'vyora-brand',
  description: 'VYORA corporate identity (brief 5): vector tooling, five logo directions with animations, judge panel, refined winner and brand book',
  phases: [
    { title: 'Tooling', detail: 'font outlining, SVG export to PDF/PNG/ICO, deterministic motion renderer' },
    { title: 'Directions', detail: 'five distinct creative directions, each a full logo set with motion' },
    { title: 'Judging', detail: 'three independent lenses score all five' },
    { title: 'Brand book', detail: 'refine the recommended direction, write the brand book, final exports' },
  ],
}

const REPO = (args && args.repo) || 'C:/project/vyora'
const CHOICE = (args && args.choice) || 'no choice yet: refine the top-ranked direction and mark it as a recommendation'
const CTX = `You are part of the AI Brand Identity & Design Agency of VYORA ("Stories Without Limits"), an international AI-powered vertical short-drama platform: cinematic 9:16 episodic dramas for phones, an AI film studio, 15 languages. The bar is a premium international film studio. Founder brief: docs/FOUNDER_BRIEF_5_QUALITY_BRANDING_MARKETING.md (section "CREATE A COMPLETE CORPORATE BRAND IDENTITY"). Existing work: docs/design/BRAND.md (direction "The Vertical Cut", palette, type), docs/design/logo/*.svg, packages/design-tokens/tokens.json, docs/design/NAMING.md. The name VYORA is provisional.
REPOSITORY (the only place you write): ${REPO} , a git worktree on Windows 11. Never write to C:/project/vyora outside it. No git commands that change state, no "npm install" at the repo root. The machine has 16 GB RAM and little is free: run one browser at a time and close it.
Craft rules: logos are genuine, editable, hand-constructed vectors on a stated grid. No raster images traced or embedded, no gradients needed for the mark to work, no AI-generated text. Wordmarks come from OFL-licensed fonts converted to outlines and then customised (cut, joined, respaced), with a live-text source file beside them. The mark must survive at 16 px and in one colour. Never imitate an existing company's mark (TikTok, ReelShort, Netflix, Vimeo, Viki, YouTube, Viu and other V-marks in particular). Never claim a mark is legally unique: only a formal trademark search can say that.
Paid tools the brief names (Recraft, Ideogram, GPT Image, Illustrator, Figma) are not available: say "awaiting configuration" and do the work with real vector construction instead.
LOOK at everything you make: export a PNG and open it with the Read tool, judge it honestly and redo weak work. The first idea is never the final one.`

const DIR = {
  type: 'object',
  properties: {
    slug: { type: 'string' }, name: { type: 'string' }, concept: { type: 'string' }, files: { type: 'array', items: { type: 'string' } },
    boardPng: { type: 'string' }, fonts: { type: 'string' }, palette: { type: 'string' }, weaknesses: { type: 'string' },
  },
  required: ['slug', 'name', 'concept', 'files', 'boardPng', 'fonts', 'palette', 'weaknesses'],
}
const VERDICT = {
  type: 'object',
  properties: {
    scores: { type: 'array', items: { type: 'object', properties: { slug: { type: 'string' }, score: { type: 'number', description: '0-100' }, strengths: { type: 'string' }, problems: { type: 'string' } }, required: ['slug', 'score', 'strengths', 'problems'] } },
    winner: { type: 'string' }, graft: { type: 'string', description: 'ideas from runners-up worth adding to the winner' },
  },
  required: ['scores', 'winner', 'graft'],
}
const SUMMARY = { type: 'object', properties: { files: { type: 'array', items: { type: 'string' } }, summary: { type: 'string' }, issues: { type: 'array', items: { type: 'string' } } }, required: ['files', 'summary', 'issues'] }

phase('Tooling')
const tools = await agent(`${CTX}

YOUR TASK: Build the shared brand tooling in brand/tools/ (you own this folder), used by five designers right after you. Keep it small and reliable.
1. outline: text + OFL font -> SVG path outlines, with per-glyph access so designers can cut and join letters (Python fontTools in an isolated uv venv under brand/tools/.venv, gitignored; fonts downloaded from the official google/fonts GitHub repo into brand/fonts/ with their OFL licence files).
2. export: one master SVG -> PDF (vector), transparent PNGs at given sizes, favicon.ico and the app-icon sizes for web, Android and iOS. Use the system Chrome through playwright-core or @playwright/test already in node_modules (channel "chrome"), or another tool that needs no global install. Verify the PDF is vector, not a bitmap.
3. motion: render a deterministic HTML/SVG animation (the page exposes window.renderFrame(seconds)) frame by frame to MP4 (H.264, yuv420p) and WebM with alpha, through FFmpeg on PATH. Any size and fps.
4. board: compose a presentation PNG from a set of SVGs (light, dark, mono, small sizes, icon on a phone home screen).
Prove every command on the existing docs/design/logo/vyora-symbol.svg, look at the outputs, then delete the test files. Write brand/tools/README.md with exact commands and brand/.gitignore.`, { label: 'brand:tooling', phase: 'Tooling', schema: SUMMARY })
if (!tools) return { error: 'tooling agent failed' }

const DIRECTIONS = [
  { slug: 'vertical-cut', angle: 'Evolve the existing direction "The Vertical Cut" from docs/design/BRAND.md: the 9:16 frame and the editor\'s cut as one gesture. Keep its palette and tokens; make the mark stronger than it is today.' },
  { slug: 'open-aperture', angle: 'Light and lens: an aperture or a beam that opens, film light as the metaphor for story. Think of a title sequence, not a camera-app icon.' },
  { slug: 'endless-thread', angle: 'Continuity: one unbroken line that turns into V and on into the next episode; serial storytelling without end. Monoline or ribbon logic with strict geometry.' },
  { slug: 'monument-serif', angle: 'A classic film-studio wordmark: typography first, a sharp high-contrast or flared letterform system for VYORA, with a monogram that could close a film\'s end credits.' },
  { slug: 'many-voices', angle: 'International and multilingual: forms that echo several writing systems (Latin, Cyrillic, Arabic, Devanagari, CJK stroke logic) resolving into one sign, with no flags and no globe.' },
]
phase('Directions')
const directions = (await parallel(DIRECTIONS.map((d) => () => agent(`${CTX}

YOUR TASK: Design creative direction "${d.slug}". ${d.angle}
Tooling is ready: read brand/tools/README.md. You own brand/directions/${d.slug}/ only.
Process: sketch at least 6 different symbol ideas as quick SVGs, export a contact sheet, look at it, pick the strongest, refine it twice. Then deliver in svg/: main logo, secondary logo, symbol, wordmark, monogram, horizontal, vertical, each in light, dark, monochrome and transparent versions where it makes sense (share one construction, do not redraw), app icon, favicon. Also source/ (live-text SVG and construction grid), export/ (PDF, PNG, ICO), motion/ (animated logo about 2.5 s, intro about 4 s, outro about 3 s as HTML sources plus rendered MP4 at 1080x1920; each MP4 under 1.5 MB), board.png, and CONCEPT.md: idea, construction, clear space, minimum sizes, palette with hex codes and contrast, typography, motion principle, misuse, how the symbol differs from known V-marks you can name, and what you are unsure about.
Return the structured result.`, { label: `direction:${d.slug}`, phase: 'Directions', schema: DIR })))).filter(Boolean)
log(`${directions.length} of ${DIRECTIONS.length} directions delivered`)
if (!directions.length) return { tools, error: 'no directions delivered' }

phase('Judging')
const LENSES = [
  { key: 'craft', focus: 'CRAFT AND USE: geometry, optical balance, spacing, legibility at 16, 24 and 48 px, one-colour strength, app-icon presence on light and dark home screens, behaviour on top of video. Render the small sizes yourself and look.' },
  { key: 'distinct', focus: 'DISTINCTIVENESS AND RISK: how close each mark is to existing media, streaming and tech marks (search the web for V-logos in media and entertainment and compare descriptions and images you can open), generic-ness, whether it could be confused in an app store. State that this is not a trademark clearance.' },
  { key: 'brand', focus: 'BRAND AND EMOTION: does it feel like a premium international film studio for cinematic romance, revenge and mystery dramas; does it work across 15 languages and cultures; is the motion cinematic; would a viewer remember it after one intro.' },
]
const verdicts = (await parallel(LENSES.map((l) => () => agent(`${CTX}

YOUR TASK: Judge the five directions independently. Lens: ${l.focus}
Open every board, the symbol and wordmark exports, and frames from every motion file (extract 3 frames each with FFmpeg into a temp folder). Score each 0-100 on your lens only, with concrete strengths and problems. Don't edit files.
DIRECTIONS: ${JSON.stringify(directions)}`, { label: `judge:${l.key}`, phase: 'Judging', schema: VERDICT })))).filter(Boolean)

const totals = {}
for (const v of verdicts) for (const s of v.scores || []) (totals[s.slug] = totals[s.slug] || []).push(s.score)
const ranking = Object.entries(totals).map(([slug, xs]) => ({ slug, average: xs.reduce((a, b) => a + b, 0) / xs.length, votes: xs.length })).sort((a, b) => b.average - a.average)
log(`Ranking: ${ranking.map((r) => `${r.slug} ${r.average.toFixed(1)}`).join(', ')}`)

phase('Brand book')
const book = await agent(`${CTX}

YOUR TASK: You are the creative director. The judges ranked the directions: ${JSON.stringify(ranking)}. Verdicts: ${JSON.stringify(verdicts).slice(0, 30000)}
THE FOUNDER HAS CHOSEN: ${CHOICE}. This is final, whatever the ranking says.
1. Refine the chosen direction in brand/final/ (you own brand/final/ and docs/brand/): fix every valid problem the judges named, graft the runner-up ideas that help, and re-export the full set (SVG, PDF, PNG, transparent PNG, ICO, app-icon sizes, animated logo, intro, outro, social avatars and cover templates for Instagram, YouTube, TikTok, Facebook, X and Telegram at their current sizes).
2. Write docs/brand/BRAND_BOOK.md with every chapter the brief lists (concept, mission, positioning, personality, logo construction, safe area, minimum sizes, incorrect usage, primary and secondary colours with codes, typography, heading hierarchy, graphic elements, iconography, photography style, motion design, UI visual language, social media guidelines). Stay consistent with docs/design/BRAND.md and tokens.json. If the winner needs token changes, list the exact changes under "Token changes" instead of editing the tokens package.
3. Write docs/brand/DIRECTIONS.md: the five directions side by side as the record of the decision, with board paths, scores, honest weaknesses, the founder's choice and date (2026-12-16), and what still needs a lawyer (trademark search). Mark the refined final files "direction chosen by the founder; refined version awaiting founder approval".
Look at every final asset before you finish.`, { label: 'brand:book', phase: 'Brand book', schema: SUMMARY })

return { tools, directions, ranking, verdicts, book }
