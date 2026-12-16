export const meta = {
  name: 'vyora-claude-design',
  description: 'VYORA visual design in Claude Design: Design System artifact, then 8 design canvases drawing every screen',
  phases: [
    { title: 'Design System', detail: 'VYORA Design System artifact from repo tokens, brand book, logos, components' },
    { title: 'Canvases', detail: 'viewer app, web, studio, admin canvases (parallel)' },
  ],
}

const SCRATCH = (args && args.scratch) || 'C:/project/vyora/.dev/claude-design'
const CTX = `You are a senior product designer on VYORA ("Stories Without Limits"): an international AI-powered vertical short-drama platform. It has a TikTok-style 9:16 feed, ReelShort-style episodic dramas with coins, rewarded ads and premium unlocks, a Creator Studio (AI film production) and a Super Admin. Repo: C:/project/vyora. Today is 2026-12-16.
The founder asked that the visual design be made in Claude Design, which now lives in Claude as artifact types. You publish with the claude-artifacts MCP tools. If they are deferred, load them with ToolSearch, for example "select:mcp__claude-artifacts__describe_type,mcp__claude-artifacts__create_from_type,mcp__claude-artifacts__publish_files,mcp__claude-artifacts__read_file,mcp__claude-artifacts__list_files,mcp__claude-artifacts__upload_asset,mcp__claude-artifacts__copy_file,mcp__claude-artifacts__edit_version,mcp__claude-artifacts__get_artifact". Follow the artifact type's instructions exactly. Read them with describe_type (instructions + the reference files they name). The server's "tool_spelling" note maps the type's tool words onto these tools.
Sources of truth in the repo (read them; never contradict them): docs/design/BRAND.md, docs/design/NAVIGATION.md, docs/design/SCREENS.md, docs/design/COMPONENTS.md, docs/design/USER_FLOWS.md, packages/design-tokens/tokens.json, docs/design/logo/*.svg, docs/PRODUCT_REQUIREMENTS.md, docs/BUSINESS_RULES.md. The founder brief, docs/FOUNDER_BRIEF.md section 7, defines the visual direction: cinematic dark interface, premium, excellent readability, immersive 9:16 video, elegant typography, restrained motion, mobile-first, accessible. Avoid generic admin templates, excessive gradients, glassmorphism, clutter and emoji. Never copy TikTok, ReelShort or Netflix designs or assets.
IMAGERY (founder feedback: the product must look CINEMATIC and PHOTOREAL, never flat or illustrative): before drawing, check whether C:/project/vyora-lab/kit-cinematic/photos/ and C:/project/vyora-lab/kit-cinematic/characters/ contain images. These are photoreal stills of VYORA's original adult test-series cast, generated locally for this purpose; read kit-cinematic/README.md. If they exist, upload the best ones as assets (upload_asset) and use them for posters, feed video frames, series heroes, thumbnails and character cards. Never use flat illustrations as stand-ins for video or posters. If they don't exist yet, use picture slots labeled with the intended shot (e.g. "Poster: rain-soaked city night, female lead").
Content rules: no lorem ipsum. Use original sample VYORA content: invented original series titles, loglines and characters are fine because they are design content. Any figure in an admin or analytics design must be visibly tagged "Sample data". Prices come from docs/BUSINESS_RULES.md where defined, else use a [PRICE] placeholder.
Work only inside your own scratch folder, given below. Never edit repo files. You are a background agent, so nobody can answer questions: decide and build.\nRESUME RULE (saves tokens on reruns): before working, check whether YOUR assigned output files already exist and are complete (not truncated, and they cover the whole task). If they do, do NOT redo the work: read them and return the structured result from them. If they're partial, finish only what is missing.`

const DS_SCHEMA = {
  type: 'object',
  properties: {
    slug: { type: 'string' }, url: { type: 'string' }, version: { type: 'string' },
    namespace: { type: 'string', description: 'bundle global name, or empty if no bundle' },
    components: { type: 'array', items: { type: 'string' } },
    notes: { type: 'string' },
  },
  required: ['slug', 'url', 'version', 'namespace', 'components', 'notes'],
}
const CANVAS_SCHEMA = {
  type: 'object',
  properties: {
    slug: { type: 'string' }, url: { type: 'string' }, title: { type: 'string' },
    artboards: { type: 'array', items: { type: 'string' } },
    notDone: { type: 'array', items: { type: 'string' }, description: 'assigned screens not drawn, with reason' },
    notes: { type: 'string' },
  },
  required: ['slug', 'url', 'title', 'artboards', 'notDone', 'notes'],
}

