export const meta = {
  name: 'dastovia-platform',
  description: 'DASTOVIA overnight build, part 1: brief 6 amendment (15 rewarded unlocks, plans, owner control, reconciliation), Kyrgyzstan law and payments research, financial model, build plan, and the backend, web and mobile foundations',
  phases: [
    { title: 'Research', detail: 'ad policies, Kyrgyz payments, Kyrgyz law and drafts, financial model' },
    { title: 'Amend', detail: 'schema, rules, contracts, architecture for brief 6' },
    { title: 'Foundation', detail: 'backend kernel and auth, web shell and UI kit, mobile shell' },
    { title: 'Plan', detail: 'MVP-first build plan, adversarial review, fixes' },
  ],
}

const REPO = args.repo
const PARALLEL = args.parallel || 5

const CTX = `You are a senior member of the team building DASTOVIA, an international AI-powered vertical short-drama platform (NestJS 11 + Prisma 6.19 + PostgreSQL 17 backend, Next.js 16.5 web for viewer, studio and admin, Flutter 3.38 app). REPOSITORY (the only place you write): ${REPO} , a git worktree on Windows 11; never write to C:/project/vyora outside it. Today is 2026-12-17, night; the founder sleeps and cannot answer, so decide ordinary technical questions yourself.
THE ORDER OF WORK comes from docs/FOUNDER_BRIEF_6_MONETIZATION_OWNER_OVERNIGHT.md, which wins over older documents: P0 stability, P1 viewer journey, P2 monetization, P3 owner dashboard, P4 AI studio, P5 brand and marketing, P6 production readiness. Other sources of truth: packages/contracts/src (API contract), apps/backend/prisma/schema.prisma and prisma/sql/*.sql, docs/ARCHITECTURE.md, docs/DATABASE.md, docs/BUSINESS_RULES.md (BR-*), docs/PRODUCT_REQUIREMENTS.md, docs/DECISIONS.md (D-001 to D-019), docs/design/*. Read by headings and line ranges.
NAMES: the public name is BRAND in packages/contracts/src/brand.ts and is never hard-coded elsewhere. Code identifiers are neutral: @platform/*, app_*, App*.
RULES
- Never fake: no simulated payments, ad rewards, revenue, analytics, AI output or approvals. An integration without credentials is a real typed adapter that answers "awaiting configuration". Test doubles live in test code, or are flagged is_test and refused in production. Never call a paid API, open an account, buy, publish, or enter a credential.
- Money, coins, rewards and entitlements: server-side, one DB transaction, row locks, idempotency keys, append-only ledger. The client never decides access.
- No git command that changes state, no npm install, no flutter pub add, unless your task says so. Edit only the paths your task gives you. Report needed changes elsewhere.
- A missing package can silently resolve from C:/project/vyora/node_modules (the parent checkout). If you import something, check it is in the workspace package.json.
- 16 GB RAM with a GPU job and other engineers beside you: at most 2 test workers, one build at a time, stop every server you start, never kill a process you did not start. PostgreSQL 17 already runs on port 54329 (user app, see scripts/dev-db.mjs); use your own database named app_<task>_test.
- Run what you claim. Report failures with their output.`

