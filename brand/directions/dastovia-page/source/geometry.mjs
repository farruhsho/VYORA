// DASTOVIA "Page": the drawing itself. Every logo file and grid sheet is made from this one module.
// Units: cap height 160 = 16 modules of 10u. y points down, cap line y = 0, baseline y = 160.
import { pathops } from '../../../tools/pathops.mjs'

export const CAP = 160
export const INK = { nero: '#100E0C', ivory: '#F3ECDF', velvet: '#5A0F1C', lamp: '#F59E1F' }
export const r3 = (v) => Math.round(v * 1000) / 1000 || 0
const n = (...v) => v.map(r3).join(' ')

const each = (d, fn) => d.replace(/([MLCA])([^MLCAZ]*)/g, (_, c, a) => {
  const v = a.trim().split(/[\s,]+/).map(Number)
  return c === 'A' ? `A${v.slice(0, 5).join(' ')} ${fn(v[5], v[6]).map(r3).join(' ')}`
    : c + v.reduce((o, q, i) => (i % 2 ? [...o, ...fn(v[i - 1], q)] : o), []).map(r3).join(' ')
})
export const move = (d, dx, dy = 0) => each(d, (x, y) => [x + dx, y + dy])
export const halfTurn = (d, w, h = CAP) => each(d, (x, y) => [w - x, h - y])
export const size = (d, k, dx = 0, dy = 0) => each(d.replace(/A([\d.]+) ([\d.]+)/g, (_, a, b) => `A${r3(a * k)} ${r3(b * k)}`), (x, y) => [x * k + dx, y * k + dy])
export const circle = (cx, cy, r) => `M${n(cx, cy - r)}A${n(r, r)} 0 1 1 ${n(cx, cy + r)}A${n(r, r)} 0 1 1 ${n(cx, cy - r)}Z`

/* ---- D, the doorway. A solid block opened by one cut. The bowl is the difference of two equal circles (radius 80, `shift` apart).
   The opening is exactly 9:16: from its point under the cap line down to the floor, where the light leaves the letter.
   Its left edge, the cloth drawn aside, is one arc that stands upright on the baseline. */
export const D_W = 161, D_R = 80
export const D_REG = { shift: 26, foot: 51, tip: 73, waist: 14, beak: 2.5 }
export const door = (o = D_REG) => {
  const c = D_W - D_R, ix = c - o.shift, right = ix + D_R, w = right - o.foot, h = w * 16 / 9, top = CAP - h
  const apex = ix + Math.sqrt(D_R ** 2 - (80 - top) ** 2), dx = apex - o.foot
  return { c, ix, right, w, h, top, apex, R: (dx * dx + h * h) / (2 * dx), tipY: 80 + Math.sqrt(D_R ** 2 - (o.tip - ix) ** 2) }
}
/** Finished outline of the D. */
export function drawD(o = D_REG) {
  const q = door(o), w = o.waist
  return `M0 0L${n(q.c)} 0A80 80 0 0 1 ${D_W} 80A80 80 0 0 1 ${n(q.c)} 160L${n(o.tip)} 160L${n(o.tip, q.tipY)}A80 80 0 0 0 ${n(q.right)} 80A80 80 0 0 0 ${n(q.apex, q.top)}`
    + `A${n(q.R, q.R)} 0 0 0 ${n(o.foot)} 160L0 160L0 ${n(160 - o.beak)}C${n(w * .72, 148, w, 120, w, 80)}C${n(w, 40, w * .72, 12, 0, o.beak)}Z`
}
/** The light alone: what the cut takes out of the D. */
export const drawLight = (o = D_REG) => { const q = door(o); return `M${n(q.apex, q.top)}A80 80 0 0 1 ${n(q.right)} 80A80 80 0 0 1 ${n(o.tip, q.tipY)}L${n(o.tip)} 160L${n(o.foot)} 160A${n(q.R, q.R)} 0 0 1 ${n(q.apex, q.top)}Z` }

/* ---- V: two mirrored arcs to a 6u tip, one off-centre cut (from the approved Monument V, 150 instead of 170 wide). A: its half-turn plus a chisel bar. */
export const V_REG = { w: 150, lip: [70, 129], apex: [77, 146], bow: [[74, 45], [77, 97], [83, 91], [98, 40]], tip: 3.5, beak: 2.5, arc: [[33, 17.5], [60, 87]] }
export function drawV(o = V_REG, open = true) {
  const W = o.w, m = W / 2, [[a, b], [c, d]] = o.arc
  const cut = open ? `L${n(o.lip[0])} 0C${n(...o.bow[0], ...o.bow[1], ...o.apex)}C${n(...o.bow[2], ...o.bow[3], o.lip[1])} 0` : ''
  return `M0 0${cut}L${W} 0L${n(W, o.beak)}C${n(W - a, b, W - c, d, m + o.tip)} 160L${n(m - o.tip)} 160C${n(c, d, a, b, 0, o.beak)}Z`
}
export const BAR_REG = 'M85 106L85 130C71 121 49 119 24 122L30 110C53 114 71 113 85 106Z'

/* ---- S: a block with two blade cuts, one from the right, one from the left. */
export const S_W = 112
export const S_REG = 'M102 0L102 48C94 23 78 9 59 9C46 9 39 16.5 39 28C39 43 53 52 72 63C99 78 112 92 112 115C112 143 89 160 58 160L4 160L4 110C12 137 31 151 51 151C67 151 76 143 76 130.5C76 115 63 106 43 94C17 79 4 66 4 44C4 17 27 0 55 0Z'

