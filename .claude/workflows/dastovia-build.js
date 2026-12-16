export const meta = {
  name: 'dastovia-build',
  description: 'DASTOVIA: build one wave of work packages from docs/IMPLEMENTATION_PLAN.md - implement, adversarially review, fix (args.packages, args.wave, args.repo)',
  phases: [
    { title: 'Implement', detail: 'one engineer per work package, exclusive file ownership' },
    { title: 'Review', detail: 'one adversarial reviewer per package, then the fixes' },
  ],
}

const REPO = args.repo
const PACKAGES = args.packages || []
const PARALLEL = args.parallel || 4
const NOTES = args.notes || ''

const CTX = `You are a senior engineer on DASTOVIA, an international AI-powered vertical short-drama platform (NestJS 11 + Prisma 6.19 + PostgreSQL 17 backend, Next.js 16.5 web for viewer, studio and admin, Flutter 3.38 app). REPOSITORY (the only place you write): ${REPO} , a git worktree on Windows 11; never write to C:/project/vyora outside it. Today is 2026-12-17.
Sources of truth, in this order: packages/contracts/src (API contract), apps/backend/prisma/schema.prisma + prisma/sql/*.sql, docs/BUSINESS_RULES.md (BR-xxx), docs/ARCHITECTURE.md, docs/IMPLEMENTATION_PLAN.md (your package is there with its acceptance criteria), docs/design/{SCREENS,NAVIGATION,COMPONENTS,USER_FLOWS,BRAND}.md. Read by headings and line ranges, not end to end.
RULES
- Write only inside your owned paths. If you need a change elsewhere (contract, schema, another module, shared wiring), do not make it: work around it if you safely can and report it in changeRequests with the exact change.
- Never run git commands that change state, and never run "npm install" or "flutter pub add": dependencies are installed by the orchestrator. Report a missing one in changeRequests.
- Never fake functionality: no simulated payments, AI output, ad rewards, analytics or uploads. An integration without credentials is a real typed adapter that returns "awaiting configuration". Development mocks exist only where the architecture defines them, flagged is_test and refused in production. Never call a paid API.
- Money, coins, rewards, entitlements and purchases: server-side only, one DB transaction, row locks, idempotency keys, append-only ledger. The client never decides access.
- Every input is validated with the contract schema; every admin route has a permission guard and an audit record; no secret, hash or other user's personal data leaves the API or the logs.
- Match the existing code style. Comments only where the reason is not obvious. No dead code, no TODO left without a note in openIssues.
- Tests prove behaviour. Backend integration tests run on real PostgreSQL (port 54329, dev database server is already running) in your own database named app_<package>_test. Never weaken or delete a test to make it pass.
- The machine has 16 GB RAM with a GPU job and several engineers beside you. Start EVERY heavy command (tsc of a whole app, jest, vitest, nest build, next build, playwright, flutter analyze/test/build, long ffmpeg) through the shared queue: "node ${REPO}/scripts/heavy.mjs <command>". It waits for one of two places and for free memory, so give it a long timeout or run it in the background. At most 2 jest or vitest workers, test only your own files until the end, stop every server you start, and never kill processes you did not start.
${NOTES}`

const RESULT = {
  type: 'object',
  properties: {
    id: { type: 'string' }, done: { type: 'boolean', description: 'true only when every acceptance criterion is met and the checks below really passed' },
    files: { type: 'array', items: { type: 'string' } }, summary: { type: 'string' },
    checks: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, result: { type: 'string' } }, required: ['command', 'result'] } },
    exportsForOthers: { type: 'array', items: { type: 'string' } },
    changeRequests: { type: 'array', items: { type: 'string' } },
    notDone: { type: 'array', items: { type: 'string' } },
    openIssues: { type: 'array', items: { type: 'string' } },
  },
  required: ['id', 'done', 'files', 'summary', 'checks', 'exportsForOthers', 'changeRequests', 'notDone', 'openIssues'],
}
const FINDINGS = {
  type: 'object',
  properties: {
    findings: { type: 'array', items: { type: 'object', properties: {
      severity: { type: 'string', enum: ['critical', 'major', 'minor'] }, file: { type: 'string' }, line: { type: 'integer' }, problem: { type: 'string' }, failureScenario: { type: 'string' }, fix: { type: 'string' },
    }, required: ['severity', 'file', 'line', 'problem', 'failureScenario', 'fix'] } },
    acceptance: { type: 'array', items: { type: 'object', properties: { criterion: { type: 'string' }, met: { type: 'boolean' }, evidence: { type: 'string' } }, required: ['criterion', 'met', 'evidence'] } },
  },
  required: ['findings', 'acceptance'],
}

let active = 0
const waiting = []
const slot = (fn) => new Promise((res, rej) => {
  const run = () => { active++; fn().then(res, rej).finally(() => { active--; if (waiting.length) waiting.shift()() }) }
  if (active < PARALLEL) run()
  else waiting.push(run)
})

