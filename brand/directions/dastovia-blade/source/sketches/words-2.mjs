// Round 2: one angle (3 up, 1 across) for every cut; gaps are measured, not guessed. Then three ways to take one blade through the whole word.
import { pathops } from '../../../../tools/pathops.mjs'
import { save, sheet, here } from './lib.mjs'
const P = await pathops()
const mv = (d, x, y = 0) => P.transform(d, [1, 0, 0, 1, x, y])
const turn = (d, w, h = 160) => P.transform(d, [-1, 0, 0, -1, w, h])
/** pointed lens between two tips with half width s */
export const blade = (x0, y0, x1, y1, s) => { const h = Math.hypot(x1 - x0, y1 - y0), R = (h * h / 4 + s * s) / (2 * s); return `M${x0} ${y0}A${R} ${R} 0 0 1 ${x1} ${y1}A${R} ${R} 0 0 1 ${x0} ${y0}Z` }
/** flatten to points every ~2u, for measuring */
export function points(d) { const c = []; const t = d.match(/[MLQCZ][^MLQCZ]*/g); let p = [0, 0], s0 = p
  for (const q of t) { const n = q.slice(1).trim().split(/[\s,]+/).filter(Boolean).map(Number)
    if (q[0] === 'M') { p = s0 = n; c.push(p); continue }
    const k = q[0] === 'Z' ? [p, s0] : [p, ...n.reduce((o, v, i) => (i % 2 ? [...o, [n[i - 1], v]] : o), [])]
    for (let i = 1; i <= 40; i++) { const u = i / 40; let a = k; while (a.length > 1) a = a.slice(1).map((b, j) => [a[j][0] + (b[0] - a[j][0]) * u, a[j][1] + (b[1] - a[j][1]) * u]); c.push(a[0]) }
    p = k.at(-1) } return c }
/** x shift of b so that the smallest distance to a is g */
export function kiss(a, b, g) { const A = points(a), B = points(b); let x = -Infinity
  for (const [ax, ay] of A) for (const [bx, by] of B) { const dy = Math.abs(ay - by); if (dy < g) x = Math.max(x, ax - bx + Math.sqrt(g * g - dy * dy)) } return x }
const STONE = 'M0 0L66 0C118 0 150 34 150 80C150 126 118 160 66 160L0 160L0 157.5C11 148 15 120 15 80C15 40 11 12 0 2.5Z'
export const D = P.subtract(STONE, blade(101, 8, 47, 170, 26))
const vOut = 'M0 0L150 0L150 2.5C118 19 91 88 80 160L70 160C59 88 32 19 0 2.5Z'
export const V = P.subtract(vOut, 'M66 -1L126 -1C97 40 85 90 77 146C75 98 70 44 66 -1Z')
export const A = P.union(turn(V, 150), P.intersect('M22 110C50 117 78 115 98 106L98 126C80 119 54 118 18 122Z', turn(vOut, 150)))
export const S = 'M102 1L87.500 44.500L84.500 44.500C82 21 71 7 55 7C40 7 31 16 31 29C31 45 48 54 66 65C90 79 104 93 104 117C104 145 83 163 53 163C35 163 18 161 2 159L16.500 115.500L19.500 115.500C23 138 33 153 50 153C66 153 75 144 75 130C75 113 59 104 40 93C16 79 4 65 4 41C4 15 25 -3 51 -3C70 -3 86 -1 102 1Z'
export const T = 'M14 0L140 0L125.500 43.500L122.500 43.500C121 23 111 14 90 13C87 60 88 120 101 157.5L101 160L35 160L35 157.5C49 120 50 60 47 13C26 14 13 23 3 43.500L-.5 43.500Z'
const circle = (cx, cy, r) => `M${cx} ${cy - r}A${r} ${r} 0 1 1 ${cx} ${cy + r}A${r} ${r} 0 1 1 ${cx} ${cy - r}Z`
export const O = P.subtract(circle(83, 80, 83), blade(106, 11, 60, 149, 35))
const Oup = P.subtract(circle(83, 80, 83), blade(83, 8, 83, 152, 38))
export const I = 'M0 0L58 0L58 2.5C45 40 45 120 58 157.5L58 160L0 160L0 157.5C13 120 13 40 0 2.5Z'
export function word(ls, g) { let x = 0; const out = [ls[0]]; for (let i = 1; i < ls.length; i++) { x = kiss(out[i - 1], ls[i], Array.isArray(g) ? g[i - 1] : g); out.push(mv(ls[i], x)) } return out }
const items = []
const add = (name, d) => { const b = P.bounds(d), box = [b[0] - 4, b[1] - 4, b[2] - b[0] + 8, b[3] - b[1] + 8]; items.push({ name: `${name}   ${((b[2] - b[0]) / 160).toFixed(2)}:1`, box, d }); save('w2-' + name, box, d) }
const join = (a, f = (x) => x) => a.map(f).join('')
const L = [D, A, S, T, O, V, I, A]
const a = word(L, 12)
add('a-one-angle-gap12', join(a))
add('b-one-angle-gap16', join(word(L, [14, 14, 14, 12, 12, 18, 18])))
const w = P.bounds(a[7])[2]
const arch = (y0, ym, t) => `M-40 ${y0}C${w * .3} ${ym - (y0 - ym) / 3 - t / 2} ${w * .7} ${ym - (y0 - ym) / 3 - t / 2} ${w + 40} ${y0}C${w * .7} ${ym - (y0 - ym) / 3 + t / 1.2} ${w * .3} ${ym - (y0 - ym) / 3 + t / 1.2} -40 ${y0}Z`
add('c-horizon', join(a, (d) => P.subtract(d, arch(134, 96, 12))))
add('d-rising-sabre', join(a, (d) => P.subtract(d, `M-60 150C${w * .35} 134 ${w * .7} 92 ${w + 60} 26C${w * .7} 108 ${w * .35} 149 -60 150Z`)))
const a2 = word([D, A, S, T, Oup, V, I, A], 12)
add('e-rising-upright-O', join(a2, (d) => P.subtract(d, `M-60 150C${w * .35} 134 ${w * .7} 92 ${w + 60} 26C${w * .7} 108 ${w * .35} 149 -60 150Z`)))
// steep: one straight cut at the angle of the blade, through the middle of the word (S and T)
add('f-upright-O', join(a2))
await sheet(here + '/contact-sheet-3-words.png', items, { cols: 2, cell: [1000, 300], big: 900, sizes: [160, 120, 96, 72], by: 'width' })
