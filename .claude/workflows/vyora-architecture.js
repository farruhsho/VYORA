export const meta = {
  name: 'vyora-architecture',
  description: 'VYORA: finish architecture for briefs 1-5 - schema amendment, contracts package, architecture docs, build plan, model research refresh, adversarial review and fixes',
  phases: [
    { title: 'Amend', detail: 'schema + SQL for briefs 3, 4 and 5; user flows; model research refresh' },
    { title: 'Contracts', detail: 'contracts core, then four domain groups; ARCHITECTURE.md and DATABASE.md' },
    { title: 'Plan', detail: 'IMPLEMENTATION_PLAN.md with exclusive file ownership' },
    { title: 'Review', detail: 'three adversarial reviewers, then one fixer' },
  ],
}

const REPO = (args && args.repo) || 'C:/project/vyora'
const CTX = `You are part of the VYORA engineering team. VYORA ("Stories Without Limits") is an international AI-powered vertical short-drama platform: a TikTok-style vertical feed, episodic dramas unlocked by coins, rewarded ads or premium, an AI film production studio, multilingual dubbing, a configurable AI model gateway, a marketing department and a Super Admin. One NestJS backend, one Next.js web app (viewer /, studio /studio, admin /admin), one Flutter app.
REPOSITORY (the only place you write): ${REPO} . It is a git worktree; never write to C:/project/vyora outside of it. Windows 11; in bash use forward slashes. Never run git commands that change state (no commit, no checkout, no stash): the orchestrator commits. Don't run "npm install".
The machine has 16 GB RAM and little of it is free: no heavy parallel builds.
Read large documents by headings and line ranges (grep first), not end to end. Founder briefs: docs/FOUNDER_BRIEF.md, _2_VIDEO_TOOLS, _3_SECURITY_SCALE_SEO_GROWTH, _4_CHARACTER_IDENTITY, _5_QUALITY_BRANDING_MARKETING. Requirements: docs/PRODUCT_REQUIREMENTS.md (PRD) and docs/BUSINESS_RULES.md (BR-xxx). Screens: docs/design/SCREENS.md, NAVIGATION.md. Settled decisions: docs/DECISIONS.md (do not re-decide them). Research: docs/research/*.md, docs/RESEARCH_REPORT.md. Today is 2026-12-16.
Rules: never fake functionality; a paid or unconnected integration is built as a typed adapter that reports "awaiting configuration". Never invent facts about third-party products: cite the source URL or label the claim UNVERIFIED. Write English in the repo. Keep prose tight; do not pad documents.
RESUME RULE: before working, check whether your assigned files already exist and are complete. Finish only what is missing.`

const STACK = `FIXED STACK: npm workspaces; NestJS 11 + TypeScript 5.9 + Prisma 6.19 (prisma-client-js) + PostgreSQL 17; pg-boss 10 jobs on the same Postgres; no Redis required at launch, but cache access goes through a small CacheService interface with an in-memory implementation now and a Redis adapter for multi-instance deployments; Next.js 16.5 App Router + React 19 + Tailwind 4; Flutter 3.38 + Riverpod + go_router; packages/contracts (zod 4, CommonJS build). REST under /api/v1, cursor pagination, error envelope {error:{code,message,details?,requestId}}. Auth: argon2id, 15-minute JWT access token, rotating hashed refresh tokens with reuse detection, httpOnly cookies + CSRF double-submit on web, bearer on mobile, device-bound guest sessions, TOTP MFA. Money: integer minor units; coins integers; append-only ledger; row locks; idempotency keys; is_test segregation. Media: storage adapter (local / R2) and stream adapter (FFmpeg HLS / Cloudflare Stream); playback only with a short-lived token issued after the server-side access resolver. AI gateway: capability-declaring registry in the DB, encrypted credentials, bounded attempts, cost accounting. IDs uuid(7); snake_case tables and columns via @@map/@map.`

