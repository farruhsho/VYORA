export const meta = {
  name: 'dastovia-waves',
  description: 'DASTOVIA overnight build, part 2: apply the provider, legal and finance requests, then build the waves of docs/IMPLEMENTATION_PLAN.md one after another; each wave is implemented, reviewed, fixed, integrated, tested end to end and pushed',
  phases: [
    { title: 'Amend', detail: 'payment and ad providers, Kyrgyz law, finance decisions' },
    { title: 'Implement', detail: 'one engineer per work package' },
    { title: 'Review', detail: 'one adversarial reviewer per package, then the fixes' },
    { title: 'Integrate', detail: 'wire, migrate, run everything together, commit and push' },
  ],
}

const REPO = args.repo
const WAVES = args.waves || []
const PARALLEL = args.parallel || 4
const DEADLINE = args.deadline || '09:00'

const CTX = `You are the lead engineer of DASTOVIA, an international AI-powered vertical short-drama platform (NestJS 11 + Prisma 6.19 + PostgreSQL 17 backend, Next.js 16.5 web, Flutter 3.38 app). REPOSITORY: ${REPO} , a git worktree on Windows 11; never write to C:/project/vyora outside it. Today is 2026-12-17, night until ${DEADLINE}; the founder sleeps. Run "date" to know the time.
Sources of truth: docs/FOUNDER_BRIEF_6_MONETIZATION_OWNER_OVERNIGHT.md (wins over older documents), packages/contracts/src, apps/backend/prisma/schema.prisma and prisma/sql/*.sql, docs/BUSINESS_RULES.md, docs/ARCHITECTURE.md, docs/IMPLEMENTATION_PLAN.md, docs/DECISIONS.md.
RULES: never fake payments, ads, revenue, analytics, AI output or approvals; an integration without credentials answers "awaiting configuration". Money and entitlements only server-side, in one transaction, with idempotency and the append-only ledger. No paid service, no account, no publishing, no credential entered. Never weaken or delete a test to make it pass. The public name comes only from packages/contracts/src/brand.ts.
MACHINE: 16 GB RAM shared with a GPU job and other engineers: start every heavy command (builds, test runs, browsers, flutter) through "node scripts/heavy.mjs <command>", which waits for a free place and for memory; 2 test workers, stop what you start, never kill a process you did not start. PostgreSQL 17 runs on port 54329 (scripts/dev-db.mjs). Keep 10 GB of disk free.
Run what you claim and quote the result. Say plainly what is not finished.`

const AMEND = { type: 'object', properties: { files: { type: 'array', items: { type: 'string' } }, applied: { type: 'array', items: { type: 'string' } }, rejected: { type: 'array', items: { type: 'string' } }, forPackages: { type: 'array', items: { type: 'string' } }, checks: { type: 'string' } }, required: ['files', 'applied', 'rejected', 'forPackages', 'checks'] }
const INTEGRATION = { type: 'object', properties: {
  green: { type: 'boolean', description: 'true only when build, type-check, lint, all tests and the end-to-end walk passed' },
  commit: { type: 'string' }, pushed: { type: 'boolean' }, walk: { type: 'string' }, checks: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } },
  screenshots: { type: 'array', items: { type: 'string' } }, broken: { type: 'array', items: { type: 'string' } }, carryOver: { type: 'array', items: { type: 'string' } }, ownerActions: { type: 'array', items: { type: 'string' } },
}, required: ['green', 'commit', 'pushed', 'walk', 'checks', 'screenshots', 'broken', 'carryOver', 'ownerActions'] }

