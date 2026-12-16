export const meta = {
  name: 'dastovia-brand-final',
  description: 'DASTOVIA identity in the chosen Monument style: name check, three logo variants, judge panel, final refinement, motion and brand book',
  phases: [
    { title: 'Name check', detail: 'collisions, public trademark registers, meanings in the launch languages' },
    { title: 'Variants', detail: 'three Monument-style interpretations of DASTOVIA' },
    { title: 'Judging', detail: 'craft, distinctiveness, emotion' },
    { title: 'Final', detail: 'refined identity, motion, exports, brand book' },
  ],
}

const REPO = args.repo
const CTX = `You are part of the Brand Identity & Design Agency of DASTOVIA ("Stories Without Limits"), an international AI-powered vertical short-drama platform: cinematic 9:16 episodic dramas for phones, an AI film studio, 15 languages (English, Russian, Uzbek, Hindi, Chinese, Italian, German, Spanish, French, Arabic, Turkish, Kazakh, Kyrgyz, Japanese, Korean). The bar is a premium international film studio.
HISTORY: the product was called VYORA until 2026-12-16. vyora.tv is somebody else's live streaming service, so the founder chose the new name DASTOVIA (from dastan / doston / destan, "epic tale"). The founder also chose the logo direction "Monument: stone, then cut" out of five (brand/directions/monument-serif: read its CONCEPT.md and look at board.png). That style stays; the letters change. Older documents still say VYORA.
Founder brief: docs/FOUNDER_BRIEF_5_QUALITY_BRANDING_MARKETING.md, section "CREATE A COMPLETE CORPORATE BRAND IDENTITY". Product palette and type: docs/design/BRAND.md, packages/design-tokens/tokens.json.
REPOSITORY (the only place you write): ${REPO} , a git worktree on Windows 11. Never write to C:/project/vyora outside it. No git commands that change state, no "npm install" at the repo root. 16 GB RAM with a GPU job running: one browser at a time, close it.
TOOLING: brand/tools/ (read brand/tools/README.md): font outlining, SVG export to PDF / PNG / ICO, deterministic motion renderer, presentation board.
Craft rules: genuine, editable, hand-constructed vectors on a stated grid; no traced rasters, no AI-generated text. Wordmarks start from OFL fonts converted to outlines and are then customised, with a live-text source beside them. The mark must survive at 16 px and in one colour. The name must read as DASTOVIA at first sight for people who mainly read Cyrillic, Arabic or CJK. Never imitate an existing mark. Never claim legal uniqueness: only a professional search can say that. Paid tools from the brief (Recraft, Ideogram, GPT Image, Illustrator, Figma) are "awaiting configuration".
LOOK at everything you make with the Read tool, judge it honestly and redo weak work.`

const NAME = {
  type: 'object',
  properties: {
    blockers: { type: 'array', items: { type: 'string' } }, collisions: { type: 'array', items: { type: 'string' } }, languageNotes: { type: 'array', items: { type: 'string' } },
    notChecked: { type: 'array', items: { type: 'string' } }, verdict: { type: 'string' }, file: { type: 'string' },
  },
  required: ['blockers', 'collisions', 'languageNotes', 'notChecked', 'verdict', 'file'],
}
const DIR = {
  type: 'object',
  properties: { slug: { type: 'string' }, concept: { type: 'string' }, files: { type: 'array', items: { type: 'string' } }, boardPng: { type: 'string' }, weaknesses: { type: 'string' } },
  required: ['slug', 'concept', 'files', 'boardPng', 'weaknesses'],
}
const VERDICT = {
  type: 'object',
  properties: {
    scores: { type: 'array', items: { type: 'object', properties: { slug: { type: 'string' }, score: { type: 'number' }, strengths: { type: 'string' }, problems: { type: 'string' } }, required: ['slug', 'score', 'strengths', 'problems'] } },
    graft: { type: 'string' },
  },
  required: ['scores', 'graft'],
}
const SUMMARY = { type: 'object', properties: { files: { type: 'array', items: { type: 'string' } }, summary: { type: 'string' }, issues: { type: 'array', items: { type: 'string' } } }, required: ['files', 'summary', 'issues'] }

