// Round 1: the D. Every judge said the split Lens D reads as "I)" and should be closed at the top.
import * as L from '../../../directions/dastovia-lens/source/geometry.mjs'
import * as B from '../../../directions/dastovia-blade/source/geometry.mjs'
import * as Pg from '../../../directions/dastovia-page/source/geometry.mjs'
import { sheet } from './lib.mjs'
const P = L.P
const arc = (x0, y0, x1, y1, s) => { const h = Math.hypot(x1 - x0, y1 - y0); return (h * h / 4 + s * s) / (2 * s) }
// block: waist depth w, straight part cx, beak b
export const block = (cx = 94, w = 12, b = 2.5) => `M0 0L${cx} 0A80 80 0 0 1 ${cx} 160L0 160L0 ${160 - b}C${w * .72} 148 ${w} 120 ${w} 80C${w} 40 ${w * .72} 12 0 ${b}Z`
// lens closed above by `top`, open below by `gap`, back bulge l, front bulge r
const bridged = (cx, top, gap, l, r) => { const y1 = 160; return `M${cx} ${top}A${arc(cx, top, cx + gap / 2, y1, r)} ${arc(cx, top, cx + gap / 2, y1, r)} 0 0 1 ${cx + gap / 2} ${y1}L${cx + gap / 2} 166L${cx - gap / 2} 166L${cx - gap / 2} ${y1}A${arc(cx, top, cx - gap / 2, y1, l)} ${arc(cx, top, cx - gap / 2, y1, l)} 0 0 1 ${cx} ${top}Z` }
// knife: straight back leaning by `lean` across over the height, front an arc with bulge s, foot opening `gap`
export const knife = (ax, top, lean, gap, s) => { const xb = ax - lean, xf = xb + gap, R = arc(ax, top, xf, 160, s); return `M${ax} ${top}A${R} ${R} 0 0 1 ${xf} 160L${xf} 166L${xb} 166L${xb} 160Z` }
const D = {
  'a Lens D (as judged)': [L.GLYPH.D[0], 176],
  'b lens, bridged on top': [P.subtract(block(96, 10), bridged(89, 10, 11, 42, 42)), 176],
  'c lens, flat back': [P.subtract(block(92, 11), bridged(84, 10, 12, 24, 52)), 172],
  'd Page D, bowl 36': [Pg.drawD({ shift: 36, foot: 50, tip: 72, waist: 13, beak: 2.5 }), 161],
  'e Blade D (as judged)': [B.D, 154],
  'f knife 9:16, 1:4': [P.subtract(block(84, 12), knife(92, 10, 37.5, 13, 46)), 164],
  'g knife 9:16, 1:3.4': [P.subtract(block(84, 13), knife(96, 10, 44, 14, 46)), 164],
  'h knife, bowl 34': [P.subtract(block(82, 13), knife(94, 10, 42, 15, 52)), 162],
}
export { D }
const cells = Object.entries(D).map(([label, [d, w]]) => ({ label, d, box: [0, 0, w, 160] }))
console.log(await sheet('01-d.png', cells, { small: [48, 32, 24, 16] }))
const words = Object.entries(D).map(([label, [d, w]]) => { const ls = L.WORD.letters, off = w - 176; return { label, d: d + ls.slice(1).map((l) => L.place(l.d, off)).join(''), box: [0, -3, L.WORD.width + off, 166] } })
console.log(await sheet('01-d-in-word.png', words, { cols: 2, w: 900, h: 230, pad: 44 }))
