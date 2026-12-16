// Round 1 wordmarks: A one sabre across Monument letters, B one angle in every letter, C one tight block, D Playfair outlines cut and slid.
import fs from 'node:fs'
import { pathops } from '../../../../tools/pathops.mjs'
import { save, sheet, here } from './lib.mjs'
const P = await pathops()
const mv = (d, x, y = 0) => P.transform(d, [1, 0, 0, 1, x, y])
const turn = (d, w, h = 160) => P.transform(d, [-1, 0, 0, -1, w, h])

export const STONE = 'M0 0L66 0C118 0 150 34 150 80C150 126 118 160 66 160L0 160L0 157.5C11 148 15 120 15 80C15 40 11 12 0 2.5Z'
const D1 = P.subtract(STONE, 'M54 10C92 14 108 44 108 80C108 116 92 146 54 150Z')
const D2 = P.subtract(STONE, 'M98 10C116 46 104 108 50 164L42 164C62 112 72 58 98 10Z')
const vOut = 'M0 0L150 0L150 2.5C118 19 91 88 79.5 160L70.5 160C59 88 32 19 0 2.5Z'
export const V = P.subtract(vOut, 'M66 -1L127 -1C97 40 84 90 76 146C75 98 70 44 66 -1Z')
export const A = P.union(turn(V, 150), P.intersect('M24 110C50 117 78 115 96 106L96 127C80 119 54 118 18 122Z', turn(vOut, 150)))
export const S = 'M97 3L97 47L94 47C88 22 74 7 56 7C40 7 31 16 31 29C31 45 48 54 67 65C92 79 106 93 106 117C106 145 84 163 54 163C36 163 20 159 4 156L4 110L7 110C13 138 28 153 49 153C66 153 76 144 76 130C76 113 60 104 41 93C17 79 4 65 4 41C4 15 25 -3 52 -3C68 -3 82 1 97 3Z'
export const T = 'M0 0L136 0L136 44L133 44C127 23 113 14 90 13C87 60 87 120 101 157.5L101 160L35 160L35 157.5C49 120 49 60 46 13C23 14 9 23 3 44L0 44Z'
const circle = (cx, cy, r) => `M${cx} ${cy - r}A${r} ${r} 0 1 1 ${cx} ${cy + r}A${r} ${r} 0 1 1 ${cx} ${cy - r}Z`
export const Oa = P.subtract(circle(83, 80, 83), 'M83 9C135 50 135 110 83 151C31 110 31 50 83 9Z')
const Ob = P.subtract(circle(83, 80, 83), 'M108 8C138 60 112 124 58 152C28 100 54 36 108 8Z')
export const I = 'M0 0L66 0L66 2.5C50 40 50 120 66 157.5L66 160L0 160L0 157.5C16 120 16 40 0 2.5Z'
const W = { D: 150, A: 150, S: 108, T: 136, O: 166, V: 150, I: 66 }
function set(shapes, gaps) { let x = 0; const at = []; shapes.forEach(([w], i) => { at.push(x); x += w + (gaps[i] ?? 0) }); const last = at.at(-1) + shapes.at(-1)[0]; return { parts: shapes.map(([, d], i) => mv(d, at[i])), width: last } }
const items = []
const add = (name, d) => { const b = P.bounds(d), box = [b[0] - 4, b[1] - 4, b[2] - b[0] + 8, b[3] - b[1] + 8]; items.push({ name: `${name}   ${((b[2] - b[0]) / 160).toFixed(2)}:1`, box, d }); save('w1-' + name, box, d) }
const G = [-14, 4, 10, -14, -16, 4, 6]
const a = set([[W.D, D1], [W.A, A], [W.S, S], [W.T, T], [W.O, Oa], [W.V, V], [W.I, I], [W.A, A]], G)
const all = P.union(...a.parts)
add('0-letters-only', all)
// A: sabre: two arcs, pointed at both ends, 12u in the middle
const w = a.width
add('A-sabre', P.subtract(all, `M-10 150C${w * .35} 128 ${w * .7} 80 ${w + 10} 10C${w * .7} 94 ${w * .35} 143 -10 150Z`))
add('A2-sabre-flat', P.subtract(all, `M-10 126C${w * .3} 118 ${w * .7} 92 ${w + 10} 40C${w * .7} 106 ${w * .3} 132 -10 126Z`))
// B: one angle
const Sb = P.subtract(S, 'M28 -10L30 -10'), b = set([[W.D, D2], [W.A, A], [W.S, S], [W.T, T], [W.O, Ob], [W.V, V], [W.I, I], [W.A, A]], G)
add('B-one-angle', P.union(...b.parts))
// C: a tight block, joined at the cap line and baseline
const c = set([[W.D, D2], [W.A, A], [W.S, S], [W.T, T], [W.O, Ob], [W.V, V], [W.I, I], [W.A, A]], [-26, -4, -2, -26, -26, -8, -8])
add('C-tight', P.union(...c.parts))
// D: Playfair outlines, sliced and slid by 7u
const pf = JSON.parse(fs.readFileSync(here + '/../playfair.json', 'utf8')).glyphs, kern = [0, -14, -20, -22, -28, -40, -44, -50]
const pw = P.union(...pf.map((g, i) => mv(g.d, kern[i], 160)))
const pb = P.bounds(pw), up = `M-50 -50H1300V30L-50 130Z`, lo = `M-50 142L1300 42V300H-50Z`
add('D-playfair-slid', P.union(P.intersect(pw, up), mv(P.intersect(pw, lo), -8, 0)))
add('D0-playfair', pw)
await sheet(here + '/contact-sheet-2-words.png', items, { cols: 2, cell: [1000, 300], big: 900, sizes: [160, 120, 96, 72], by: 'width' })
