// VYORA "Monument": the drawing itself. Every logo file, animation and grid sheet is made from this one module.
// Units: cap height 160 = 16 modules of 10u. y points down, cap line y = 0, baseline y = 160.
import { pathops } from '../../../tools/pathops.mjs'

export const CAP = 160
export const INK = { nero: '#100E0C', ivory: '#F3ECDF', lamp: '#F59E1F' }
const r3 = (v) => Math.round(v * 1000) / 1000 || 0

const each = (d, fn) => d.replace(/([MLCA])([^MLCAZ]*)/g, (_, c, a) => {
  const n = a.trim().split(/[\s,]+/).map(Number)
  return c === 'A' ? `A${n.slice(0, 5).join(' ')} ${fn(n[5], n[6]).map(r3).join(' ')}`
    : c + n.reduce((o, v, i) => (i % 2 ? [...o, ...fn(n[i - 1], v)] : o), []).map(r3).join(' ')
})
/** Shift absolute path data. */
export const move = (d, dx, dy = 0) => each(d, (x, y) => [x + dx, y + dy])
/** Half-turn inside a w x h box. */
export const halfTurn = (d, w, h = CAP) => each(d, (x, y) => [w - x, h - y])
/** Uniform scale about the origin, then shift (arc radii scale too). */
export const size = (d, k, dx = 0, dy = 0) => each(d.replace(/A([\d.]+) ([\d.]+)/g, (_, a, b) => `A${r3(a * k)} ${r3(b * k)}`), (x, y) => [x * k + dx, y * k + dy])

/* ---- V, the cut. Outside: two mirrored concave arcs to a 6u tip. Inside: one cut, off centre, so the left stays stone and the right becomes light.
   `open` (0..1) is used by the animations: 0 = solid block, 1 = finished letter. */
export const V_W = 170
export function drawV({ open = 1, lip = [78, 147], apex = [87.5, 147], bow = [[83, 45], [87, 97], [95, 91], [111.5, 40]], tip = 3, beak = 2.5, arc = [[37, 17.5], [68, 87]] } = {}) {
  const W = V_W, m = W / 2, t = (a, b) => a + (b - a) * open
  const right = t(lip[0], lip[1]), q1 = [t(bow[1][0], bow[2][0]), t(bow[1][1], bow[2][1])], q2 = [t(bow[0][0], bow[3][0]), t(bow[0][1], bow[3][1])]
  const n = (...v) => v.map(r3).join(' ')
  return `M0 0L${n(lip[0])} 0C${n(...bow[0], ...bow[1], ...apex)}C${n(...q1, ...q2, right)} 0L${W} 0L${W} ${beak}C${n(W - arc[0][0], arc[0][1], W - arc[1][0], arc[1][1], m + tip)} ${CAP}L${n(m - tip)} ${CAP}C${n(...arc[1], ...arc[0])} 0 ${beak}Z`
}
/** The light inside the V: the exact shape that the cut removes. */
export const beam = 'M78 0C83 45 87 97 87.5 147C95 91 111.5 40 147 0Z'
export const V = drawV()
/** Drawn for 16 to 32 px: wider cut, blunt tip and beaks, no hairline. */
export const V_SMALL = drawV({ lip: [72, 127], apex: [86, 121], bow: [[78, 40], [84, 84], [91, 80], [101, 40]], tip: 7.5, beak: 11, arc: [[30, 25], [61, 93]] })

/* ---- Y: the same beaks and arcs, the stem swells into a foot. */
export const Y_W = 164
export const drawY = (open = 1) => {
  const x = (a, b) => r3(a + (b - a) * open)
  return `M0 0L73 0C76 30 83 61 92 88C${x(83, 98)} ${x(61, 55)} ${x(76, 112)} ${x(30, 24)} ${x(73, 137)} 0L${Y_W} 0L${Y_W} 2.5C127 17.5 97 60 97 102C97 130 106 150 124 157.5L124 160L32 160L32 157.5C50 150 58 130 58 102C58 60 37 17.5 0 2.5Z`
}
export const Y = drawY()