const SUMMARY = { type: 'object', properties: { files: { type: 'array', items: { type: 'string' } }, summary: { type: 'string' }, decisions: { type: 'array', items: { type: 'string' } }, openIssues: { type: 'array', items: { type: 'string' } }, ownerActions: { type: 'array', items: { type: 'string' } } }, required: ['files', 'summary', 'decisions', 'openIssues', 'ownerActions'] }
const BUILD = { type: 'object', properties: { files: { type: 'array', items: { type: 'string' } }, done: { type: 'boolean' }, summary: { type: 'string' }, checks: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } }, exportsForOthers: { type: 'array', items: { type: 'string' } }, changeRequests: { type: 'array', items: { type: 'string' } }, notDone: { type: 'array', items: { type: 'string' } } }, required: ['files', 'done', 'summary', 'checks', 'exportsForOthers', 'changeRequests', 'notDone'] }
const FINDINGS = { type: 'object', properties: { findings: { type: 'array', items: { type: 'object', properties: { severity: { type: 'string', enum: ['critical', 'major', 'minor'] }, file: { type: 'string' }, problem: { type: 'string' }, failureScenario: { type: 'string' }, fix: { type: 'string' } }, required: ['severity', 'file', 'problem', 'failureScenario', 'fix'] } } }, required: ['findings'] }
const PLAN = { type: 'object', properties: { packages: { type: 'array', items: { type: 'object', properties: {
  id: { type: 'string' }, title: { type: 'string' }, wave: { type: 'integer' }, priority: { type: 'string' }, area: { type: 'string', enum: ['backend', 'web', 'mobile', 'docs', 'infra'] },
  owns: { type: 'array', items: { type: 'string' } }, dependsOn: { type: 'array', items: { type: 'string' } }, objective: { type: 'string' },
}, required: ['id', 'title', 'wave', 'priority', 'area', 'owns', 'dependsOn', 'objective'] } }, risks: { type: 'array', items: { type: 'string' } } }, required: ['packages', 'risks'] }

let active = 0
const waiting = []
const slot = (fn) => new Promise((res, rej) => {
  const run = () => { active++; fn().then(res, rej).finally(() => { active--; if (waiting.length) waiting.shift()() }) }
  if (active < PARALLEL) run()
  else waiting.push(run)
})

// ---------- Amend: brief 6 ----------
const amendP = slot(() => agent(`${CTX}

YOUR TASK: You are the Chief Software Architect. Bring the design in line with brief 6. You own apps/backend/prisma/schema.prisma, apps/backend/prisma/sql/ (add 003_monetization.sql), packages/contracts/src/** and test/**, docs/BUSINESS_RULES.md, docs/ARCHITECTURE.md, docs/DATABASE.md, docs/PRODUCT_REQUIREMENTS.md.
Go through brief 6 sections 1 to 13 point by point, compare with what exists (most of it does), and change only what differs:
1. REWARDED UNLOCK. One verified rewarded ad unlocks one episode, film, season or bundle as configured. Default 15 successful unlocks per account per calendar day in a configurable reset time zone (platform zone by default, Asia/Bishkek offered); optional weekly, per-title, cooldown, per-country and eligibility rules; all changeable by the OWNER only. An authoritative daily counter row per user and day that concurrent requests cannot push past the limit (row lock or conditional update plus a CHECK), counted when the unlock succeeds, with the before and after values on the transaction. The statuses of brief section 3. Configurable unlock duration (period, fixed end, permanent). A still valid unlock never costs a second ad. The old rules BR-112, BR-214 (3 ads per unlock, 5 per day) are replaced (D-017); keep the coin-reward ads only if they do not weaken this limit. Every ad unlock rule must hold for web, Android and iOS separately, with the provider set per platform.
2. CONTENT TYPES: films as well as series, if the model cannot express a film yet.
3. PLANS: Free, Basic, Standard, Premium and owner-defined plans with included content, ad experience, quality, simultaneous devices, downloads flag, trial, grace, currency and period.
4. OWNER: roles Owner, Finance, Content, Support, Marketing, Technical administrator. Owner-only: reward limits, payment and ad providers, full financial reports, coin and plan prices, monetization rules, approval of sensitive finance actions, all with re-authentication and audit.
5. FINANCE: authorised, captured, settled, pending settlement, refunds, chargebacks, provider fees, tax estimate, net; provider settlement reports, bank statement import, advertising reports; discrepancies. Estimated and confirmed revenue are never added up. Operating and marketing expenses, cash flow. Exports CSV, XLSX and PDF.
6. Views per title by access method, valid watch sessions, drop-off points, suspicious activity.
7. A payment provider interface that fits hosted checkout of Kyrgyz banks beside Stripe and the stores (Visa, Mastercard, Elcard, 3-D Secure, refunds, recurring where offered), chosen per region and platform.
Also close the schema gaps of ARCHITECTURE.md section 26 rows 7 to 10 and 12.
Work on copies and replace schema.prisma in ONE write after it validates, because the backend engineer generates the client from it meanwhile. Finish the schema first (target: within 40 minutes), then contracts, then documents. Keep route count under control: extend routes, do not duplicate them. Green at the end: "npm run -s db:check" (applies every file twice on PostgreSQL), build and tests of @platform/contracts. Prove the 15-unlock limit with a concurrency test in SQL from several connections on app_amend_test and say what you ran.
Write docs/AUDIT.md too: what existed on the evening of 2026-12-16, module by module, honest about what is only a document.`, { label: 'architect:brief6', phase: 'Amend', schema: SUMMARY }))