phase('Design System')
const ds = await agent(`${CTX}

YOUR TASK: Create the "VYORA Design System" artifact from the Design System artifact type (slug 23336be2-ea67-47fa-abc1-ead8c645a326). First read its instructions with describe_type, then its references artifact-type/reference/format.md, craft.md, cover.md and from-code.md, since we build from this codebase. Create it ONCE with create_from_type and the title "VYORA Design System".
Build FROM the repo's real sources:
- Tokens: convert packages/design-tokens/tokens.json into the list-shaped tokens.json the page reads. Cover color themes (dark first; light only if the source has one), type (Google-hosted families named in type.families; no font files needed), spacing, radius, shadow, plus other families in list shape. Give every token a usage note.
- Brand book: write README.md from docs/design/BRAND.md, covering content fundamentals, voice, visual foundations and iconography, with real examples and usage rules that name tokens.
- Assets: upload the logo SVGs from docs/design/logo/ to a "Logos" asset group, with a group README.
- Components: from docs/design/COMPONENTS.md, build the core families as a real bundle (React 18 from the listed libraries; one classic script assigning window.VyoraDS) with types, a README and a live preview each. At minimum: Button, IconButton, Chip, Badge, Input, Tabs, SeriesPosterCard, EpisodeTile, ContinueWatchingCard, CoinBalance, PriceTag, LockedEpisodeSheet, PlayerOverlay (side action rail + progress + subtitle/audio buttons), StatCard, DataTable, JobStatusPill, EmptyState. If the bundle can't be made to work, ship the token and README system with previews drawn in plain HTML/CSS, and say so.
- Write the Cover last, following cover.md.
Write files under ${SCRATCH}/ds/ and publish as the type's instructions say (publish_files in patch mode; the index project/design-system.json goes in the LAST call). Check text contrast is at least 4.5:1 in every preview.
Return the artifact slug, url, latest version, bundle namespace, the component list and notes on what you assumed or left out.`, { label: 'design-system', phase: 'Design System', schema: DS_SCHEMA })

if (!ds || !ds.slug) {
  log('Design System agent failed; canvases will not start.')
  return { ds }
}
log(`Design System ready: ${ds.url}`)

const CANVASES = [
  { key: 'viewer-watch', title: 'VYORA · Viewer app — Watch & discover', kind: 'phone (390×844 artboards)', screens: 'landing/onboarding (first launch, language pick), Home, For You vertical feed (with side action rail: like, favorite, share, follow, report; series title + episode chip + next-episode affordance), full-screen player (controls visible state, subtitles + audio-language sheet, playback speed), end-of-episode / next-episode card, Series details, Episode list sheet (free/locked/unlocked/premium states per episode), Locked episode sheet (unlock with coins / watch an ad / go Premium, showing the balance), Trending, Explore + genre categories, Search (empty, typing, results, no results), loading/offline/error states for the feed' },
  { key: 'viewer-account', title: 'VYORA · Viewer app — Account, coins & rewards', kind: 'phone (390×844 artboards)', screens: 'Coin wallet (balance split purchased/bonus, transaction history), Coin purchase (pack ladder, store-billing sheet), Premium subscription (weekly/monthly/annual plans, benefits, restore purchases, terms), Rewards hub (daily check-in streak, tasks list), Rewarded-ad flow (voluntary opt-in prompt, ad playing placeholder frame, verifying, reward granted exactly once, daily cap reached), Profile, Watch history, My List / Favorites, Continue watching, Notifications, Language settings (app language + preferred audio/subtitle language), Account settings (incl. delete account, data export, parental/age settings), Login, Registration (with guest-progress merge consent), Password recovery (request, email sent, reset), Report content & Support' },
  { key: 'web', title: 'VYORA · Web', kind: 'desktop PAGES (1440 wide, expand fill) plus 2-3 phone-width variants', screens: 'Marketing landing page (hero, how it works, genres, premium, app download, footer with legal links), Web feed on desktop (centered 9:16 player, left navigation rail, right panel with series info + episodes), Series page desktop, Episode unlock modal desktop, Wallet & coin purchase desktop (web checkout), Premium page desktop, Search & explore desktop, Sign in / sign up desktop, Profile & history desktop' },
  { key: 'studio-story', title: 'VYORA · Creator Studio — Story & characters', kind: 'desktop PAGES (1440 wide, expand fill)', screens: 'Production overview (projects board with pipeline stage per project), New series wizard (idea -> genre/audience -> episodes/length -> languages -> budget), AI screenwriter (Claude prompt panel + generated outline/episodes with approve/regenerate), Story editor (screenplay with scenes/dialogue), Story Bible (synopsis, characters, locations, timeline, continuity rules, previous-episode summaries), Character library, Character reference manager (face/turnaround references, clothing presets, voice profile, consent status), Location library, Scene editor (structured scene fields from brief 12.5: location, characters, duration, dialogue, framing, camera movement, lighting, style, references, prompt, audio needs, continuity, selected model, estimated cost, status), Storyboard, Shot list, Prompt editor (versioned templates, variables, model target)' },
  { key: 'studio-production', title: 'VYORA · Creator Studio — Production & publishing', kind: 'desktop PAGES (1440 wide, expand fill)', screens: 'Video generation (per-shot queue, model picker with capabilities/cost/latency, generate/regenerate one scene, results compare), Voice casting (character voice profiles, consent records), Audio studio (dialogue/music/SFX/ambience tracks, loudness), Dubbing (language versions matrix per episode with status), Lip sync (per-language, supported/unsupported per provider), Subtitle editor (timed cues, per language), Editing timeline (scenes on a timeline, intro/outro), Rendering queue, Quality review (QC checks: black frames, sync, clipping, missing dialogue, subtitle timing; approve/reject with notes), Production costs (per scene/episode/language, budget vs actual), Publishing (schedule, free-episode rule, coin price, languages ready, final approval), Generation history (all jobs, provider, cost, duration, retries, failures)' },
  { key: 'admin-platform', title: 'VYORA · Super Admin — Platform & content', kind: 'desktop PAGES (1440 wide, expand fill)', screens: 'Executive dashboard (DAU/MAU, watch time, revenue, AI cost, margin, all tagged Sample data), Users (search, filters, table), User detail (profile, roles, subscriptions, wallet history, reports, suspend/restore with audit reason), Guests, Roles & permissions matrix, Series management, Episodes management (bulk upload, free/locked config, coin price, language versions, schedule/unpublish), Categories, Languages, Moderation queue, Copyright management (records, DMCA takedowns), Notifications (campaigns), Reports, Audit logs, Platform settings' },
  { key: 'admin-ai', title: 'VYORA · Super Admin — AI & media', kind: 'desktop PAGES (1440 wide, expand fill)', screens: 'AI providers (status: connected / awaiting configuration / error, test connectivity), AI models registry (capabilities: aspect ratios, duration, resolution, audio, references, pricing, rate limits, regions; enable/disable), API keys (masked, rotate, never shown in full), Generation settings (task-type -> default model + fallback chain, routing mode quality/economy/speed, cost limits, max attempts), Prompt templates (versioned), Production jobs (queue with status, retries, costs), Video assets library, Storage usage, CDN / delivery (bandwidth, playback failures)' },
  { key: 'admin-business', title: 'VYORA · Super Admin — Business & finance', kind: 'desktop PAGES (1440 wide, expand fill)', screens: 'Coin economy (packs & prices per store/region, free-episode defaults, unlock prices, ledger explorer), Rewards (daily bonus, tasks, referral caps), Advertising (placements, providers, frequency caps, regions, SSV verification stats), Subscriptions (plans, active subscribers, grace/hold states), Payments (provider events, test vs live toggle clearly separated), Refunds & chargebacks (clawback effects), Revenue (by source, by series, by language; CSV export), Production expenses (AI, storage, CDN, infra), Profitability (gross margin, operating profit estimate per series and period)' },
]

