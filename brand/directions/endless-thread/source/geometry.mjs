// VYORA, direction "Endless Thread": every shape of the identity, as pure path data.
// One unit u = 1/16 of the V's height. Every arm follows one slope, 9 across for 16 down: the diagonal of a 9:16 frame.
import fs from 'node:fs'
import { fillet, outline } from './thread.mjs'
import { pathops } from '../../../tools/pathops.mjs'

export const P = await pathops()
export const S = 9 / 16, COS = 1 / Math.hypot(S, 1)

/** The thread. u: scale. t: stroke, w: horizontal step to the running strand, rv: radius of the lower turn (all in u).
 *  y0, y1: where the line is cut, above and below (V's cap line = 0, V's virtual vertex = 16). */
export const STANDARD = { t: 3.2, w: 5.2, rv: 2 }, SMALL = { t: 3.5, w: 6.5, rv: 2.1 }
export function thread({ t, w, rv, y0 = 0, y1 = 64 / 3, u = 1, dx = 0, dy = 0 } = {}) {
  const T = t / 2, x = (y) => S * (16 - y), R = (w * COS) / 2, n = [COS, S * COS], up = [S * COS, -COS]
  const cy = R + T, cx = x(cy) + w / 2 // centre of the upper turn: a half circle that touches the cap line
  const at = (k, v) => [cx + v[0] * k, cy + v[1] * k]
  const p = at(-R, n), m = at(R, up), q = at(R, n)
  const a = fillet([[-x(y0 - 2), y0 - 2], [0, 16, rv], p])
  const A1 = { t: 'A', a: p, b: m, r: R, sweep: 1 }, A2 = { t: 'A', a: m, b: q, r: R, sweep: 1 }, z = { t: 'L', a: q, b: [x(y1 + 2) + w, y1 + 2] }
  const X = (v) => [v[0] * u + dx, v[1] * u + dy], G = (segs) => segs.map((s) => ({ ...s, a: X(s.a), b: X(s.b), r: s.r && s.r * u }))
  const split = { pts: [X(at(R - T, up)), X(at(R + T, up))] } // the colour changes on the slit's own axis
  const e = (4 * Math.PI) / 180, lap = [up[0] * Math.cos(e) + n[0] * Math.sin(e), up[1] * Math.cos(e) + n[1] * Math.sin(e)] // the V reaches 4 degrees under the run, so no hairline opens between the colours
  const centre = (y0c, y1c) => { // centre line for construction drawing and motion
    const q0 = [-x(y0c), y0c], q1 = [x(y1c) + w, y1c], f = fillet([q0, [0, 16, rv], p]), c = (v) => X(v).map((k) => Math.round(k * 1000) / 1000).join(' ')
    return `M${c(q0)}L${c(f[1].a)}A${rv * u} ${rv * u} 0 0 0 ${c(f[1].b)}L${c(p)}A${R * u} ${R * u} 0 0 1 ${c(q)}L${c(q1)}`
  }
  return {
    all: outline(G([...a, A1, A2, z]), t * u, { start: { y: y0 * u + dy }, end: { y: y1 * u + dy } }),
    v: outline(G([...a, { ...A1, b: at(R, lap) }]), t * u, { start: { y: y0 * u + dy }, end: { pts: [X(at(R - T, lap)), X(at(R + T, lap))] } }),
    run: outline(G([A2, z]), t * u, { start: split, end: { y: y1 * u + dy } }),
    centre, R, T, cx, cy, slit: 2 * R - t, p, q, m, X,
  }
}

// ------------------------------------------------------------------ wordmark: Inter wght 560, then re-cut
const glyphs = Object.fromEntries(JSON.parse(fs.readFileSync(new URL('inter-560-vyora.json', import.meta.url), 'utf8')).glyphs.map((g) => [g.char, g]))
export const CAP = 100, STEM = 16.4, TURN = 12
const move = (d, x, y = 0) => P.transform(d, [1, 0, 0, 1, x, y])
/** V: two arms on the 9:16 slope, the point replaced by the thread's turn. */
const letterV = () => {
  const c = STEM / COS / 2 / S, lift = (TURN + STEM / 2) * (1 / Math.sin(Math.atan(S)) - 1), y = -c + lift + 0.8
  return outline(fillet([[-S * (CAP + y + 20), -CAP - 20], [0, y, TURN], [S * (CAP + y + 20), -CAP - 20]]), STEM, { start: { y: -CAP }, end: { y: -CAP } })
}
/** A: the V turned over, with a bar. */
const letterA = () => P.union(P.transform(letterV(), [1, 0, 0, -1, 0, -CAP]), P.intersect('M-200 -31H200V-17H-200Z', 'M0 -90L52 0H-52Z'))
/** Y: the right arm does not stop at the fork, it runs on to the baseline. */
const letterY = (fork = -44) => {
  const h = STEM / COS, run = `M0 0H${h}L${h + CAP * S} ${-CAP}H${CAP * S}Z`
  const c = -fork * S + h / 2 // the left arm meets the run here
  const arm = `M${c - S * (CAP + fork) - h / 2} ${-CAP}h${h}L${c + S * 30 + h / 2} ${fork + 30}h${-h}Z`
  return P.union(run, P.intersect(arm, `M-300 0H${h}L${h + CAP * S} ${-CAP}H-300Z`))
}
/** O: Inter's O opened to a circle, with Inter's 1 unit lighter horizontals and its overshoot. */
const letterO = (w = 104) => {
  const r = w / 2, e = (rx, ry) => `M${r - rx} -50A${rx} ${ry} 0 1 1 ${r + rx} -50A${rx} ${ry} 0 1 1 ${r - rx} -50Z`
  return P.subtract(e(r, 51.2), e(r - STEM, 51.2 - STEM + 1))
}
/** R: Inter's stem, bar heights and leg position; the bowl becomes a half circle, the leg takes the 9:16 slope. */
const letterR = () => {
  const stem = 16.9, low = -37.125, r = (CAP + low) / 2, cx = 45, h = STEM / COS, foot = 81.5
  const bowl = P.subtract(`M0 ${-CAP}H${cx}A${r} ${r} 0 0 1 ${cx} ${low}H0Z`, `M${stem} ${-CAP + 14.6}H${cx}A${r - 16} ${r - 14.6} 0 0 1 ${cx} ${low - 14.6}H${stem}Z`)
  const top = low - 7, leg = `M${foot - h} 0H${foot}L${foot + S * top} ${top}h${-h}Z`
  return P.union(`M0 0V${-CAP}H${stem}V0Z`, bowl, leg)
}
const GAPS = [13, 12, 23, 10]
export const letters = (() => {
  let x = 0
  return [letterV(), letterY(), letterO(), letterR(), letterA()].map((d, i) => {
    const [a] = P.bounds(d), g = move(d, x - a); x = P.bounds(g)[2] + (GAPS[i] ?? 0)
    return { char: 'VYORA'[i], d: g }
  })
})()
export const word = (k = 1, x = 0, y = 0, skip = 0) => letters.slice(skip).map((l) => P.transform(l.d, [k, 0, 0, k, x, y]))