// ---------- Research and business documents ----------
const web = `Load WebSearch and WebFetch with ToolSearch; use official sources first, cite the URL and the date read for every fact, and mark everything else UNVERIFIED.`
const researchP = Promise.all([
  slot(() => agent(`${CTX}

YOUR TASK: Advertising and payment providers. ${web}
A. docs/research/ads-providers-2026-12.md: AdMob rewarded (Android, iOS) with server-side verification, Google Ad Manager rewarded for web, IMA SDK, AppLovin MAX, Unity LevelPlay, Yandex Ads and other legitimate networks: which platforms, which countries (Kyrgyzstan, Uzbekistan, Kazakhstan, Russia, Turkey, India, EU, US), whether the policy allows unlocking an episode of a premium series as the reward (quote the exact rule briefly), 15 a day, SSV, reporting API, payout to a Kyrgyz business, consent duties. A verdict per platform: allowed, not allowed, unclear. If Google does not allow something, name a compliant alternative.
B. docs/research/payments-kyrgyzstan-2026-12.md: Halyk Bank Kyrgyzstan, Eldik Bank, FINCA Bank, MPO.KG, and other acquirers and payment services that really onboard Kyrgyz businesses (check Freedom Pay, PayBox, O!Деньги, Mbank, Bakai, Optima and what you find): public API documentation, hosted checkout, Visa, Mastercard, Elcard, 3-D Secure, recurring payments, refunds, webhooks or status polling, signature method, currencies, settlement, documents needed. Which one to apply to first and why, and the exact steps for the founder. Also: can a Kyrgyz company get Stripe, Google Play and Apple payouts?
You own these two files only.`, { label: 'research:providers', phase: 'Research', schema: SUMMARY })),
  slot(() => agent(`${CTX}

YOUR TASK: Kyrgyz legal readiness. ${web} Sources: cbd.minjust.gov.kg, the tax service, the National Bank, the personal data agency, the Digital Code of the Kyrgyz Republic and its entry into force. Check what is in force in December 2026; articles and dates matter.
Write docs/legal/KG_LEGAL_READINESS.md: registration and legal form, High Technology Park regime, tax and VAT on electronic services, bank account and acquiring, electronic receipts and fiscalisation, digital service duties, personal data and cross-border transfer, advertising, consumer rights and refunds, recurring billing, copyright and AI-made works, age marking; each with the source, what the product must do, and what a lawyer must confirm.
Then drafts in Russian with an English summary on top, each starting with "DRAFT FOR REVIEW - NOT LEGAL ADVICE": TERMS_OF_SERVICE, PRIVACY_POLICY, PERSONAL_DATA_NOTICE, COOKIE_ANALYTICS_NOTICE, COIN_PURCHASE_TERMS, REWARDED_AD_RULES (15 a day, verified by the server), SUBSCRIPTION_TERMS, CANCELLATION_REFUND_POLICY, COPYRIGHT_TAKEDOWN_POLICY, AGE_CONTENT_RULES, DATA_RETENTION_POLICY, SECURITY_INCIDENT_RESPONSE. They must match docs/BUSINESS_RULES.md and what the product does; put placeholders like [LEGAL ENTITY] where the founder must fill in. You own docs/legal/.`, { label: 'research:law', phase: 'Research', schema: SUMMARY })),
  slot(() => agent(`${CTX}

YOUR TASK: CFO and strategist. ${web}
1. docs/FINANCIAL_MODEL.md with a runnable model in tools/finance/model.mjs (plain Node, inputs in tools/finance/assumptions.json with source, date and confidence per value; node tools/finance/model.mjs prints the tables that the document shows). Unit economics of rewarded ads, coins, subscriptions; costs of AI production per finished minute (docs/research/models-*.md), storage, CDN per viewing hour, payment and store fees, support, taxes; ARPU, ARPPU, LTV, CAC, payback, margins, revenue and cost per viewing hour; pessimistic, realistic and optimistic cases for Central Asia, India and the US. Answer: how many rewarded unlocks a day pay for a free viewer, whether 15 a day is sustainable, which coin price covers production. No invented market data: every assumption is marked.
2. docs/BUSINESS_MODEL.md, docs/PRODUCT_STRATEGY.md (market order with reasons; where the previous briefs are contradictory, harmful or too expensive, say so and propose better), docs/MVP_SCOPE.md (the smallest complete product of brief 6 section 3 with the release gate of section 14 as a checklist), docs/RISK_REGISTER.md as a short index pointing to docs/RISKS.md, docs/TECHNICAL_ROADMAP.md. Short and decisive. You own these files and tools/finance/.`, { label: 'business:cfo', phase: 'Research', schema: SUMMARY })),
])