const SUMMARY = {
  type: 'object',
  properties: {
    files: { type: 'array', items: { type: 'string' } },
    summary: { type: 'string' },
    decisions: { type: 'array', items: { type: 'string' } },
    openIssues: { type: 'array', items: { type: 'string' } },
  },
  required: ['files', 'summary', 'decisions', 'openIssues'],
}
const FINDINGS = {
  type: 'object',
  properties: {
    findings: { type: 'array', items: { type: 'object', properties: {
      id: { type: 'string' }, severity: { type: 'string', enum: ['critical', 'major', 'minor'] }, location: { type: 'string' },
      problem: { type: 'string' }, failureScenario: { type: 'string' }, fix: { type: 'string' },
    }, required: ['id', 'severity', 'location', 'problem', 'failureScenario', 'fix'] } },
  },
  required: ['findings'],
}
const PLAN = {
  type: 'object',
  properties: {
    packages: { type: 'array', items: { type: 'object', properties: {
      id: { type: 'string' }, title: { type: 'string' }, wave: { type: 'integer' }, area: { type: 'string', enum: ['backend', 'web', 'mobile', 'docs', 'infra'] },
      owns: { type: 'array', items: { type: 'string' } }, dependsOn: { type: 'array', items: { type: 'string' } }, objective: { type: 'string' },
    }, required: ['id', 'title', 'wave', 'area', 'owns', 'dependsOn', 'objective'] } },
    sharedFiles: { type: 'array', items: { type: 'string' } },
    risks: { type: 'array', items: { type: 'string' } },
  },
  required: ['packages', 'sharedFiles', 'risks'],
}

// ---------- Amend ----------
phase('Amend')
const schemaP = agent(`${CTX}

${STACK}

YOUR TASK: You are the Chief Software Architect. apps/backend/prisma/schema.prisma (161 models) and apps/backend/prisma/sql/001_integrity.sql cover brief 1 and are proven to apply to PostgreSQL 17. AMEND them for briefs 3, 4 and 5. You exclusively own these two files. First list the models and read the ones you will touch; reuse and extend what exists (there are already Character, CharacterReference, CharacterProviderAsset, VoiceProfile, GateApproval, QcReport, AiModel, RiskFlag, ReconciliationRun, ExpenseRecord, MfaRecoveryCode...) instead of adding duplicates.
Cover, keeping each addition as small as it can be while still representing the requirement:
1. SECURITY (brief 3.1): TOTP MFA enrolment, device and session management, upload scans (status + result per uploaded asset), abuse and bot signals, fraud flags, payment reconciliation, login attempts / lockout if not already representable.
2. AI ISOLATION (3.2): per-user quotas, global spending limits, queue priority, dead-letter records, cancellation, provider circuit state. Reuse AiBudget / AiModelCircuit where they already fit.
3. SEO (3.3): public slugs (unique, with a redirect history), localized SEO metadata per entity and language, a translation quality gate that decides indexability (noindex by default for unreviewed machine translation), editorial pages, and imported search performance rows (Search Console / Bing) per date, page, country, query language.
4. MARKETING (3.4 and brief 5): social accounts (encrypted tokens, owner, status awaiting connection), campaigns, content calendar, posts and per-platform variants, approvals with an explicit founder-authorised automation switch, media library, UTM links and click events, attribution of registrations / first views / purchases to a campaign, marketing spend, post metrics imported by date, and controlled experiments (variants of thumbnail / poster / trailer opening / caption / publish time with exposure and outcome counts).
5. CHARACTER IDENTITY (brief 4): versioned immutable identity profiles with states draft / candidate / approved / locked / superseded, the reference set by kind (front, three-quarter, profile, full body, expression, neutral light, outfit, scene), wardrobe, per-scene continuity state (outfit, hair, injuries, objects, emotional state), consistency check results with the method, score, threshold and verdict, and voice identity per language. A locked identity must not change silently: enforce it with a trigger.
6. QUALITY DIRECTOR and MODEL EVALUATION (brief 5): quality reviews per shot / scene / episode with the stage (draft, director review, premium, technical QA, mastering), per-criterion scores, the reviewer (model or human), verdict and the regeneration it triggered; benchmark suites, benchmark prompts, runs and per-criterion results per model with date, cost and latency; dated per-task recommendations.
7. BRANDING (brief 5): brand kits and their versions (corporate and per production), and brand / promo assets with project id, asset kind, version, creation model, prompt, dimensions, format, brand version, licensing information and approval status.
8. Growth and BI (3.6): concurrent-viewer samples and whatever the executive dashboard needs that cannot be computed from existing events.
Put the new integrity rules in a new file apps/backend/prisma/sql/002_growth_identity.sql (idempotent, same conventions and SQLSTATEs as 001). Edit 001 only to fix a defect.
Every model gets a /// comment naming the brief section or BR it serves. Add indexes only for named access paths.
VERIFY for real: the dev database is running; run "npm run -s db:check" in ${REPO} until it passes (it applies the schema and every SQL file twice to a scratch database). Also test each new trigger and constraint with a short throwaway script that inserts a violating row in a scratch database whose name ends in _test, and drop it afterwards.
Return the new model names, the decisions you took and open issues.`, { label: 'architect:schema', phase: 'Amend', schema: SUMMARY })

