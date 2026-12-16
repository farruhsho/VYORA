// DASTOVIA "Lens": the drawing itself. Every file in svg/, the grid sheet and the board come from this one module.
// Units: cap height 160 = 16 modules of 10u. y points down, cap line y = 0, baseline y = 160.
import { pathops } from '../../../tools/pathops.mjs'

export const CAP = 160, OVER = 3
export const INK = { nero: '#100E0C', ivory: '#F3ECDF', velvet: '#5A0F1C', lamp: '#F59E1F' }
export const P = await pathops()
const r3 = (v) => Math.round(v * 1000) / 1000 || 0
/** Uniform scale about the origin, then shift. */
export const place = (d, dx = 0, dy = 0, k = 1) => P.transform(d, [k, 0, 0, k, dx, dy])
/** Half-turn inside a letter w units wide. */
export const halfTurn = (d, w) => P.transform(d, [-1, 0, 0, -1, w, CAP])

/* ---- The light. Cap line to baseline it is 9 x 16 modules (90 x 160u), open 1 module at each end.
   Both edges are arcs of radius 100: half the height is 80, the bulge is 40, and (80^2 + 40^2) / (2 * 40) = 100. */
export const LIGHT = { w: 90, h: 160, gap: 10, r: 100 }
export const light = (cx, reach = 8) => {
  const a = r3(cx - LIGHT.gap / 2), b = r3(cx + LIGHT.gap / 2), R = LIGHT.r
  return `M${a} ${-reach}L${a} 0A${R} ${R} 0 0 0 ${a} 160L${a} ${160 + reach}L${b} ${160 + reach}L${b} 160A${R} ${R} 0 0 0 ${b} 0L${b} ${-reach}Z`
}
/** A closed, pointed lens of height h (9:16 unless w is given). Used where the openings would fill in. */
export const lens = (cx, cy, h, w = h * 9 / 16) => { const s = w / 2, R = r3((h * h / 4 + s * s) / (2 * s)); return `M${r3(cx)} ${r3(cy - h / 2)}A${R} ${R} 0 0 1 ${r3(cx)} ${r3(cy + h / 2)}A${R} ${R} 0 0 1 ${r3(cx)} ${r3(cy - h / 2)}Z` }
export const disc = (cx, cy, rx, ry = rx) => `M${r3(cx)} ${r3(cy - ry)}A${rx} ${ry} 0 0 1 ${r3(cx)} ${r3(cy + ry)}A${rx} ${ry} 0 0 1 ${r3(cx)} ${r3(cy - ry)}Z`

/* ---- D, the symbol: a block with a waisted back and a round front (radius 80), and the light between them. */
export const D_W = 176, D_AXIS = 89
export const blockD = (cx = 96, rx = 80, w = 10) => `M0 0L${cx} 0A${rx} 80 0 0 1 ${cx} 160L0 160L0 157.5C${r3(w * .7)} 148 ${w} 120 ${w} 80C${w} 40 ${r3(w * .7)} 12 0 2.5Z`
const D = P.subtract(blockD(), light(D_AXIS))

/* ---- O: the O the founder chose, unchanged. Circle of radius 83 (3u overshoot); its counter is the overlap of two more
   circles of the same radius, moved apart until the overlap is exactly 9:16 (79.8 x 141.9u). Closed: the light is inside. */
export const O_W = 166
export const LENS_H = (() => { const q = 9 / 16; return (2 * 83 * q) / (0.5 + q * q / 2) })()
const O = P.subtract(disc(83, 80, 83), lens(83, 80, LENS_H))

/* ---- V: one off-centre cut. The left stays stone, the right becomes a blade. A is the V after a half-turn, plus a chisel stroke. */
export const V_W = 144
const outsideV = '144 0L144 2.5C117 18 98 88 82.5 160L73.5 160C58 88 30 18 0 2.5Z'
const V = 'M0 0L70 0C74 45 77.5 95 78.5 143C86 93 96 43 114.5 0L' + outsideV
const solidA = halfTurn('M0 0L' + outsideV, V_W)
const BAR = 'M84 102L84 127C70 119 46 117 20 120L27 106C48 110 69 109 84 102Z'
const A = P.union(halfTurn(V, V_W), P.intersect(BAR, solidA))