let amend = null
if (args.amend) {
  phase('Amend')
  amend = await agent(`${CTX}

YOUR TASK: Chief Software Architect. Research finished after the design was written. Read docs/research/payments-kyrgyzstan-2026-12.md, docs/research/ads-providers-2026-12.md, docs/legal/KG_LEGAL_READINESS.md (section 16, B-01 to B-17), docs/FINANCIAL_MODEL.md, docs/MVP_SCOPE.md. Apply what follows from them to schema.prisma (new migration), prisma/sql, packages/contracts/src, docs/BUSINESS_RULES.md, docs/ARCHITECTURE.md, docs/DATABASE.md, docs/IMPLEMENTATION_PLAN.md and docs/DECISIONS.md (new numbered decisions). Where the founder's brief 6 and a recommendation differ, the brief's rule stays the default and the recommendation becomes a configurable owner setting. Requests:
${args.amend}
Keep it small: add provider values, proof level, settings and deadlines; do not redesign. Green at the end: npm run -s db:check, contracts build and tests, backend type-check and tests, web type-check. Commit with explicit paths and push (git push origin HEAD:main).`, { label: 'architect:amend', phase: 'Amend', schema: AMEND })
}

const report = []
let carry = amend ? amend.forPackages : []
for (const wave of WAVES) {
  log(`Wave ${wave.n}: ${wave.packages.map((p) => p.id).join(', ')}`)
  const built = await workflow({ scriptPath: `${REPO}/.claude/workflows/dastovia-build.js` }, {
    repo: REPO, packages: wave.packages, parallel: PARALLEL,
    notes: `${args.note ? `- ${args.note}\n` : ''}- Priority and time: the night ends at ${DEADLINE}. Finish the main path of your package first, completely (code, tests, errors, states), then the rest; list what is missing in notDone.
- Quality of screens: docs/design/QUALITY_BAR.md (if it exists) is binding for web and Flutter. Reviewers use docs/REVIEW_CHECKLISTS.md (if it exists).
- Left over from earlier steps, take what is in your paths: ${JSON.stringify(carry).slice(0, 5000)}`,
  })
  const ask = (extra) => agent(`${CTX}

YOUR TASK: Integrator of wave ${wave.n}. You alone may edit the shared files now: apps/backend/src/app.module.ts, main.ts, schema.prisma and migrations, packages/contracts, root package.json, CI, and you may run npm install and flutter pub get. ${extra}
1. Apply the change requests that are right, register the modules, resolve conflicts between packages.
2. Run everything: db:check, build and tests of contracts, eslint, type-check, unit and integration tests and build of backend and web, flutter analyze and flutter test. Fix integration defects at the cause.
3. Start the built API and the web app on a seeded database and walk the visible result of this wave like a user, in real Chrome with Playwright (phone and desktop): keep the walk as an automated end-to-end test in apps/web/e2e or the place the plan names. LOOK at the screenshots; save them in docs/progress/wave-${wave.n}/.
4. Update PROJECT_STATUS.md, NEXT_STEPS.md, docs/TASKS.md, docs/DEVELOPMENT_LOG.md, docs/KNOWN_ISSUES.md, docs/TEST_RESULTS.md, docs/PROGRESS.md and docs/BLOCKERS.md, short and true.
5. Commit with explicit paths (never "git add -A"; other people work in docs/series, .claude and brand), end the message with "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>", and push: git push origin HEAD:main. Commit working parts even if something stays broken, and say what.
RESULTS OF THE PACKAGES: ${JSON.stringify(built).slice(0, 60000)}`, { label: `integrate:${wave.n}`, phase: 'Integrate', schema: INTEGRATION })
  let done = await ask('')
  if (!done || !done.green) done = (await ask(`A first integration attempt ended like this, continue from it: ${JSON.stringify(done || 'it crashed; check git status and git log')}.`)) || done
  report.push({ wave: wave.n, packages: (built || []).map((b) => ({ id: b.id, done: b.done, notDone: b.notDone, failed: b.failed })), integration: done })
  log(`Wave ${wave.n}: ${done && done.green ? 'green' : 'NOT green'}${done ? `, commit ${done.commit}` : ''}`)
  carry = done ? [...done.carryOver, ...done.broken] : []
}
return { amend, waves: report }