const flowsP = agent(`${CTX}

YOUR TASK: You are the UX architect. Write docs/design/USER_FLOWS.md, the last missing design document. Read docs/design/NAVIGATION.md, SCREENS.md (screen ids V01-V28, S01-S24, A01-A35) and the PRD journeys (sections 3.1-3.5) first. For every critical journey CJ-01..CJ-19, plus guest-to-account merge, coin purchase (web and mobile), rewarded-ad unlock, subscription lifecycle, refund, the studio pipeline with its approval gates, character creation with identity lock (brief 4, 12 steps), the quality pipeline (brief 5: draft, director review, premium, technical QA, mastering), localization with review, and the campaign pipeline (brief 5, 13 steps): a compact Mermaid flowchart or sequence plus a table of steps (actor, screen id, action, API call in words, success result, failure and recovery).
Then extend the screen specifications for the screens briefs 3, 4 and 5 add and that SCREENS.md lacks. Append them to SCREENS.md as new ids in the same format and density as the existing ones: Studio: character identity lock and version compare, quality director review board, film branding kit, campaign builder; Admin: marketing dashboard, social accounts, content calendar, campaign detail with approvals, media library, experiments, SEO dashboard, model benchmarks, brand kits, security center (sessions, risk flags, scans), system health and concurrency; Viewer: security settings with MFA and device list, public SEO pages (series, episode, genre, collection, language landing). Add the routes to NAVIGATION.md (web route map and role guards) and the traceability table. You own docs/design/USER_FLOWS.md, SCREENS.md and NAVIGATION.md.`, { label: 'ux:flows', phase: 'Amend', schema: SUMMARY })

const researchP = parallel([
  { key: 'video-image', own: 'docs/research/models-video-image-2026-12.md', focus: 'VIDEO and IMAGE models named in brief 5: Seedance 2.5 / 2.0, Gemini Omni 1.2, Veo 3.1, Wan 3.0, Kling 4.0, Runway Gen-4.5, MiniMax H3 / H3 Max, Grok Imagine Video, Luma Ray, HappyHorse; GPT Image 2, Imagen / Gemini Image, FLUX latest, Recraft V4, Ideogram, Adobe Firefly, Qwen Image; plus strong newcomers. docs/research/video-providers.md already covers most of these in depth: do not redo it. Verify what changed and fill the gaps (Wan 3.0, HappyHorse, Recraft and Firefly are not covered at all).' },
  { key: 'voice-music', own: 'docs/research/models-voice-music-2026-12.md', focus: 'VOICE and MUSIC models named in brief 5: ElevenLabs latest, Cartesia Sonic, Inworld, Fish Audio, Gemini TTS, OpenAI TTS, CosyVoice, Kokoro; Google Lyria, ElevenLabs Music, Stable Audio, MusicGPT, Mureka, AudioCraft; plus strong newcomers. Include language coverage for the 15 launch languages (Uzbek, Kazakh and Kyrgyz matter). docs/research/audio-lipsync-llm.md covers part of the voice side: do not redo it, fill the gaps.' },
].map((r) => () => agent(`${CTX}

YOUR TASK: Model research refresh. ${r.focus}
For each model record: exists or not under that name (say so plainly when a named version cannot be found), the official page and API docs URL, API model id, access status (GA, preview, waitlist, region), max duration, resolution, native audio, reference-image support, camera control, price with unit, latency if published, commercial terms, content restrictions, and the integration shape (async job, webhook, sync). Load WebSearch / WebFetch via ToolSearch. Use official sources first; label anything else. Independent quality evidence (arena-style rankings, published comparisons) may be cited but never as the sole reason to pick a model: the brief forbids choosing from advertising or leaderboards, so state which questions only our own benchmark can answer.
End with: (1) a table "task -> current best candidates to benchmark"; (2) a JSON code block of seed rows for our model registry: provider, modelId, modality, taskTypes, capabilities, price, commercialUse, status, sourceUrl, verifiedAt. Leave a field null when you could not verify it. Write ${r.own}.`, { label: `models:${r.key}`, phase: 'Amend', schema: SUMMARY })))

