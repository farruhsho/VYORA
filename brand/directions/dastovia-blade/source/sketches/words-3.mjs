// Round 3: better letters (sabre-shaped cut in D and O, heavier S, calmer flares) and five paths for the long blade.
import { pathops } from '../../../../tools/pathops.mjs'
import { save, sheet, here } from './lib.mjs'
import { kiss } from './words-2.mjs'
const P = await pathops()
const mv = (d, x, y = 0) => P.transform(d, [1, 0, 0, 1, x, y])
const turn = (d, w, h = 160) => P.transform(d, [-1, 0, 0, -1, w, h])
const R = (x0, y0, x1, y1, s) => { const h = Math.hypot(x1 - x0, y1 - y0); return (h * h / 4 + s * s) / (2 * s) }
// top tip, bottom tip, belly to the left, belly to the right
export const sabre = (x0, y0, x1, y1, l, r) => `M${x0} ${y0}A${R(x0, y0, x1, y1, r)} ${R(x0, y0, x1, y1, r)} 0 0 1 ${x1} ${y1}A${R(x0, y0, x1, y1, l)} ${R(x0, y0, x1, y1, l)} 0 0 1 ${x0} ${y0}Z`
export const stone = (w = 154, q = 18, b = 2.5) => `M0 0L${w * .44} 0C${w * .79} 0 ${w} 34 ${w} 80C${w} 126 ${w * .79} 160 ${w * .44} 160L0 160L0 ${160 - b}C${q * .75} 148 ${q} 120 ${q} 80C${q} 40 ${q * .75} 12 0 ${b}Z`
export const D = P.subtract(stone(), sabre(109, 8, 55.5, 168.5, 36, 13))
const vOut = 'M0 0L146 0L146 2.5C117 22 90 92 79 160L69 160C58 88 32 19 0 2.5Z'
export const V = P.subtract(vOut, 'M66 -1L122 -1C96 40 84 92 76 146C75 98 70 44 66 -1Z')
export const A = P.union(turn(V, 146), P.intersect('M24 103C50 109 78 107 98 98L98 119C80 112 54 111 18 115Z', turn(vOut, 146)))
export const S = 'M104 1L89.500 44.500L86.500 44.500C82 21 71 7 56 7C42 7 33 16 33 29C33 43 46 50 65 62C91 78 106 92 106 117C106 146 84 163 54 163C36 163 18 161.500 2 159L16.500 115.500L19.500 115.500C23 139 33 153 50 153C66 153 75 144 75 130C75 114 61 105.500 44 95C20 80 4 67 4 42C4 15 25 -3 53 -3C72 -3 88 -1.500 104 1Z'
export const T = 'M14 0L138 0L123.500 43.500L120.500 43.500C119 23 109 14 89 13C86 60 87 120 100 157.500L100 160L34 160L34 157.500C48 120 49 60 46 13C26 14 13 23 3 43.500L-.500 43.500Z'
const circle = (cx, cy, r) => `M${cx} ${cy - r}A${r} ${r} 0 1 1 ${cx} ${cy + r}A${r} ${r} 0 1 1 ${cx} ${cy - r}Z`
export const O = P.subtract(circle(83, 80, 83), sabre(107, 8, 59, 152, 37, 33))
export const I = 'M0 0L54 0L54 2.5C43 40 43 120 54 157.5L54 160L0 160L0 157.5C11 120 11 40 0 2.5Z'
const L = [D, A, S, T, O, V, I, A], g = [12, 11, 11, 11, 11, 13, 13]
let x = 0; const parts = [L[0]], at = [0]
for (let i = 1; i < 8; i++) { x = kiss(parts[i - 1], L[i], g[i - 1]); at.push(Math.round(x)); parts.push(mv(L[i], Math.round(x))) }
console.log(at.join(' '))
const items = [], N = parts.join('')
const add = (name, d) => { const b = P.bounds(d), box = [b[0] - 4, b[1] - 4, b[2] - b[0] + 8, b[3] - b[1] + 8]; items.push({ name: `${name}   ${((b[2] - b[0]) / 160).toFixed(2)}:1`, box, d }); save('w3-' + name, box, d) }
const cut = (b) => parts.map((d) => P.subtract(d, b)).join('')
const [w] = [P.bounds(parts[7])[2]]
// long blade between two tips; belly above the chord u, below the chord l
const long = (x0, y0, x1, y1, u, l) => `M${x0} ${y0}A${R(x0, y0, x1, y1, u)} ${R(x0, y0, x1, y1, u)} 0 0 1 ${x1} ${y1}A${R(x0, y0, x1, y1, l)} ${R(x0, y0, x1, y1, l)} 0 0 1 ${x0} ${y0}Z`
add('0-uncut', N)
add('p-from-D-to-A', cut(long(60, 143, at[7] + 100, 44, 2, 10)))
add('q-sabre-sag', cut(`M60 142Q${w * .55} 118 ${at[7] + 98} 36Q${w * .55} 144 60 142Z`))
add('r-level', cut(long(-30, 126, w + 30, 126, 5, 7)))
add('s-perpendicular', cut(long(at[2] - 60, 186, at[5] + 120, -32, 5, 7)))
add('t-straight-through', cut(long(-120, 156, w + 120, 30, 6, 6)))
await sheet(here + '/contact-sheet-5-words.png', items, { cols: 1, cell: [1500, 340], big: 1300, sizes: [200, 160, 120, 96, 72], by: 'width' })