// ---------- Foundations ----------
const webP = slot(() => agent(`${CTX}

YOUR TASK: Web foundation in apps/web (you own all of it). Read apps/web/AGENTS.md first: Next.js 16.5 differs from what you know; its docs are in node_modules/next/dist/docs/. Follow docs/ARCHITECTURE.md section 23, docs/design/{BRAND,COMPONENTS,NAVIGATION}.md.
Build: design tokens wired into Tailwind 4; fonts with Cyrillic, Arabic, Devanagari and CJK fallbacks; i18n for 15 languages with RTL (English and Russian complete, others fall back visibly in a report, never silently); same-origin /api proxy; typed client from @platform/contracts with session refresh, CSRF, error envelope and toasts; TanStack Query; auth state and guards; shells for viewer (phone bottom bar, desktop rail), /studio and /admin (navigation from the permission catalogue); the UI kit of COMPONENTS.md (buttons, inputs, sheets, dialogs, tabs, tables, stat cards, poster cards, episode tiles, coin balance, locked-episode sheet, rank of empty, loading and error states), each accessible by keyboard and tested; a page /dev/kit that shows every component and is not built for production; a vertical video player component with hls.js that takes a playback grant, preloads the next item and reports progress; security headers and a CSP that really works with Next 16; error and not-found pages; SEO helpers. Cinematic dark look, no template feel.
Feature folders for later engineers: create the route groups with one real example route, no placeholder screens. Write apps/web/README.md: how to add a screen, where strings go, how to test.
Verify: eslint, tsc, vitest, next build, then open /dev/kit in real Chrome with Playwright at phone and desktop width, in English, Russian and Arabic, and LOOK at the screenshots.`, { label: 'foundation:web', phase: 'Foundation', schema: BUILD }))

const mobileP = slot(() => agent(`${CTX}

YOUR TASK: Mobile foundation in apps/mobile (you own all of it; you may run flutter pub add for well-maintained packages). Follow docs/ARCHITECTURE.md section 23 and docs/design/{BRAND,COMPONENTS,NAVIGATION}.md. The public name comes from one generated constants file.
Build: theme from packages/design-tokens/dist/app_tokens.dart (copy script with a check that it is current); Riverpod; go_router with the tab structure and deep links; localisation for 15 languages with RTL (English and Russian complete); an API client with the contract's envelope, error codes, token refresh, guest token and install id; a generator in packages-free Dart or Node (tools inside apps/mobile/tool/) that produces Dart models and route helpers from the JSON Schema of packages/contracts; secure token storage; connectivity and offline queue for progress; a vertical video feed player with preloading and at most 3 controllers; UI kit widgets matching COMPONENTS.md; crash-safe error handling; flavours dev and prod. Remove the desktop platform folders, keep Android, iOS and web (web only to look at screens here). No placeholder screens: one real example screen (language choice) end to end.
Verify: dart format, flutter analyze, flutter test, a debug APK build if memory allows (say if not), and screenshots of the kit through flutter web in Chrome; LOOK at them. iOS cannot be compiled on this machine: say so.`, { label: 'foundation:mobile', phase: 'Foundation', schema: BUILD }))

