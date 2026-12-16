// DASTOVIA "Blade": the drawing itself. Every logo file, sheet and plate is made from this one module.
// Units: cap height 160 = 16 modules of 10u. y points down: cap line y = 0, baseline y = 160. Round letters overshoot by 3u.
// Two rules: every short cut leans 3 up, 1 across; one long cut rises 1 in 11 through all eight letters.
import { pathops } from '../../../tools/pathops.mjs'

export const CAP = 160
export const INK = { nero: '#100E0C', ivory: '#F3ECDF', lamp: '#F59E1F', velvet: '#5A0F1C', basalt: '#26211D', ash: '#A79E90' }
export const P = await pathops()
export const r3 = (v) => Math.round(v * 1000) / 1000 || 0
export const move = (d, x, y = 0) => P.transform(d, [1, 0, 0, 1, x, y])
export const size = (d, k, x = 0, y = 0) => P.transform(d, [k, 0, 0, k, x, y])
export const halfTurn = (d, w, h = CAP) => P.transform(d, [-1, 0, 0, -1, w, h])
export const circle = (cx, cy, r) => `M${r3(cx)} ${r3(cy - r)}A${r} ${r} 0 1 1 ${r3(cx)} ${r3(cy + r)}A${r} ${r} 0 1 1 ${r3(cx)} ${r3(cy - r)}Z`

/** Radius of an arc over the chord (x0,y0)-(x1,y1) that bulges by s. */
export const radius = (x0, y0, x1, y1, s) => { const h = Math.hypot(x1 - x0, y1 - y0); return r3((h * h / 4 + s * s) / (2 * s)) }
/** The short cut, a knife: a straight back from the upper point down 3, left 1, and one circular edge that bulges by s to the right. `foot` is where the edge ends. */
export const knife = ([x0, y0, foot, s], y1 = 162) => { const xb = r3(x0 - (y1 - y0) / 3), R = radius(x0, y0, foot, y1, s); return `M${x0} ${y0}A${R} ${R} 0 0 1 ${foot} ${y1}L${xb} ${y1}Z` }
/** The same lean for a closed cut: two arcs between an upper and a lower point, l and r are the bulges. */
export const lens = ([x0, y0, x1, y1, l, r]) => `M${x0} ${y0}A${radius(x0, y0, x1, y1, r)} ${radius(x0, y0, x1, y1, r)} 0 0 1 ${x1} ${y1}A${radius(x0, y0, x1, y1, l)} ${radius(x0, y0, x1, y1, l)} 0 0 1 ${x0} ${y0}Z`

/* ---- D: a block with a waisted back and a half circle (r = 80) in front, opened by one leaning knife cut that leaves through the foot. */
export const D_W = 154
/** The block before it is cut. q: depth of the waist, b: height of the beaks. */
export const block = (q = 22, b = 2.5) => `M0 0L74 0A80 80 0 0 1 74 160L0 160L0 ${160 - b}C${q * 0.75} 148 ${q} 120 ${q} 80C${q} 40 ${q * 0.75} 12 0 ${b}Z`
export const CUT_D = [95, 11, 62, 34] // point x, point y, where the edge leaves the foot, bulge of the edge
export const D = P.subtract(block(), knife(CUT_D))

/* ---- V, the Monument letter, made narrower for a long word. A is its half-turn plus a bar. */
export const V_W = 148
export const V_OUT = 'M0 0L148 0L148 2.5C119 22 91 92 80 160L70 160C59 88 32 19 0 2.5Z'
export const CUT_V = 'M66 -1L125.333 -1C98 40 85 92 76.333 146C75 98 70 44 66 -1Z'
export const V = P.subtract(V_OUT, CUT_V)
const bar = (lower) => P.intersect(`M24 101C50 107 78 105 100 96${lower}Z`, halfTurn(V_OUT, V_W))
export const A = P.union(halfTurn(V, V_W), bar('L100 117C82 111 54 110 18 114'))

/* ---- S, T, I. S and T share one slanted end, so the gap between them is a cut too. */
export const S = 'M104 1L89.500 44.500L86.500 44.500C82 21 71 7 56 7C42 7 33 16 33 29C33 43 46 50 65 62C91 78 106 92 106 117C106 146 84 163 54 163C36 163 18 161.500 2 159L16.500 115.500L19.500 115.500C23 139 33 153 50 153C66 153 75 144 75 130C75 114 61 105.500 44 95C20 80 4 67 4 42C4 15 25 -3 53 -3C72 -3 88 -1.500 104 1Z'
export const T = 'M14 0L138 0L123.500 43.500L120.500 43.500C119 23 109 14 89 13C86 60 87 120 100 157.500L100 160L34 160L34 157.500C48 120 49 60 46 13C26 14 13 23 3 43.500L-.500 43.500Z'
export const I = 'M0 0L54 0L54 2.5C43 40 43 120 54 157.5L54 160L0 160L0 157.5C11 120 11 40 0 2.5Z'

/* ---- O: the circle of the D, with overshoot, opened by the same leaning cut. */
export const O_R = 83
export const CUT_O = [107, 8, 59, 152, 37, 33] // 48 across, 144 down = 1 : 3, centred
export const O = P.subtract(circle(O_R, 80, O_R), lens(CUT_O))