// ---------- Contracts + docs ----------
const coreP = schemaP.then(() => agent(`${CTX}

${STACK}

YOUR TASK: You own the CORE of packages/contracts (package.json and tsconfig.json exist; zod 4 and typescript are installed). Other agents then add one domain group each in parallel, so your conventions must be exact and documented. Create:
- scripts/gen-enums.mjs: generates src/generated/enums.ts from every enum in apps/backend/prisma/schema.prisma (a zod enum and a TS type per enum). Commit-ready output; "npm run build -w @vyora/contracts" runs it.
- src/common.ts: ids, ISO dates, cursor pagination (query + page envelope factory), the error envelope, money and coin types, language and country codes, idempotency-key header, sort and filter helpers.
- src/errors.ts: the stable error-code catalogue used by BUSINESS_RULES.md and the PRD, with the HTTP status for each.
- src/permissions.ts: the single source of RBAC permission keys, roles and the default role -> permission matrix, from PRD 2.2 (numbered permissions), NAVIGATION.md section 8 and BUSINESS_RULES.md, extended for marketing, SEO, branding, quality, benchmarks and the security center.
- src/settings.ts: the typed registry of configuration keys with zod type, default and bounds from BUSINESS_RULES.md section 19.
- src/events.ts: analytics event names and payload schemas needed for brief 1 section 16 and brief 3 sections 4-6.
- src/route.ts: the RouteDef type and a defineRoutes() helper: method, path, auth ('public' | 'guest' | 'user' | { permission }), params/query/body/response schemas, idempotent, rateLimit class, audited, description. TypeScript must infer request and response types from a route, so a typed client can be generated from the table.
- src/client.ts: a small dependency-free typed fetch client built on RouteDef (path params, query, body, headers, error envelope -> typed ApiError), usable from Next.js server and browser.
- src/auth.ts and src/users.ts with src/routes/auth.routes.ts and src/routes/users.routes.ts as the reference implementation of the conventions: registration, login, refresh, logout, email verification, password reset, guest session, guest merge, OAuth, MFA enrol / verify / recovery, sessions and devices, profile, preferences, consents, data export, account deletion.
- src/routes/index.ts that merges the domain route files, and src/index.ts. Create stub files for the domain files listed here, so parallel agents never touch index files: catalog, playback, engagement, wallet, monetization, notifications | studio, characters, ai, localization, quality, media | admin, moderation, analytics, finance | marketing, branding, seo, security, webhooks (each as src/<domain>.ts and src/routes/<domain>.routes.ts).
- README.md: the conventions in one page.
Must pass "npm run build -w @vyora/contracts" in ${REPO}. Add a small node test (node --test) proving the client and one route's inference and error handling.`, { label: 'contracts:core', phase: 'Contracts', schema: SUMMARY }))

const GROUPS = [
  { key: 'viewer', domains: 'catalog, playback, engagement, wallet, monetization, notifications', need: 'screens V01-V28 and the public SEO pages; PRD section 4; BR sections 1-10, 12, 17, 18. Playback covers the access resolver result, the playback token, progress heartbeats and per-language audio and subtitle tracks. Monetization covers products, web checkout, Google Play and App Store purchase verification, restore, subscriptions, entitlements, rewarded-ad sessions.' },
  { key: 'studio', domains: 'studio, characters, ai, localization, quality, media', need: 'screens S01-S24 plus the new studio screens; brief 1 sections 11-14; brief 4; brief 5 quality pipeline and model evaluation; BR sections 13-15. Include uploads, render jobs, job progress (SSE), gates and approvals, per-shot regeneration, cost estimates before any paid call, the video-agent edit job and the timeline schema.' },
  { key: 'admin', domains: 'admin, moderation, analytics, finance', need: 'screens A01-A35; brief 1 sections 15-16; brief 3 section 6; BR sections 8, 11, 16, 19. Include users, guests, roles, series and episode management, economy and settings, approvals (four-eyes), refunds, reports with CSV export, audit logs, executive dashboard with measured and estimated values separated.' },
  { key: 'growth', domains: 'marketing, branding, seo, security, webhooks', need: 'the new marketing, SEO, branding and security-center screens; brief 3 sections 1, 3, 4; brief 5 branding, campaign pipeline, social content factory, analytics and experiments. Webhooks: Stripe, Google Play RTDN, App Store Server Notifications V2, ad SSV callback, AI provider callbacks, Cloudflare Stream, plus health endpoints.' },
]
const domainsP = Promise.all([coreP, flowsP]).then(() => parallel(GROUPS.map((g) => () => agent(`${CTX}

${STACK}

YOUR TASK: Write the contracts for the domains ${g.domains}. Read packages/contracts/README.md and src/auth.ts, src/route.ts and src/routes/auth.routes.ts for the conventions, then fill src/<domain>.ts and src/routes/<domain>.routes.ts for exactly those domains. You own only those files; anything you miss in core files goes in openIssues (do not edit core).
Cover: ${g.need}
Every screen action must have an endpoint. Derive enums from src/generated/enums.ts; align field names and nullability with schema.prisma. Never expose secrets, hashes, other users' personal data, or provider cost to viewers. Every state-changing money, reward, purchase or generation route is idempotent. Every admin write is audited and permission-guarded with keys from src/permissions.ts. Validation bounds come from BUSINESS_RULES.md.
Run "npx tsc -p packages/contracts/tsconfig.json --noEmit" until your files are clean (other agents edit neighbouring files; ignore their errors).`, { label: `contracts:${g.key}`, phase: 'Contracts', schema: SUMMARY }))))