const backendP = amendP.then((amend) => slot(() => agent(`${CTX}

YOUR TASK: Backend foundation, the base every module engineer builds on. You own apps/backend/** except prisma/schema.prisma and prisma/sql/** (report needed changes). Follow docs/ARCHITECTURE.md sections 2 to 7, 19 to 22, 24 and 26, and docs/DATABASE.md exactly: names and signatures there are binding.
Build: environment validation; process roles; the first migration (prisma migrate with the integrity SQL files appended, verified against a fresh database, no drift) and a seed for reference data (roles, permissions, settings, languages, genres, plans and coin packs as configured defaults); PrismaService with transactions, retries and SQLSTATE mapping; the shared kernel (actor and request context, contract route binding with guards, validation, idempotency, audit with the hash chain, security events, settings with owner-only keys, flags, cache, rate limits, clock, crypto, storage, mail with a dev mailbox, jobs on pg-boss with the outbox, metrics, registries); the approvals, auth (registration, login, refresh rotation with reuse detection, guests, password reset, e-mail verification, TOTP, sessions, Google and Apple sign-in as configurable adapters), users, webhooks and analytics-intake modules; OpenAPI from the contract; health and readiness; graceful shutdown; the test harness (own migrated database per suite, FixedClock, jobs drain, factories).
app.module.ts and main.ts are yours in this task. Start-up tests: every bound route exists in the contract and only once, the module graph is acyclic, a route without a permission cannot be registered.
Verify: eslint, tsc, unit and integration tests on PostgreSQL, nest build, then start the built API and walk register, verify, login, refresh, reuse attack, MFA, logout with real HTTP calls.
The architect just amended the design for brief 6: ${JSON.stringify(amend ? { summary: amend.summary, decisions: amend.decisions } : {}).slice(0, 6000)}`, { label: 'foundation:backend', phase: 'Foundation', schema: BUILD })))

// ---------- Plan, review, fix ----------
const planP = amendP.then((amend) => slot(() => agent(`${CTX}

YOUR TASK: You are the build lead. Write docs/IMPLEMENTATION_PLAN.md and return the same plan as data. Wave 0 (backend kernel with auth, users, webhooks, approvals, analytics intake; web foundation; mobile foundation) is being built now, so plan waves 1 to 5 on top of it.
- Order by brief 6: wave 1 = P1 viewer journey complete end to end (catalog, media and playback, access, discovery, engagement, viewer web, viewer mobile, demo content seed that is real and marked is_test); wave 2 = P2 monetization (wallet, rewarded unlocks with the 15 limit, subscriptions and billing adapters, owner settings, locked-episode flows on web and mobile); wave 3 = P3 owner dashboard, finance, reconciliation, exports, admin, moderation, support; wave 4 = P4 studio, AI gateway, characters, quality, localization; wave 5 = P5 branding, marketing, SEO and P6 hardening (load, backup and restore, monitoring, deployment, security tests, E2E).
- 4 to 6 packages per wave, each finished by one strong engineer in one sitting, each with a visible result. Every path has exactly one owner inside a wave; name folders.
- For each package: objective, owned paths, exported services with exact signatures, contract routes or screen ids, acceptance criteria a reviewer can run, required tests. The 24 tests of brief 6 section 11 and the gate of section 14 are each assigned to a package by number.
- Only the orchestrator edits apps/backend/src/app.module.ts, main.ts, schema.prisma, prisma/migrations, root package.json, CI.
- Route counts are large (about 840). Say which routes the MVP needs and leave the others unbound with a list in the plan; an unbound route must not look finished in any client.
You own docs/IMPLEMENTATION_PLAN.md. Amendment: ${JSON.stringify(amend || {}).slice(0, 8000)}`, { label: 'plan', phase: 'Plan', schema: PLAN })))