const nameP = agent(`${CTX}

YOUR TASK: Check the name DASTOVIA before money is spent on it. Load WebSearch and WebFetch via ToolSearch.
1. Exact and near-identical names (Dastovia, Dastovya, Dastavia, Dastova, Dostovia, Destovia, Dastoria...) on the open web, the App Store, Google Play, YouTube, Instagram, TikTok, Telegram, X and company registers that are publicly readable, worst for media, streaming, games and publishing.
2. Public trademark registers you can open without an account (TMview, WIPO Global Brand Database, USPTO, EUIPO, Rospatent, Uzbekistan, Kazakhstan). If a register cannot be queried, say so plainly. Nothing found is not a clearance.
3. Meaning and sound in all 15 launch languages plus Persian, Urdu and Arabic: unfortunate words, slang, religious or political associations, spelling in each script, pronunciation trouble. Cite dictionaries where you can; label the rest UNVERIFIED, native speaker needed.
4. Domains by RDAP: .com .app .tv .net .io .studio .ru .uz .kz .kg .tr; note that registering them is the founder's action.
A blocker is a live product with the same or a confusingly similar name in media or entertainment, or an offensive meaning in a launch market. Append a section "DASTOVIA check, 2026-12-16" to docs/design/NAMING.md with sources and return the result.`, { label: 'name:check', phase: 'Name check', schema: NAME })

phase('Variants')
const VARIANTS = [
  { slug: 'dastovia-lens', angle: 'Lens-led: the 9:16 lens of the Monument direction becomes the ownable idea. The counters of D and O can be that lens; the symbol is a D whose counter is a phone-proportioned lens of light.' },
  { slug: 'dastovia-blade', angle: 'Cut-led: one blade of light crosses the whole word (for example through the A, V and A, or the S and T), so the name looks carved from one block. The symbol is the cut D.' },
  { slug: 'dastovia-page', angle: 'Story-led: the meaning of dastan, an epic told night after night. The D opens like a page, a curtain or a doorway with light behind it, without an obvious book icon.' },
]
const variants = (await parallel(VARIANTS.map((v) => () => agent(`${CTX}

YOUR TASK: Design the variant "${v.slug}" of the DASTOVIA logo in the Monument style. ${v.angle}
You own brand/directions/${v.slug}/ only. Eight letters are long: solve rhythm, the A-S-T and O-V-I-A joins, and legibility at 72 px width on a phone. Watch that no pair of letters fuses into another letter.
Sketch at least 5 symbol ideas and 3 wordmark treatments, look at the contact sheets, refine the best twice. Deliver: svg/ (main, symbol, wordmark, vertical, horizontal, each light, dark and mono; app icon; favicon drawn for 16 px), source/ (live text, construction grid), board.png, and CONCEPT.md (idea, construction, small sizes, how it differs from marks you can name, doubts). No motion yet.`, { label: `variant:${v.slug}`, phase: 'Variants', schema: DIR })))).filter(Boolean)
if (!variants.length) return { name: await nameP, error: 'no variants delivered' }

