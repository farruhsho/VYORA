// Refreshes the geometry inside ../motion/*.html (the line that starts with "window.VY ="). Timing and drawing live in the pages.
//   node brand/directions/endless-thread/source/build-motion.mjs
import fs from 'node:fs'
import { P, S, COS, CAP, STEM, TURN, STANDARD, MAIN_U, PERIOD, thread, word, mainLogo, tagline, feedCentre } from './geometry.mjs'
import { fillet, toPath } from './thread.mjs'
import { C } from './build.mjs'

const lap = (m, k) => { const e = (4 * Math.PI) / 180, c = [S * COS, -COS], n = [COS, S * COS], d = [c[0] * Math.cos(e) + n[0] * Math.sin(e), c[1] * Math.cos(e) + n[1] * Math.sin(e)]; return m.X([m.cx + d[0] * m.R, m.cy + d[1] * m.R]) }
/** centre lines of a thread, split where the colour changes */
const lines = (m, rv, u, y0, tail) => {
  const V = (y) => S * (16 - y), f = fillet([[-V(y0), y0], [0, 16, rv], m.p]).map((s) => ({ ...s, a: m.X(s.a), b: m.X(s.b), r: s.r && s.r * u }))
  const R = m.R * u
  return { v: toPath([...f, { t: 'A', a: m.X(m.p), b: lap(m), r: R, sweep: 1 }]), run: toPath([{ t: 'A', a: m.X(m.m), b: m.X(m.q), r: R, sweep: 1 }, ...tail]) }
}
const L = mainLogo(), B = P.bounds([L.v, L.run, ...L.rest].join('')), m = L.m, u = MAIN_U, w = 4.35 * u
const runX = (y) => S * (16 * u - (y + CAP)) + w
const logo = lines(m, TURN / u, u, -90, [{ t: 'L', a: m.X(m.q), b: [runX(900), 900] }])
const yt = 48, outro = lines(m, TURN / u, u, -90, fillet([m.X(m.q), [runX(yt), yt, TURN], [L.end - STEM / 2, yt, 26], [L.end - STEM / 2, 1300]]))
const s1 = thread(STANDARD), p = PERIOD(STANDARD), N = 4, feed = feedCentre(STANDARD, N + 1, 1)
// the last V becomes the symbol: its left arm runs straight up to the cap line instead of bending into the line above
const stub = `M${-S * (16 - 6)} ${6 + (N - 1) * p}L${-S * (16 + 2)} ${-2 + (N - 1) * p}`
const VY = {
  C, stem: STEM, box: B, letters: L.rest, end: L.end,
  logo, outro, cap: -CAP, tailCut: (64 / 3) * u - CAP, timeline: yt,
  tag: tagline(25, 0, 104, L.end - STEM - 22), // ends before the line that leaves downwards
  feed, period: p, N, stub, t: STANDARD.t, symbol: { v: s1.v, run: s1.run, box: P.bounds(s1.all), cut: 64 / 3 },
  word: word(), wordBox: P.bounds(word().join('')), tagCentred: (() => { const d = tagline(27, 0, 0), b = P.bounds(d); return P.transform(d, [1, 0, 0, 1, -(b[0] + b[2]) / 2, 0]) })(),
}
for (const f of ['logo', 'intro', 'outro']) {
  const url = new URL(`../motion/${f}.html`, import.meta.url), html = fs.readFileSync(url, 'utf8')
  const need = { logo: ['C', 'stem', 'box', 'letters', 'logo', 'cap', 'tailCut'], intro: ['C', 'feed', 'period', 'N', 'stub', 't', 'symbol', 'word', 'wordBox', 'tagCentred'], outro: ['C', 'stem', 'box', 'letters', 'outro', 'cap', 'tag', 'timeline', 'end'] }[f]
  fs.writeFileSync(url, html.replace(/^window\.VY = .*$/m, () => `window.VY = ${JSON.stringify(Object.fromEntries(need.map((n) => [n, VY[n]])))}`))
  console.log(`motion/${f}.html refreshed`)
}