/* ---- T: arms with dropped beaks, so it stays a T of architecture and not two swept arcs. */
export const T_W = 134
export const T_REG = 'M0 0L134 0L134 43C127 22 114 12 90 11C88 34 87 56 87 80C87 120 91 148 102 157.5L102 160L32 160L32 157.5C43 148 47 120 47 80C47 56 46 34 44 11C20 12 7 22 0 43Z'

/* ---- I: the waisted block. */
export const I_W = 68
export const I_REG = 'M0 0L68 0L68 2.5C58 12 54 40 54 80C54 120 58 148 68 157.5L68 160L0 160L0 157.5C10 148 14 120 14 80C14 40 10 12 0 2.5Z'

/* ---- O: a circle; its counter is an exact 9:16 lens (unchanged from the approved Monument O). */
export const O_R = 83, O_W = 166
export const LENS = (() => { const q = 9 / 16, h = (2 * O_R * q) / (0.5 + q * q / 2); return { h, w: h * q, shift: O_R - (h * q) / 2 } })()
export function lens(cx, cy, h, w = h * 9 / 16) {
  const s = w / 2, R = r3((h * h / 4 + s * s) / (2 * s)), a = n(cx, cy - h / 2), b = n(cx, cy + h / 2)
  return `M${a}A${R} ${R} 0 0 0 ${b}A${R} ${R} 0 0 0 ${a}Z`
}
export const O_REG = circle(O_R, 80, O_R) + lens(O_R, 80, LENS.h)

export const P = await pathops()
export const makeA = (v = V_REG, bar = BAR_REG) => P.union(halfTurn(drawV(v), v.w), P.intersect(bar, halfTurn(drawV(v, false), v.w)))

/* ---- The small cut, for names under about 140 px: thicker strokes of light, blunter beaks, wider doors. Same skeleton, same widths. */
export const D_SMALL = { shift: 31, foot: 49, tip: 72, waist: 12, beak: 5 }
export const V_TEXT = { w: 150, lip: [64, 121], apex: [75, 137], bow: [[67, 42], [69, 88], [84, 90], [97, 40]], tip: 6, beak: 6, arc: [[29, 20], [56, 90]] }
export const BAR_TEXT = 'M90 106L90 134C73 126 48 124 18 126L26 109C52 113 73 112 90 106Z'
export const S_SMALL = S_REG.replace('M102 0L102 48C94 23 78 9 59 9C46 9 39 16.5 39 28', 'M102 0L102 50C92 26 78 13 60 13C47 13 40 19 40 29').replace('L4 110C12 137 31 151 51 151C67 151 76 143 76 130.5', 'L4 108C14 134 31 147 51 147C66 147 75 141 75 130')
export const T_SMALL = T_REG.replace('C127 22 114 12 90 11', 'C125 27 112 17 90 17').replace('44 11C20 12 7 22 0 43', '44 17C22 17 9 27 0 43')

/** Letters and their widths, then the gaps between them (negative: the beaks reach over each other). */
export const SET = { D: [drawD(), D_W], A: [makeA(), V_REG.w], S: [S_REG, S_W], T: [T_REG, T_W], O: [O_REG, O_W], V: [drawV(), V_REG.w], I: [I_REG, I_W] }
export const SET_SMALL = { ...SET, D: [drawD(D_SMALL), D_W], A: [makeA(V_TEXT, BAR_TEXT), 150], S: [S_SMALL, S_W], T: [T_SMALL, T_W], V: [drawV(V_TEXT), 150], O: [circle(O_R, 80, O_R) + lens(O_R, 80, LENS.h - 4, LENS.w + 4), O_W] }
//                    DA  AS ST TO  OV  VI IA
export const GAPS = [-14, 9, 13, 3, -9, 8, 8]
export const GAPS_SMALL = [-6, 14, 18, 9, -3, 14, 14]
export function compose(set, gaps, word = 'DASTOVIA') {
  let x = 0
  const parts = [...word].map((ch, i) => { const [d, w] = set[ch], at = x; x += w + (gaps[i] ?? 0); return { id: ch + (word.indexOf(ch) === i ? '' : '2'), d: move(d, at), x: at, w } })
  return { parts, width: parts.at(-1).x + parts.at(-1).w }
}

/* ---- Larger doors for small places. */
export const D_ICON = { shift: 29, foot: 50, tip: 73, waist: 13, beak: 4 }
export const D_TINY = { shift: 36, foot: 48, tip: 75, waist: 9, beak: 9 }
/** 16 px: 32 x 32 units, 1 px = 2 units. Stands on the lower edge like the app icon. */
export const D_16 = 'M4 6L16 6C23.500 6 28 11.500 28 19C28 26.500 23.500 32 16 32L16 29C20.500 28 23 24.500 23 19C23 14.500 21.500 11.200 18.500 9.500C14.500 14.500 12.200 22 12 32L4 32Z'

/* ---- The tile: a square stone with the D cut into it, standing on the lower edge. The same picture as the app icon. Used beside the name. */
export const TILE = 230
export const tile = () => P.subtract(`M0 0H${TILE}V${TILE}H0Z`, size(drawD(D_ICON), 1.1, TILE / 2 - 80.5 * 1.1 + 2, TILE - 176))