const archDocsP = Promise.all([schemaP, coreP]).then(() => agent(`${CTX}

${STACK}

YOUR TASK: You are the Chief Software Architect. Write docs/ARCHITECTURE.md and docs/DATABASE.md (you own both). Engineers will build from them in parallel, so precision beats length.
ARCHITECTURE.md: context and container diagrams (Mermaid); the backend module map (NestJS modules, responsibility, exported service interfaces with exact TypeScript signatures, allowed dependencies, no cycles); the shared kernel every module uses (current-actor decorator, auth / permission / CSRF guards, idempotency interceptor, audit service, settings service, cache service, jobs service on pg-boss, clock, storage, outbox, zod pipe) with exact signatures; request lifecycle; the access resolver and its decision table (BR-201); wallet algorithm (pseudocode with locks, lots, idempotency); playback token; AI gateway (adapter interface, routing, retry, fallback, cost accounting, quotas, circuit breaker); production pipeline and gates; the character identity service and the quality director pipeline; model evaluation; localization; media pipeline (FFmpeg HLS with alternate audio and subtitles); marketing, branding and SEO; the job queue list with priority, concurrency, retry and dead-letter policy, and process roles (api, worker-media, worker-ai, scheduler) from one codebase, so AI overload can never stop playback; security model mapped to OWASP ASVS areas (SSRF guard, upload scanning, rate-limit classes, webhook verification per provider, secret encryption, prompt-injection boundaries); observability; environments and the env-var list; what is deliberately not built yet.
DATABASE.md: domains, one Mermaid ER diagram per domain (key fields only), invariants and where each is enforced (SQL trigger, CHECK, service), index rationale, growth plan (partitioning triggers, archival, read replicas), migration and backup strategy.
RBAC keys live in packages/contracts/src/permissions.ts, settings in settings.ts, error codes in errors.ts: reference them, do not copy the lists.`, { label: 'architect:docs', phase: 'Contracts', schema: SUMMARY }))

// ---------- Plan ----------
const planP = Promise.all([domainsP, archDocsP, flowsP]).then(([domains, archDocs]) => {
  phase('Plan')
  return agent(`${CTX}

${STACK}

YOUR TASK: You are the build lead. Write docs/IMPLEMENTATION_PLAN.md: the parallel build plan for the whole product, and return the same plan as structured data.
Inputs: docs/ARCHITECTURE.md, docs/DATABASE.md, packages/contracts/src/routes/*.routes.ts, docs/design/*, docs/TASKS.md (milestones M2-M12). Issues reported by the contract authors: ${JSON.stringify((domains || []).filter(Boolean).map((d) => d.openIssues)).slice(0, 12000)}. From the architect: ${JSON.stringify((archDocs && archDocs.openIssues) || []).slice(0, 4000)}.
Constraints:
- Wave 0 is ONE backend foundation package (shared kernel, auth primitives, jobs, storage, audit, settings, seed of reference data, test harness with a separate database per package) plus one web foundation package (tokens, UI kit, API client, shells, i18n, auth state) and one mobile foundation package. Everything else depends on wave 0.
- Waves 1-3 are 12-18 packages in total, sized so that one strong engineer agent finishes each in one sitting: backend modules, web areas (viewer, studio, admin, marketing), Flutter areas, docs packages. At most 6 packages run at the same time. Every path has exactly ONE owner; name folders, not vague areas.
- Priorities: the P0 viewer and money path (auth, catalog, media, playback, access, wallet, ads, premium) is complete end to end before studio depth, and studio before marketing depth.
- For each package: objective, owned paths, public services it must export (exact signatures), routes it implements (by contracts file), acceptance criteria that a reviewer can run, required tests (unit, integration on real Postgres, concurrency and abuse cases for money), and what must stay "awaiting configuration".
- Files only the orchestrator edits: apps/backend/src/app.module.ts, apps/backend/src/main.ts, schema.prisma, prisma/migrations, root package.json, CI.
- The machine has 16 GB RAM with a GPU workload beside it: limit jest to 2 workers and never run two full builds at once.`, { label: 'plan', phase: 'Plan', schema: PLAN })
})

