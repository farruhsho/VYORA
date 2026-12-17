// DASTOVIA, final drawing. Every logo, icon, cover, plate and film must be made from this one module.
// Units: cap height 160 = 16 modules of 10u. y points down: cap line y = 0, baseline y = 160. Round letters overshoot by 3u.
import { pathops } from '../../tools/pathops.mjs'

export const CAP = 160, OVER = 3
export const INK = { nero: '#100E0C', ivory: '#F3ECDF', lamp: '#F59E1F', velvet: '#5A0F1C', basalt: '#26211D', ash: '#A79E90' }
export const P = await pathops()
export const r3 = (v) => Math.round(v * 1000) / 1000 || 0
/** Uniform scale about the origin, then shift. */
export const place = (d, dx = 0, dy = 0, k = 1) => P.transform(d, [k, 0, 0, k, dx, dy])
/** Half-turn inside a letter w units wide. */
export const halfTurn = (d, w, h = CAP) => P.transform(d, [-1, 0, 0, -1, w, h])
/** Radius of the arc over the chord (x0,y0)-(x1,y1) that bulges by s. */
export const radius = (x0, y0, x1, y1, s) => { const h = Math.hypot(x1 - x0, y1 - y0); return r3((h * h / 4 + s * s) / (2 * s)) }
export const disc = (cx, cy, rx, ry = rx) => `M${r3(cx)} ${r3(cy - ry)}A${rx} ${ry} 0 0 1 ${r3(cx)} ${r3(cy + ry)}A${rx} ${ry} 0 0 1 ${r3(cx)} ${r3(cy - ry)}Z`
/** A closed, pointed, upright lens of height h; 9:16 unless w is given. */
export const lens = (cx, cy, h, w = h * 9 / 16) => { const s = w / 2, R = r3((h * h / 4 + s * s) / (2 * s)); return `M${r3(cx)} ${r3(cy - h / 2)}A${R} ${R} 0 0 1 ${r3(cx)} ${r3(cy + h / 2)}A${R} ${R} 0 0 1 ${r3(cx)} ${r3(cy - h / 2)}Z` }

/* ---- D, the symbol. A block with a waisted back and a half-circle front (radius 80), opened by one cut.
   The cut starts at a point 10u under the cap line, runs down a straight back (3 down : 1 left) and leaves through the foot.
   Its front edge is one arc. Cap line of the cut to the baseline it measures 84.375 x 150u: exactly 9:16. */
export const D_W = 162
export const blockD = (front = 82, waist = 13, beak = 2.5) => `M0 0L${front} 0A80 80 0 0 1 ${front} 160L0 160L0 ${160 - beak}C${r3(waist * .72)} 148 ${waist} 120 ${waist} 80C${waist} 40 ${r3(waist * .72)} 12 0 ${beak}Z`
/** The light. ax, ay: the point. foot: width of the exit, whose two sides are parallel. bulge: of the front arc. reach: how far it is drawn past the baseline. */
export const CUT_D = { ax: 86, ay: 10, foot: 16, bulge: 54.307 }
export const cut = ({ ax, ay, foot, bulge, end = 8 } = CUT_D, y1 = CAP, reach = 6) => {
  const back = (y) => r3(ax - (y - ay) / 3), xf = r3(back(y1) + end), R = radius(ax, ay, xf, y1, bulge), yb = y1 + reach
  const arc = `M${ax} ${ay}A${R} ${R} 0 0 1 ${xf} ${y1}L${back(y1)} ${y1}Z`
  return P.union(arc, `M${back(y1 - 22)} ${y1 - 22}L${back(yb)} ${yb}L${r3(back(yb) + foot)} ${yb}L${r3(back(y1 - 22) + foot)} ${y1 - 22}Z`)
}
const D = P.subtract(blockD(), cut())
/** The light alone, cut off at the baseline. */
export const lightD = P.intersect(cut(), 'M-50 0H300V160H-50Z')

/* ---- O: the O of the Monument logo that the founder chose, unchanged. Circle of radius 83; the counter is the overlap of two
   more circles of the same radius, moved apart until the overlap is exactly 9:16 (79.8 x 141.9u). */
export const O_W = 166
export const LENS_H = (() => { const q = 9 / 16; return (2 * 83 * q) / (0.5 + q * q / 2) })()
const O = P.subtract(disc(83, 80, 83), lens(83, 80, LENS_H))