/* ---- Spacing is measured: each letter moves left until the smallest distance to its neighbour is the given number of units. */
export function points(d) {
  const out = []; let p = [0, 0], start = p
  for (const q of d.match(/[MLQCZ][^MLQCZ]*/g)) {
    const n = q.slice(1).trim().split(/[\s,]+/).filter(Boolean).map(Number)
    if (q[0] === 'M') { p = start = n; out.push(p); continue }
    const k = q[0] === 'Z' ? [p, start] : [p, ...n.reduce((o, v, i) => (i % 2 ? [...o, [n[i - 1], v]] : o), [])]
    for (let i = 1; i <= 60; i++) { const u = i / 60; let a = k; while (a.length > 1) a = a.slice(1).map((b, j) => [a[j][0] + (b[0] - a[j][0]) * u, a[j][1] + (b[1] - a[j][1]) * u]); out.push(a[0]) }
    p = k.at(-1)
  }
  return out
}
export function touch(a, b, gap) {
  const B = points(P.simplify(b)); let x = -Infinity
  for (const [ax, ay] of points(P.simplify(a))) for (const [bx, by] of B) { const dy = Math.abs(ay - by); if (dy < gap) x = Math.max(x, ax - bx + Math.sqrt(gap * gap - dy * dy)) }
  return x
}
export function setWord(letters, gaps) {
  let x = 0; const at = [0], parts = [letters[0]]
  for (let i = 1; i < letters.length; i++) { x = Math.round(touch(parts[i - 1], letters[i], gaps[i - 1])); at.push(x); parts.push(move(letters[i], x)) }
  return { at, parts }
}
export const NAME = [...'DASTOVIA']
export const IDS = ['D', 'A1', 'S', 'T', 'O', 'V', 'I', 'A2']
export const GAPS = [12, 9, 11, 11, 11, 12, 12]
const whole = setWord([D, A, S, T, O, V, I, A], GAPS)
export const AT = whole.at
export const W = AT[7] + V_W
export const AXIS = AT[4] + O_R // the centre of the O

/* ---- The long cut. It starts in the opening of the D and ends in the opening of the last A, so the first stem and the last leg stay whole.
   Its centre line passes through the centre of the O and rises 1 in 11. 12u wide, narrowing to 7u. */
export const RISE = 1 / 11
export const line = (x) => r3(80 - (x - AXIS) * RISE)
export const LONG = [60, AT[7] + 73]
const half = [6, 6, 3.5] // half width at the start, at the O, at the end
export const LONG_CUT = (() => { const [a, b] = LONG, m = AXIS, c = (m + b) / 2
  return `M${a} ${r3(line(a) - half[0])}L${m} ${r3(line(m) - half[1])}Q${c} ${r3(line(c) - half[1])} ${b} ${r3(line(b) - half[2])}L${b} ${r3(line(b) + half[2])}Q${c} ${r3(line(c) + half[1])} ${m} ${r3(line(m) + half[1])}L${a} ${r3(line(a) + half[0])}Z` })()
/** The first A has no drawn bar: the stone between its opening and the long cut is the bar. */
const A1 = P.union(halfTurn(V, V_W), bar(`L100 ${line(AT[1] + 100)}L10 ${line(AT[1] + 10)}`))
export const wordWhole = whole.parts.map((d, i) => [IDS[i], d])
export const wordCut = whole.parts.map((d, i) => [IDS[i], P.subtract(i === 1 ? move(A1, AT[1]) : d, LONG_CUT)])

/* ---- The same eight letters drawn for 64 to 200 px wide: hairlines doubled, wider gaps, closed joins, no long cut. */
const V_OUT_S = 'M0 0L148 0L148 6C124 24 97 92 85 160L65 160C54 88 28 24 0 6Z'
const V_S = P.subtract(V_OUT_S, 'M62 -1L113 -1C93 40 81 84 75 132C72 92 66 44 62 -1Z')
const A_S = P.union(halfTurn(V_S, V_W), P.intersect('M20 97L102 97L102 120L10 120Z', halfTurn(V_OUT_S, V_W)))
/** Closed at the foot: at 72 px an open foot and the foot of the A run together. */
export const D_S = P.subtract(block(14, 6), knife([93, 19, 52.333, 39], 141))
const O_S = P.subtract(circle(O_R, 80, O_R), lens([103, 20, 63, 140, 37, 33]))
const S_S = 'M106 1L91 46L84 46C80 25 70 13 56 13C44 13 37 20 37 30C37 43 48 50 66 61C92 77 108 92 108 117C108 146 85 163 54 163C36 163 18 161.500 2 159L17 114L24 114C28 136 37 147 51 147C64 147 72 140 72 129C72 114 60 106 43 96C18 81 3 67 3 42C3 15 25 -3 53 -3C72 -3 89 -1.500 106 1Z'
const T_S = 'M15 0L140 0L124.500 46.500L117 46.500C114 28 106 20 88 19C86 60 87 120 100 154L100 160L34 160L34 154C48 120 49 60 47 19C29 20 18 28 7 46.500L-.500 46.500Z'
const I_S = 'M0 0L54 0L54 6C45 40 45 120 54 154L54 160L0 160L0 154C9 120 9 40 0 6Z'
const small = setWord([D_S, A_S, S_S, T_S, O_S, V_S, I_S, A_S], [17, 13, 15, 15, 15, 17, 17])
export const wordSmall = small.parts.map((d, i) => [IDS[i], d])
export const W_S = small.at[7] + V_W

/* ---- Symbol for 16 to 32 px: wide cut, blunt point, no beaks. */
export const SYMBOL_S = P.subtract(block(12, 12), knife([97, 23, 65, 40]))
