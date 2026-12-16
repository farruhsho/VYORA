// The VYORA letters of "open aperture". Base: Inter, weight 560 (SIL OFL 1.1), outlined with brand/tools/outline.py -> inter-560.json.
// Customised: every letter gets one bridge cut, like a gobo (the metal stencil that throws a name on a wall). V, O and A are cut on
// exactly the same slope, the slope of the V's left stroke; Y and the leg of R lean the same way. The O is redrawn as a true circle.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { num } from './mark.mjs'
const src = JSON.parse(fs.readFileSync(fileURLToPath(new URL('./inter-560.json', import.meta.url)), 'utf8')).glyphs
const pts = (ch) => { // the corner points of a straight-sided glyph, from its own left edge
  const g = src.find((x) => x.char === ch), x0 = g.bounds[0]
  return g.d.split('Z').filter(Boolean).map((c) => [...c.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1] - x0, +m[2]]))
}
export const CAP = 100, RING = 51.2, STROKE = 16.6
const at = (p, q) => { const k = (q[0] - p[0]) / (q[1] - p[1]); return { k, x: (y) => p[0] + k * (y - p[1]) } } // line as x(y)
const meet = (a, b) => { const y = (b.x(0) - a.x(0)) / (a.k - b.k); return [a.x(y), y] }
const right = (l, gap) => { const s = gap * Math.hypot(1, l.k); return { k: l.k, x: (y) => l.x(y) + s } } // parallel line, "gap" to the right
const path = (...ps) => ps.map((p) => 'M' + p.map((q) => q.map(num).join(' ')).join('L') + 'Z').join('')
const turn = (p, w) => p.map(([x, y]) => [w - x, -CAP - y])

/** cut = width of the bridges; 0 gives the plain letters for small sizes */
export function letters(cut = 5.6) {
  const out = {}
  const [v] = pts('V'), [inL, tipIn, outL, footL, footR, outR, inR] = [v[1], v[0], v[2], v[3], v[4], v[5], v[6]]
  const W = outR[0], left = at(inL, tipIn), rOut = at(outR, footR), rIn = at(inR, v[7])
  const slope = left.k
  const seam = right(left, cut)
  const vParts = cut ? [[outL, inL, [left.x(0), 0], footL], [inR, outR, meet(seam, rOut), meet(seam, rIn)]] : [v]
  out.V = { w: W, d: path(...vParts) }
  // A: the V turned half round, plus Inter's own bar, cut by the same seam
  const aPts = pts('A')
  if (cut) {
    const [blade, stroke] = vParts.map((p) => turn(p, W))
    const [barB, barT] = [aPts[0].find((p) => p[0] > 20 && p[1] < -20 && p[1] > -35)[1], aPts[1][0][1]]
    const inner = at(stroke[0], stroke[3]), aSeam = { k: slope, x: (y) => W - seam.x(-CAP - y) }
    const leg = [stroke[1], stroke[2], stroke[3], [inner.x(barT), barT], [aSeam.x(barT), barT], [aSeam.x(barB), barB], [inner.x(barB), barB], stroke[0]]
    out.A = { w: W, d: path(blade, leg) }
  } else out.A = { w: W, d: path(...aPts) }
  const [y] = pts('Y'), yi = { inL: y[0], outL: y[1], crL: y[2], bL: y[3], bR: y[4], crR: y[5], outR: y[6], inR: y[7], vR: y[8], vL: y[9] }
  if (cut) {
    const l = at(yi.inL, yi.vL), s = right(l, cut), o = at(yi.outR, yi.crR), i = at(yi.inR, yi.vR)
    const stemTop = yi.bR[0], yStem = yi.inL[1] + (stemTop - yi.inL[0]) / l.k
    out.Y = { w: yi.outR[0], d: path([yi.outL, yi.inL, [stemTop, yStem], yi.bR, yi.bL, yi.crL], [yi.inR, yi.outR, meet(s, o), meet(s, i)]) }
  } else out.Y = { w: yi.outR[0], d: path(y) }
  // R: stem and bowl stay whole (curves straight from Inter), the leg becomes its own blade
  const r = src.find((g) => g.char === 'R'), x0 = r.bounds[0]
  const sh = (d) => d.replace(/(-?[\d.]+) (-?[\d.]+)/g, (_, a, b) => `${num(+a - x0)} ${num(+b)}`)
  if (cut) {
    const [outer, counter] = r.d.split('Z')
    const bowl = outer.match(/Q374\.297.*$/)[0] // the curve from the leg round to the top
    const legL = at([347.048 - x0, -37.125], [366.977 - x0, 0]), legR = at([364.138 - x0, -39.938], [385.977 - x0, 0]), top = -37.125 + cut
    // the bowl is closed along its own lower edge, then runs into Inter's curve
    const close = `M310.484 -100L310.484 0L327.406 0L327.406 -37.125L347.273 -37.125Q358.6 -37.125 366.475 -40.968`
    out.R = { w: 385.977 - x0, d: sh(`${close}${bowl}Z${counter}Z`) + path([[legL.x(top), top], [legR.x(top), top], [385.977 - x0, 0], [366.977 - x0, 0]]) }
  } else out.R = { w: 385.977 - x0, d: sh(r.d) }
  // O: a true ring, cut through its centre on the V's slope
  const R = RING, r2 = R - STROKE, c = [R, -50], h = cut / 2
  const ux = slope / Math.hypot(1, slope), uy = 1 / Math.hypot(1, slope) // along the cut, downwards
  const on = (rad, side, end) => { const a = Math.sqrt(rad * rad - h * h) * end; return [c[0] + ux * a + side * uy * h, c[1] + uy * a - side * ux * h] }
  const p = (q) => q.map(num).join(' ')
  out.O = { w: 2 * R, d: cut
    ? [1, -1].map((s) => `M${p(on(R, s, -1))}A${R} ${R} 0 0 ${s > 0 ? 1 : 0} ${p(on(R, s, 1))}L${p(on(r2, s, 1))}A${num(r2)} ${num(r2)} 0 0 ${s > 0 ? 0 : 1} ${p(on(r2, s, -1))}Z`).join('')
    : `M0 -50A${R} ${R} 0 1 1 ${2 * R} -50A${R} ${R} 0 1 1 0 -50ZM${num(STROKE)} -50A${num(r2)} ${num(r2)} 0 1 0 ${num(2 * R - STROKE)} -50A${num(r2)} ${num(r2)} 0 1 0 ${num(STROKE)} -50Z` }
  return { ...out, slope }
}

/** spaces between the letters. O–R and R–A are set so that the centre of the O is the exact centre of the word. */
export const GAPS = [24, 29, 40, 27.007]
/** the word as one path per letter, baseline y = 0, starting at x = 0 */
export function word(cut) {
  const L = letters(cut); let x = 0
  const parts = [...'VYORA'].map((c, i) => { const g = { char: c, x, w: L[c].w, d: L[c].d }; x += L[c].w + (GAPS[i] ?? 0); return g })
  return { parts, width: x, centreO: parts[2].x + RING }
}