/* ---- V: one off-centre cut. The left stays stone, the right becomes a stroke of light. A is the V after a half-turn, plus a chisel stroke. */
export const V_W = 144
const outsideV = '144 0L144 2.5C117 18 98 88 82.5 160L73.5 160C58 88 30 18 0 2.5Z'
const V = 'M0 0L70 0C74 45 77.5 95 78.5 143C86 93 96 43 114.5 0L' + outsideV
const solidA = halfTurn('M0 0L' + outsideV, V_W)
const BAR = 'M84 102L84 127C70 119 46 117 20 120L27 106C48 110 69 109 84 102Z'
const A = P.union(halfTurn(V, V_W), P.intersect(BAR, solidA))

/* ---- S: its own half-turn, two cuts, upright ends. T: waisted stem, arms ending upright like the S. I: the waisted block. */
export const S_W = 108, T_W = 118, I_W = 62
const S = 'M95 3C83 -1 70 -3 57 -3C24 -3 2 17 2 47C2 84 68 98 68 127C68 141 60 150 47 150C32 150 20 137 13 114L13 157C25 161 38 163 51 163C84 163 106 143 106 113C106 76 40 62 40 33C40 19 48 10 61 10C76 10 88 23 95 46Z'
const T = 'M0 0L118 0L118 43C109 25 96 14.5 79 13.5C78.5 36 78 56 78 80C78 122 81 148 90 157.5L90 160L28 160L28 157.5C37 148 40 122 40 80C40 56 39.5 36 39 13.5C22 14.5 9 25 0 43Z'
const I = 'M0 0L62 0L62 2.5C53 12 50 40 50 80C50 120 53 148 62 157.5L62 160L0 160L0 157.5C9 148 12 120 12 80C12 40 9 12 0 2.5Z'
export const GLYPH = { D: [D, D_W], A: [A, V_W], S: [S, S_W], T: [T, T_W], O: [O, O_W], V: [V, V_W], I: [I, I_W] }
/** Gap after each letter: D A S T O V I. Negative: the boxes overlap; the ink never touches (see check.mjs). */
export const GAPS = [-9, -1, 7, 5, -15, 10, 10]

export const ID = ['D', 'A1', 'S', 'T', 'O', 'V', 'I', 'A2']
export const setWord = (glyphs = GLYPH, gaps = GAPS) => {
  let x = 0
  const letters = [...'DASTOVIA'].map((c, i) => { const [d, w] = glyphs[c], at = x; x += w + (gaps[i] ?? 0); return { id: ID[i], x: at, w, d: place(d, at) } })
  return { letters, width: x }
}
export const WORD = setWord()

/* ---- The same eight letters drawn for names 72 to 160 px wide: thin strokes doubled, blunt beaks, more air. The D keeps its cut (same point, same
   straight back), but the foot is closed: at 72 px an exit of one pixel would break the letter in two. */
export const CUT_D_S = { ax: 79, ay: 19, bulge: 50, end: 12 }
const closedCut = ({ ax, ay, bulge, end }, y1) => { const b = r3(ax - (y1 - ay) / 3), R = radius(ax, ay, b + end, y1, bulge); return `M${ax} ${ay}A${R} ${R} 0 0 1 ${b + end} ${y1}L${b} ${y1}Z` }
const blockS = (front) => `M0 0L${front} 0A80 80 0 0 1 ${front} 160L0 160L0 152C6 142 7 118 7 80C7 42 6 18 0 8Z`
const sD = P.subtract(blockS(70), closedCut(CUT_D_S, 140))
const sO = P.subtract(disc(69, 80, 69, 83), lens(69, 80, 122))
const sOut = '132 0L132 9C114 30 98 92 86 160L63 160C50 92 22 30 0 9Z'
const sV = 'M0 0L59 0C63 44 68 90 70 125C78 88 86 43 101 0L' + sOut
const sA = P.union(halfTurn(sV, 132), P.intersect('M84 101L84 125C68 121 46 121 18 123L24 101Z', halfTurn('M0 0L' + sOut, 132)))
const sS = 'M89 4C78 -1 66 -3 54 -3C22 -3 2 16 2 47C2 84 60 99 60 123C60 135 53 142 44 142C30 142 19 132 11 113L11 156C22 161 34 163 46 163C78 163 98 144 98 113C98 76 40 61 40 37C40 25 47 18 56 18C70 18 81 28 89 47Z'
const sT = 'M0 0L110 0L110 44C102 29 90 22 75 21L75 80C75 120 77 142 84 152L84 160L26 160L26 152C33 142 35 120 35 80L35 21C20 22 8 29 0 44Z'
const sI = 'M0 0L54 0L54 8C48 18 47 42 47 80C47 118 48 142 54 152L54 160L0 160L0 152C6 142 7 118 7 80C7 42 6 18 0 8Z'
export const GLYPH_S = { D: [sD, 150], A: [sA, 132], S: [sS, 100], T: [sT, 110], O: [sO, 138], V: [sV, 132], I: [sI, 54] }
export const GAPS_S = [-3, 5, 11, 9, -6, 15, 15]
export const WORD_S = setWord(GLYPH_S, GAPS_S)