/* ---- O: a circle. Its counter is the overlap of two more circles of the same radius, moved apart until the overlap is exactly 9:16. */
export const O_R = 83, O_W = 166
export const LENS = (() => { const ratio = 9 / 16, h = (2 * O_R * ratio) / (0.5 + ratio * ratio / 2); return { h, w: h * ratio, shift: O_R - (h * ratio) / 2 } })()
export const circle = (cx, cy, r) => `M${r3(cx)} ${r3(cy - r)}A${r3(r)} ${r3(r)} 0 1 1 ${r3(cx)} ${r3(cy + r)}A${r3(r)} ${r3(r)} 0 1 1 ${r3(cx)} ${r3(cy - r)}Z`
/** A lens of height h; `open` scales its width. Counter-clockwise, so it is a hole inside `circle`. */
export function lens(cx, cy, h, open = 1) {
  const s = (h * 9 / 16 / 2) * open
  if (s < 0.05) return ''
  const R = r3((h * h / 4 + s * s) / (2 * s)), a = `${r3(cx)} ${r3(cy - h / 2)}`, b = `${r3(cx)} ${r3(cy + h / 2)}`
  return `M${a}A${R} ${R} 0 0 0 ${b}A${R} ${R} 0 0 0 ${a}Z`
}
export const drawO = (open = 1) => circle(O_R, 80, O_R) + lens(O_R, 80, LENS.h, open)
export const O = drawO()

/* ---- R: waisted stem, round bowl, and a leg that is a second blade. */
export const R_W = 166
export const drawR = (open = 1) => {
  const x = (v) => r3(53 + (v - 53) * open)
  return `M0 0L82 0C108 0 126 18 126 43C126 64 112 80 88 86C99 116 129 146 ${R_W} 157.5L${R_W} 160L108 160C90 142 74 116 64 88L53 88C53 124 58 146 72 157.5L72 160L0 160L0 157.5C10 148 14 120 14 80C14 40 10 12 0 2.5Z`
    + (open > 0.01 ? `M53 9.5L53 78.5C${x(74)} 76 ${x(85)} 62 ${x(85)} 44C${x(85)} 26 ${x(74)} 12 53 9.5Z` : '')
}
export const R = drawR()

/* ---- A: the V after a half-turn, plus one chisel stroke. */
export const BAR = 'M95 107L95 130C80 121 56 119 30 122L36 111C60 115 80 114 95 107Z'

/* ---- Spacing. Negative: overlap. V joins Y on the cap line (an arch), R joins A on the baseline (a bowl). */
export const GAP = { VY: -22, YO: -17, OR: 18, RA: -22 }
export const AT = (() => { const v = 0, y = V_W + GAP.VY, o = y + Y_W + GAP.YO, r = o + O_W + GAP.OR, a = r + R_W + GAP.RA; return { V: v, Y: y, O: o, R: r, A: a, width: a + V_W, axis: o + O_R } })()

export async function letters() {
  const P = await pathops()
  // the bar is trimmed to the silhouette of the letter, so it can never stick out of the light stroke
  const A = P.union(halfTurn(V, V_W), P.intersect(BAR, halfTurn(drawV({ open: 0 }), V_W)))
  const VY = P.union(V, move(Y, AT.Y)), RA = P.union(move(R, AT.R), move(A, AT.A))
  return { P, A, VY, RA, wordmark: [['VY', VY], ['O', move(O, AT.O)], ['RA', RA]],
    open: [['V', V], ['Y', move(Y, AT.Y + 30)], ['O', move(O, AT.O + 30)], ['R', move(R, AT.R + 30)], ['A', move(A, AT.A + 60)]] }
}

/* ---- Monogram: V and its half-turn. The two light strokes close into a lens: first letter, lens, last letter. */
export const MONO_SHIFT = 85, MONO_W = V_W + MONO_SHIFT
export const monogram = (P) => P.union(V, move(halfTurn(V, V_W), MONO_SHIFT))

/* ---- Seal: the lens of the O, solid, with the V cut into it. 180 x 320 (9:16). */
export const SEAL = { w: 180, h: 320, k: 0.85, y: 100 }
export const seal = (P) => P.subtract(lens(90, 160, 320), size(V, SEAL.k, 90 - (V_W / 2) * SEAL.k, SEAL.y))