phase('Canvases')
const canvases = await parallel(CANVASES.map((c) => () => agent(`${CTX}

YOUR TASK: Design the canvas "${c.title}". Use the Design canvas artifact type (slug bcd2878f-a88d-4094-a616-8e39d8a5fd8a). First read its instructions with describe_type, then its references artifact-type/reference/format.md, craft.md and design-system-components.md. Create the canvas ONCE with create_from_type and the exact title "${c.title}".
DESIGN SYSTEM: use the "VYORA Design System" artifact, slug ${ds.slug}, url ${ds.url}. The orchestrator names it, so skip the list lookup and don't ask. Read its project/README.md and project/tokens.json, then INSTALL it as the type's Creating step 4 says: copy tokens.json with copy_file from slug ${ds.slug}, and add the designSystems record. ${ds.namespace ? `It has a component bundle (window.${ds.namespace}): MOUNT its real components where they fit, following design-system-components.md.` : 'It has no component bundle: draw components in artboard markup using its tokens.'}
FORMAT: ${c.kind}. Group artboards into canvas pages and rows by flow, with title notes over each row. Each artboard gets a clear title.
SCREENS TO DRAW (every one, a real design, not a wireframe): ${c.screens}.
Take the layout, controls, states and copy from docs/design/SCREENS.md and NAVIGATION.md. Every control must look like what it does. Show the important states (loading, empty, error, locked, permission denied) as extra artboards where SCREENS.md calls for them. Use 44px+ touch targets, AA contrast and real accessible elements.
Process: write files under ${SCRATCH}/${c.key}/ and publish exactly as the type says: project/canvas.json and the first artboard first, then ONE artboard file per publish, each call using the base_version from the previous result. Then do the "Checking a new canvas" pass and fix real faults in one publish.
Return slug, url, title, the artboard list, any assigned screens not drawn (with the reason) and notes.`, { label: `canvas:${c.key}`, phase: 'Canvases', schema: CANVAS_SCHEMA })))

return { ds, canvases: canvases.map((r, i) => r || { key: CANVASES[i].key, failed: true }) }