const reviewP = planP.then((plan) => {
  phase('Plan')
  return Promise.all([
    'MONEY AND SECURITY: the 15-unlock limit under concurrency, time zones and device changes; double credit, replay, clawback, test data mixed with real, owner-only settings reachable by others, entitlement bypass, webhook forgery, privilege escalation, secrets and personal data in responses. Test triggers and constraints on your own scratch database.',
    'COMPLETENESS AND FIT: brief 6 point by point against schema, contracts, rules and plan; contracts against schema.prisma (names, nullability, enums); packages that overlap, miss a dependency or are too big; anything over-engineered for the MVP that should be cut or postponed.',
  ].map((focus, i) => slot(() => agent(`${CTX}

YOUR TASK: Review adversarially: schema.prisma, prisma/sql, packages/contracts/src, docs/BUSINESS_RULES.md, docs/ARCHITECTURE.md, docs/IMPLEMENTATION_PLAN.md. Lens: ${focus}
Only real defects with a concrete failure scenario. Don't edit files.`, { label: `review:${i + 1}`, phase: 'Plan', schema: FINDINGS }))))
})

const [amend, research, webF, mobileF, backendF, plan, reviews] = await Promise.all([amendP, researchP, webP, mobileP, backendP, planP, reviewP])
const findings = (reviews || []).filter(Boolean).flatMap((r) => r.findings)
log(`Design review: ${findings.length} findings, ${findings.filter((f) => f.severity !== 'minor').length} critical or major`)
const fix = findings.length ? await agent(`${CTX}

YOUR TASK: Chief Software Architect. Evaluate every finding; apply all valid critical and major ones and the cheap minor ones across schema.prisma, prisma/sql/*.sql, packages/contracts/src/**, docs/BUSINESS_RULES.md, docs/ARCHITECTURE.md, docs/DATABASE.md and docs/IMPLEMENTATION_PLAN.md, consistently. The backend foundation is finished: if the schema changes, regenerate the client, add a migration and keep its tests green. Reject wrong findings with a reason in the "Review log" of ARCHITECTURE.md. Also apply these change requests where they are right: ${JSON.stringify([webF, mobileF, backendF].filter(Boolean).flatMap((b) => b.changeRequests)).slice(0, 8000)}
Green at the end: npm run -s db:check, build and tests of @platform/contracts, typecheck and tests of @platform/backend, typecheck of @platform/web.
FINDINGS: ${JSON.stringify(findings)}${args.resume ? `\n\nRESUMED RUN: ${args.resume}` : ''}`, { label: 'architect:fix', phase: 'Plan', schema: SUMMARY }) : null

const second = args.amendFile ? await agent(`${CTX}

YOUR TASK: Chief Software Architect. Your review fixes are done (report below). Now apply the collected requests in ${REPO}/${args.amendFile}: read that file first and follow its rules about other engineers working beside you. Where the founder's brief 6 and a recommendation differ, the brief stays the default and the recommendation becomes an owner setting. New decisions go into docs/DECISIONS.md with numbers. Keep it small and additive; do not redesign.
Green at the end: npm run -s db:check, build and tests of @platform/contracts, typecheck and tests of @platform/backend for the finished modules, typecheck of @platform/web. Then commit with explicit paths (apps/backend/prisma, apps/backend/test and the wave 0 modules, kernel, config, common, packages, docs, scripts, .github, package.json; never the folders of the wave 1 engineers), message ending with "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>", and push: git push origin HEAD:main. Start heavy commands through "node scripts/heavy.mjs <command>".
REPORT OF THE FIXES: ${JSON.stringify(fix || {}).slice(0, 12000)}`, { label: 'architect:amend', phase: 'Plan', schema: SUMMARY }) : null

return { second, amend, research, foundations: { web: webF, mobile: mobileF, backend: backendF }, plan, findings: findings.length, fix }