// ---------- Review + fix ----------
const reviewP = planP.then(() => {
  phase('Review')
  return parallel([
    { key: 'money-security', focus: 'FINANCIAL INTEGRITY AND SECURITY: double spend, duplicate rewards, replay, concurrent unlock, refund clawback, test vs real segregation, idempotency on every money, reward, purchase and generation route, webhook dedupe and verification, entitlement bypass (can a client obtain a playback token or media URL for a locked episode?), RBAC gaps and privilege escalation through role assignment, secret storage and exposure in response schemas, PII exposure, guest-merge abuse, SSRF, upload handling, MFA and session flaws, audit coverage, whether the SQL triggers and constraints enforce what DATABASE.md claims (test them on a scratch database whose name ends in _test).' },
    { key: 'completeness', focus: 'COMPLETENESS: walk every screen id in docs/design/SCREENS.md and check that each control and displayed value has a route and a field in packages/contracts; walk the PRD requirement ids and BR ids and name the ones that no model, route or plan package covers; check briefs 3, 4 and 5 point by point (SEO, marketing, character identity lock, quality director, model evaluation, branding, campaign acceptance list of 17 deliverables).' },
    { key: 'implementability', focus: 'IMPLEMENTABILITY: contracts vs schema.prisma mismatches (field names, nullability, enums, ids), module dependency cycles, service signatures that do not match between ARCHITECTURE.md and IMPLEMENTATION_PLAN.md, overlapping file ownership, packages too large for one agent, missing shared-kernel pieces, indexes that do not match the access paths, Next.js 16.5 and NestJS 11 facts that are wrong (check node_modules/next/dist/docs), over-engineering that should be cut.' },
  ].map((l) => () => agent(`${CTX}

YOUR TASK: Adversarially review the architecture: apps/backend/prisma/schema.prisma, apps/backend/prisma/sql/*.sql, packages/contracts/src/**, docs/ARCHITECTURE.md, docs/DATABASE.md, docs/IMPLEMENTATION_PLAN.md. Lens: ${l.focus}
Report real defects with a concrete failure scenario, not style remarks. Don't edit any file.`, { label: `review:${l.key}`, phase: 'Review', schema: FINDINGS })))
})

const fixP = reviewP.then((rs) => {
  const findings = rs.filter(Boolean).flatMap((r) => r.findings || [])
  log(`Review: ${findings.length} findings, ${findings.filter((f) => f.severity === 'critical').length} critical, ${findings.filter((f) => f.severity === 'major').length} major; ${rs.filter((r) => !r).length} reviewer(s) failed`)
  if (!findings.length) return null
  return agent(`${CTX}

${STACK}

YOUR TASK: You are the Chief Software Architect. Evaluate EVERY finding below. Apply all valid critical and major fixes and the cheap valid minor ones across schema.prisma, prisma/sql/*.sql, packages/contracts/src/**, docs/ARCHITECTURE.md, docs/DATABASE.md and docs/IMPLEMENTATION_PLAN.md; keep them consistent with each other. Reject wrong findings with a one-line reason. Then run until green: "npm run -s db:check", "npm run build -w @vyora/contracts", and the contracts node tests. Append a "Review log" table to docs/ARCHITECTURE.md: finding id, applied or rejected, reason.
FINDINGS:
${JSON.stringify(findings, null, 1)}`, { label: 'architect:fix', phase: 'Review', schema: SUMMARY })
})

const [schema, flows, research, core, domains, archDocs, plan, reviews, fix] = await Promise.all([schemaP, flowsP, researchP, coreP, domainsP, archDocsP, planP, reviewP, fixP])
return {
  schema, flows, research, core, domains, archDocs, plan,
  findings: (reviews || []).map((r) => r && (r.findings || []).map((f) => ({ id: f.id, severity: f.severity, problem: f.problem }))),
  fix,
}