/* ---- Pixel drawings of the symbol, in whole pixels: straight edges sit on pixel lines. From 24 px the foot is open, at 16 px it is closed.
   x, y, w, h: the D. ax, ay: point of the cut. fx, fw: its foot. bulge: its front edge. closed: stone left under the cut. */
export const pixelD = ({ x, y, w, h, ax, ay, fx, fw, bulge, closed = 0, waist = 0 }) => {
  const r = h / 2, xr = x + w - r, yb = r3(y + h - closed), b = waist * .5
  const back = waist ? `L${x} ${y + h}L${x} ${r3(y + h - b)}C${r3(x + waist * .72)} ${r3(y + h * .925)} ${x + waist} ${r3(y + h * .75)} ${x + waist} ${y + r}C${x + waist} ${r3(y + h * .25)} ${r3(x + waist * .72)} ${r3(y + h * .075)} ${x} ${r3(y + b)}Z` : `L${x} ${y + h}Z`
  const R = radius(ax, ay, fx + fw, yb, bulge)
  return P.subtract(`M${x} ${y}L${xr} ${y}A${r} ${r} 0 0 1 ${xr} ${y + h}${back}`, `M${ax} ${ay}A${R} ${R} 0 0 1 ${r3(fx + fw)} ${yb}${closed ? '' : `V${yb + 2}H${fx}`}L${fx} ${yb}Z`)
}
/** Inside a tile (favicon). */
export const TILE_PX = {
  16: { x: 2, y: 2, w: 12, h: 12, ax: 8, ay: 3.4, fx: 4.8, fw: 1, bulge: 3.6, closed: 1.5 },
  24: { x: 3, y: 3, w: 18, h: 18, ax: 11.5, ay: 4.5, fx: 6.8, fw: 2.2, bulge: 5.6 },
  32: { x: 4, y: 4, w: 24, h: 24, ax: 15.4, ay: 5.8, fx: 8.8, fw: 2.6, bulge: 7.6 },
  48: { x: 6, y: 6, w: 36, h: 36, ax: 24, ay: 8.4, fx: 13.2, fw: 3.6, bulge: 11.4, waist: 2 },
}
/** Without a tile. */
export const FREE_PX = {
  16: { x: 1, y: 1, w: 14, h: 14, ax: 8, ay: 2.6, fx: 4.2, fw: 1, bulge: 4.6, closed: 1.6 },
  24: { x: 2, y: 2, w: 20, h: 20, ax: 12, ay: 3.6, fx: 6.4, fw: 2.4, bulge: 6.4 },
}

/* ---- Monogram: the first and the last letter, closer than in the name. */
export const MONO_W = 146 + V_W
export const monogram = [['D', D], ['A', place(A, 146)]]

/* ---- Secondary logo, the slab: one upright 9:16 stone, 180 x 320u. The D stands on the name, the stone above stays empty. Real cut-outs. */
export const SLAB = { w: 180, h: 320, m: 18 }
export const slab = (() => {
  const { w, h, m } = SLAB, inner = w - 2 * m, k = inner / D_W, kn = inner / WORD_S.width, name = WORD_S.letters.map((l) => l.d).join(''), yName = h - m - 160 * kn
  return P.subtract(`M0 0H${w}V${h}H0Z`, P.union(place(D, m, yName - 22 - 160 * k, k), place(name, m, yName, kn)))
})()

/* ---- The initial: the D is 1.3 times as high and hangs below the line, like the first letter of an old book. Posters and title cards only. */
export const INITIAL = (() => { const k = 1.3, [, ...rest] = WORD.letters, dx = D_W * k + 5 - rest[0].x; return { k, h: 160 * k, width: WORD.width + dx, letters: [{ id: 'D', d: place(D, 0, 0, k) }, ...rest.map((l) => ({ ...l, d: place(l.d, dx) }))] } })()
