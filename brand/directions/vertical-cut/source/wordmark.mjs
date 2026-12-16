// VYORA wordmark, "The Vertical Cut". Run by build.mjs; exports letters() with parameters so sketches and the final share one drawing.
// Start: Playfair Display SemiBold (SIL OFL 1.1), outlined. What was changed:
//   O, R      hairlines raised by growing the outline; serifs, curled tail and foot cut off
//   V, Y, A   redrawn on one lean (the 9:16 diagonal): the heavy arm keeps Playfair's stress, the hairline arm is "the cut",
//             set off by an upright seam
//   A         no crossbar: it is the V turned half a turn
// Units: cap height H = 100, baseline y = 0, cap line y = -100.
import fs from 'node:fs'

export const H = 100
const f = (n) => +n.toFixed(3)
export const poly = (...p) => 'M' + p.map(([x, y]) => `${f(x)} ${f(y)}`).join('L') + 'Z'

export function letters(P, font, { lean, heavy, hair, seam, grow, stem, yLean = lean, yWidth, gaps }) {
  const glyph = (c) => font.find((g) => g.char === c).d
  // the point at height y where a line leaning k, which starts at x0 on the cap line, reaches the upright x
  const onX = (x0, k, x) => [x, Math.abs((x - x0) / k) - H]
  // grow the outline evenly, inside the original height, so thin parts gain weight and the size stays
  const raise = (d, over) => {
    const [, y0, , y1] = P.bounds(d), s = (H + 2 * over - 2 * grow) / (y1 - y0), mid = (y0 + y1) / 2
    const q = P.transform(d, [1, 0, 0, s, 0, -H / 2 - mid * s])
    return P.union(q, P.stroke(q, { width: 2 * grow, join: 'miter' }))
  }

  // V: the heavy arm runs to the point and is cut upright on the axis; the hairline arm ends upright beside the seam (as in the symbol)
  const W = 2 * lean * H, axis = W / 2
  const V = [poly([0, -H], [heavy, -H], onX(heavy, lean, axis), [axis, 0]),
    poly([W - hair, -H], [W, -H], onX(W, lean, axis + seam), onX(W - hair, lean, axis + seam))]

  // Y: heavy arm and stem are one piece; the hairline arm ends in a vertical cut beside the stem
  const YW = yWidth, r = YW / 2 + stem / 2, l = r - stem
  const Y = [poly([0, -H], [heavy, -H], onX(heavy, yLean, r), [r, 0], [l, 0], onX(0, yLean, l)),
    poly([YW - hair, -H], [YW, -H], onX(YW, yLean, r + seam), onX(YW - hair, yLean, r + seam))]

  const O = [raise(glyph('O'), 1.6)]

  // R: Playfair draws it as two shapes, stem + bowl and tail. Keep the first, square the stem, replace the tail by the heavy arm of the V
  const bowlOnly = glyph('R').split(/(?=M)/)[0], [gx] = P.bounds(glyph('R'))
  const s0 = gx + 10.876 - grow, s1 = s0 + stem, raw = raise(bowlOnly, 0.4) // a touch taller, then clipped flat at the cap line
  const bowl = P.intersect(raw, poly([s0, -H], [s0 + 130, -H], [s0 + 130, -20], [s1, -20], [s1, 0], [s0, 0]))
  const mast = poly([s0, -H], [s1, -H], [s1, 0], [s0, 0])
  const legX = s1 + 2.9, legTop = -52 // the top edge of the leg hides inside the lower hairline of the bowl
  const leg = poly([legX, legTop], [legX + heavy, legTop], [legX + heavy - lean * legTop, 0], [legX - lean * legTop, 0])
  const R = [P.union(bowl, mast, leg)]

  // A: the V, turned half a turn about the middle of the cap height
  const A = V.map((d) => P.transform(d, [-1, 0, 0, -1, W, -H])).reverse()

  let x = 0
  const out = {}
  ;[['V', V], ['Y', Y], ['O', O], ['R', R], ['A', A]].forEach(([name, parts], i) => {
    const b = parts.map((d) => P.bounds(d)), x0 = Math.min(...b.map((q) => q[0])), x1 = Math.max(...b.map((q) => q[2]))
    out[name] = { parts: parts.map((d) => P.transform(d, [1, 0, 0, 1, x - x0, 0])), x, width: f(x1 - x0) }
    x += x1 - x0 + (gaps[i] ?? 0)
  })
  return { glyphs: out, width: f(x) }
}

export const loadFont = (file) => JSON.parse(fs.readFileSync(file, 'utf8')).glyphs