// ------------------------------------------------------------------ main logo: the V of the word is the thread
const bounce = 1 / Math.sin(Math.atan(S)) - 1 // how far a rounded turn lifts off its corner, per unit of radius
export const MAIN_U = (CAP + 0.8 + TURN * bounce - STEM / 2) / 16 // the turn sits on the baseline like the letters
export const MAIN = { t: STEM / MAIN_U, w: 4.35, rv: TURN / MAIN_U }
/** One-colour word logos: the slit runs on through the turn, so a cut says what the colour change says elsewhere. */
export function openSlit(d, m) {
  const h = m.slit / 2, s = [S * COS, -COS], n = [COS, S * COS], q = (a, b) => { const v = m.X([m.cx + n[0] * a + s[0] * b, m.cy + n[1] * a + s[1] * b]); return `${v[0].toFixed(3)} ${v[1].toFixed(3)}` }
  return P.subtract(d, `M${q(-h, 0)}L${q(-h, 9)}L${q(h, 9)}L${q(h, 0)}Z`)
}
/** Main logo at cap height 100, baseline y = 0. yTimeline: run on as a horizontal line at that height (secondary logo). */
export function mainLogo({ yTimeline } = {}) {
  const o = { ...MAIN, u: MAIN_U, dy: -CAP }, m = thread(o), right = P.bounds(thread({ ...o, y1: 15 }).all)[2]
  const dx = right + 13 - P.bounds(letters[1].d)[0], rest = word(1, dx, 0, 1), end = dx + P.bounds(letters[4].d)[2]
  if (yTimeline == null) return { v: m.v, run: m.run, all: m.all, rest, m, dx, end }
  const X = m.X, s = [S * COS, -COS], at = (r) => X([m.cx + s[0] * r, m.cy + s[1] * r]), q = X(m.q)
  const xl = S * (16 * MAIN_U - (yTimeline + CAP)) + MAIN.w * MAIN_U // where the run meets the timeline
  const tail = [{ t: 'A', a: X(m.m), b: q, r: m.R * MAIN_U, sweep: 1 }, ...fillet([q, [xl, yTimeline, TURN], [end, yTimeline]])]
  const all = P.union(m.v, outline(tail, STEM, { start: { pts: [at(m.R - m.T), at(m.R + m.T)] } }))
  return { v: m.v, run: outline(tail, STEM, { start: { pts: [at(m.R - m.T), at(m.R + m.T)] } }), all, rest, m, dx, end }
}
const tag = JSON.parse(fs.readFileSync(new URL('inter-500-tagline.json', import.meta.url), 'utf8')).glyphs
export const tagline = (cap, x, y, right) => { // set to end flush right when "right" is given
  const k = cap / 100, d = tag.filter((g) => g.d).map((g) => g.d).join(''), b = P.bounds(d), x0 = right != null ? right - b[2] * k : x - b[0] * k
  return P.transform(d, [k, 0, 0, k, x0, y])
}
/** The endless feed: V, over the top, down, and the next V begins. One period, in u. */
export const PERIOD = ({ w }) => 32 + w / S
export function feedCentre({ t, w, rv }, n = 1, u = 1) {
  const p = PERIOD({ w }), m = thread({ t, w, rv }), out = [], c = (v) => `${Math.round(v[0] * u * 1000) / 1000} ${Math.round(v[1] * u * 1000) / 1000}`
  for (let k = 0; k < n; k++) {
    const y = k * p, o = (v) => [v[0], v[1] + y], turn = fillet([o(m.q), [-9, y + p, rv], [0, y + p + 16]])
    const f = fillet([[-9, y], [0, y + 16, rv], o(m.p)]), half = turn[1]
    // the V starts where the previous turn ended
    const start = fillet([[-9 + 30 * S, y - 30], [-9, y, rv], [0, y + 16]])[1].b
    out.push({ v: `M${c(start)}L${c(f[1].a)}A${rv * u} ${rv * u} 0 0 0 ${c(f[1].b)}L${c(o(m.p))}A${m.R * u} ${m.R * u} 0 0 1 ${c(o(m.m))}`,
      run: `M${c(o(m.m))}A${m.R * u} ${m.R * u} 0 0 1 ${c(o(m.q))}L${c(half.a)}A${rv * u} ${rv * u} 0 0 0 ${c(half.b)}` })
  }
  return out
}