const AREA = {
  backend: 'Work inside NestJS modules as the architecture describes them. Controllers stay thin and are typed from the contract route table; services hold the rules; Prisma access stays inside the owning module. Export only the public services the plan names. Do not touch app.module.ts: your tests assemble the module themselves. Run: eslint on your files, "npx tsc -p apps/backend/tsconfig.json --noEmit", your unit and integration tests.',
  web: 'Read apps/web/AGENTS.md first: Next.js 16.5 has breaking changes, and its docs are in node_modules/next/dist/docs/. Use the shared UI kit, tokens and typed API client; no hard-coded colours, no template look. Draw every state SCREENS.md names (loading, empty, error, locked, permission denied, awaiting configuration). All copy goes through the i18n layer. Keyboard and screen-reader access, 44 px targets, AA contrast. Run: eslint, tsc and vitest for your files, then open your screens in a real browser (Playwright with channel "chrome", phone and desktop widths) against the real API where it exists, and LOOK at the screenshots.',
  mobile: 'Flutter 3.38, Riverpod, go_router, the generated token file and the shared API client. Platform-correct for Android and iOS (iOS cannot be compiled here: say so, do not claim it). Run: dart format, flutter analyze, flutter test for your area. No emulator unless one is already running.',
  docs: 'Write for an engineer or operator who will act on it. Every number is measured (with the command) or labelled an estimate with its formula and source. No padding.',
  infra: 'Everything must be runnable or verifiable here; state plainly what could not be executed on this machine and why.',
}

const results = await pipeline(
  PACKAGES,
  (p) => slot(() => agent(`${CTX}

YOUR WORK PACKAGE: ${p.id} - ${p.title} (${p.area})
Objective: ${p.objective}
You own exactly: ${(p.owns || []).join(', ')}
Depends on (already built, read their public services): ${(p.dependsOn || []).join(', ') || 'nothing'}
${p.extra || ''}
${AREA[p.area] || ''}
RESUME RULE: part of this package may already exist from an interrupted run. Check first and finish what is missing.
Deliver the complete package against its acceptance criteria in docs/IMPLEMENTATION_PLAN.md. Report honestly: "done" is true only if every criterion is met and you ran the checks.`, { label: `build:${p.id}`, phase: 'Implement', schema: RESULT })),
  (built, p) => {
    if (!built) return { id: p.id, built: null, review: null, fixed: null }
    return slot(() => agent(`${CTX}

YOUR TASK: Adversarially review work package ${p.id} - ${p.title}. Owned paths: ${(p.owns || []).join(', ')}. Don't edit any file.
Read the code itself, not the engineer's report. Check it against its acceptance criteria, the contract, the schema and the business rules. Re-run its tests. Hunt for: wrong results on real inputs, races and double spends, missing permission or ownership checks (can user A act on user B's data?), validation holes, leaked secrets or personal data, faked functionality, screens or routes that exist in the plan but not in the code, tests that assert nothing.${p.area === 'web' || p.area === 'mobile' ? ' For UI also judge the result against SCREENS.md and the brand: missing states, broken layout at phone width, inaccessible controls, hard-coded text.' : ''}
Report only defects with a concrete failure scenario, and a verdict per acceptance criterion with evidence.
ENGINEER'S REPORT: ${JSON.stringify(built).slice(0, 12000)}`, { label: `review:${p.id}`, phase: 'Review', schema: FINDINGS }))
      .then((review) => {
        const serious = ((review && review.findings) || [])
        const unmet = ((review && review.acceptance) || []).filter((a) => !a.met)
        if (!review || (!serious.length && !unmet.length)) return { id: p.id, built, review, fixed: null }
        return slot(() => agent(`${CTX}

YOUR TASK: Fix work package ${p.id} - ${p.title}. You own exactly: ${(p.owns || []).join(', ')}.
A reviewer reported the findings below. Check each one against the code; fix every valid critical and major finding and the cheap minor ones; add a test for each fixed behaviour defect. Reject wrong findings with a reason in openIssues. Complete the unmet acceptance criteria. Then run the package checks again.
FINDINGS: ${JSON.stringify(serious)}
UNMET CRITERIA: ${JSON.stringify(unmet)}
${AREA[p.area] || ''}`, { label: `fix:${p.id}`, phase: 'Review', schema: RESULT })).then((fixed) => ({ id: p.id, built, review, fixed }))
      })
  },
)

return results.map((r, i) => {
  if (!r || !r.built) return { id: PACKAGES[i].id, failed: true }
  const last = r.fixed || r.built
  return {
    id: r.id, done: last.done, summary: last.summary, checks: last.checks, notDone: last.notDone,
    changeRequests: [...(r.built.changeRequests || []), ...((r.fixed && r.fixed.changeRequests) || [])],
    openIssues: last.openIssues, exportsForOthers: last.exportsForOthers,
    reviewed: Boolean(r.review), findings: ((r.review && r.review.findings) || []).length,
  }
})