/* ---- S: its own half-turn. Two cuts, one from each side. */
export const S_W = 100
const S = 'M89.5 2.5C78.5 -1.2 66.5 -3 53.5 -3C22 -3 2 17 2 48C2 83 64 100 64 126.5C64 140 56 149 44 149C28 149 16 136 7 114L10.5 157.5C21.5 161.2 33.5 163 46.5 163C78 163 98 143 98 112C98 77 36 60 36 33.5C36 20 44 11 56 11C72 11 84 24 93 46Z'

/* ---- T and I: waisted stems. The arms of the T end in the same blades as the S. */
export const T_W = 114, I_W = 60
const T = 'M0 0L114 0L111 42C102 24 90 14.5 76 13.5C75.5 36 75.5 56 75.5 80C75.5 122 78.5 148 87 157.5L87 160L27 160L27 157.5C35.5 148 38.5 122 38.5 80C38.5 56 38.5 36 38 13.5C24 14.5 12 24 3 42Z'
const I = 'M0 0L60 0L60 2.5C52 12 48.5 40 48.5 80C48.5 120 52 148 60 157.5L60 160L0 160L0 157.5C8 148 11.5 120 11.5 80C11.5 40 8 12 0 2.5Z'

export const GLYPH = { D: [D, D_W], A: [A, V_W], S: [S, S_W], T: [T, T_W], O: [O, O_W], V: [V, V_W], I: [I, I_W] }
/** Gap after each letter: D A S T O V I. Negative means the boxes overlap; the ink never touches. */
export const GAPS = [-21, 2, 5, 2, -24, 9, 9]

/* ---- Small size, for names 72 to 160 px wide: closed lenses, blunt beaks, thin strokes doubled, letters a little narrower, more air. */
const sD = P.subtract('M0 0L78 0A70 80 0 0 1 78 160L0 160L0 152C6 142 7 118 7 80C7 42 6 18 0 8Z', lens(78, 80, 120))
const sO = P.subtract(disc(68, 80, 68, 83), lens(68, 80, 120))
const sOut = '132 0L132 9C114 30 98 92 86 160L63 160C50 92 22 30 0 9Z'
const sV = 'M0 0L59 0C63 44 68 90 70 125C78 88 86 43 101 0L' + sOut
const sA = P.union(halfTurn(sV, 132), P.intersect('M84 103L84 125C68 121 46 121 18 123L24 103Z', halfTurn('M0 0L' + sOut, 132)))
const sS = 'M86 4C77 0 66 -3 53 -3C21 -3 2 16 2 47C2 84 57 100 57 123C57 135 51 142 42 142C29 142 17 132 8 114L10 156C19 160 30 163 43 163C75 163 94 144 94 113C94 76 39 60 39 37C39 25 45 18 54 18C67 18 79 28 88 46Z'
const sT = 'M0 0L106 0L104 42C96 28 86 22 73 21L73 80C73 120 75 142 82 152L82 160L24 160L24 152C31 142 33 120 33 80L33 21C20 22 10 28 2 42Z'
const sI = 'M0 0L54 0L54 8C48 18 47 42 47 80C47 118 48 142 54 152L54 160L0 160L0 152C6 142 7 118 7 80C7 42 6 18 0 8Z'
export const GLYPH_S = { D: [sD, 148], A: [sA, 132], S: [sS, 96], T: [sT, 106], O: [sO, 136], V: [sV, 132], I: [sI, 54] }
export const GAPS_S = [-8, 7, 8, 8, -11, 15, 15]

export const ID = ['D', 'A1', 'S', 'T', 'O', 'V', 'I', 'A2']
export const setWord = (glyphs = GLYPH, gaps = GAPS) => {
  let x = 0
  const letters = [...'DASTOVIA'].map((c, i) => { const [d, w] = glyphs[c], at = x; x += w + (gaps[i] ?? 0); return { id: ID[i], x: at, w, d: place(d, at) } })
  return { letters, width: x }
}
export const WORD = setWord()
export const WORD_S = setWord(GLYPH_S, GAPS_S)