phase('Judging')
const verdicts = (await parallel([
  { key: 'craft', focus: 'CRAFT: geometry, rhythm, legibility of the full name at 72, 96 and 120 px wide, 16 / 24 / 48 px symbols, one-colour strength, icon visibility on black and white home screens, use on top of video. Render small sizes yourself.' },
  { key: 'distinct', focus: 'DISTINCTIVENESS AND RISK: compare with existing D marks in media, streaming, film and technology that you can find and open (Disney, Dolby, Deezer, Dailymotion, Discovery, DreamWorks, Dior and others); is it ownable or a generic luxury serif. Not a legal clearance.' },
  { key: 'brand', focus: 'EMOTION AND AUDIENCE: premium film studio for romance, revenge and mystery; first-sight reading of the name by readers of Cyrillic, Arabic, Devanagari and CJK; memorability.' },
].map((l) => () => agent(`${CTX}

YOUR TASK: Judge the variants independently through one lens. ${l.focus}
Open every board and the symbol and wordmark exports. Score 0-100 with concrete strengths and problems. Don't edit files.
VARIANTS: ${JSON.stringify(variants)}`, { label: `judge:${l.key}`, phase: 'Judging', schema: VERDICT })))).filter(Boolean)
const totals = {}
for (const v of verdicts) for (const s of v.scores || []) (totals[s.slug] = totals[s.slug] || []).push(s.score)
const ranking = Object.entries(totals).map(([slug, xs]) => ({ slug, average: xs.reduce((a, b) => a + b, 0) / xs.length, votes: xs.length })).sort((a, b) => b.average - a.average)
log(`Ranking: ${ranking.map((r) => `${r.slug} ${r.average.toFixed(1)}`).join(', ')}`)

phase('Final')
const final = await agent(`${CTX}

YOUR TASK: You are the creative director. Ranking: ${JSON.stringify(ranking)}. Verdicts: ${JSON.stringify(verdicts).slice(0, 24000)}
Refine the top-ranked variant into the final DASTOVIA identity in brand/final/ (you own brand/final/ and docs/brand/): fix every valid problem, graft what helps from the others. Deliver the complete set the brief lists: main, secondary, symbol, wordmark, monogram, horizontal and vertical logos in light, dark, monochrome and transparent versions; app icon for web, Android (adaptive, foreground and background) and iOS; favicon; SVG, PDF and PNG; avatars and cover templates for Instagram, YouTube, TikTok, Facebook, X and Telegram at their current sizes; a Cyrillic (Дастовия) and an Arabic (داستوفيا) companion wordmark if you can draw them well, otherwise say they need a type designer.
Then write brand/final/CONCEPT.md and docs/brand/DIRECTIONS.md (the five original directions and the three DASTOVIA variants as the record of the decision: scores, weaknesses, founder's choices with dates, what still needs a lawyer). Mark the files "direction and name chosen by the founder; final drawing awaiting founder approval". Look at every asset.`, { label: 'final:identity', phase: 'Final', schema: SUMMARY })

const [motion, book] = await parallel([
  () => agent(`${CTX}

YOUR TASK: Make the DASTOVIA motion identity from brand/final/ (you own brand/final/motion/): animated logo about 2.5 s, intro about 4 s, outro about 3 s, at 1080x1920 and 1920x1080, plus a 1.2 s sting for the start of a short clip and a transparent-background version of the animated logo. The earlier films were judged flat: bring in light, depth, texture and film grain (volumetric beam, shallow focus, dust, specular edges on stone), by canvas, WebGL or layered SVG and FFmpeg, and keep the logo geometry exact at the end frame. Keep the key moment readable with sound off. If you can synthesise a short original sound logo with FFmpeg or Python, add it and say how it was made; otherwise leave it silent. Files under 2 MB each where possible. Extract frames, look at them, and iterate until it feels like a film studio.`, { label: 'final:motion', phase: 'Final', schema: SUMMARY }),
  () => agent(`${CTX}

YOUR TASK: Write docs/brand/BRAND_BOOK.md for DASTOVIA from brand/final/, with every chapter brief 5 lists (concept, mission, positioning, personality, logo construction, safe area, minimum sizes, incorrect usage, primary and secondary colours with codes, typography, heading hierarchy, graphic elements, iconography, photography style, motion design, UI visual language, social media guidelines), illustrated with files from brand/final/. Draw the construction, safe-area and misuse plates as SVG in docs/brand/plates/. Stay consistent with docs/design/BRAND.md and tokens.json; if the identity needs token changes, list them exactly under "Token changes" with contrast ratios. You own docs/brand/BRAND_BOOK.md and docs/brand/plates/.`, { label: 'final:book', phase: 'Final', schema: SUMMARY }),
])

return { name: await nameP, variants, ranking, verdicts, final, motion, book }
