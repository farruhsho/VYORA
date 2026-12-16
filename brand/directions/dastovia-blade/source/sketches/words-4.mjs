// Round 4: the long blade starts inside the cut of the D, gives the first A its bar, crosses the centre of the O and dies in the last A.
import { pathops } from '../../../../tools/pathops.mjs'
import { save, sheet, here } from './lib.mjs'
import { kiss } from './words-2.mjs'
import { D, S as S3, T, O, I, V, sabre, stone } from './words-3.mjs'
const P = await pathops()
const mv = (d, x, y = 0) => P.transform(d, [1, 0, 0, 1, x, y])
const turn = (d, w, h = 160) => P.transform(d, [-1, 0, 0, -1, w, h])
const vOut = 'M0 0L146 0L146 2.5C117 22 90 92 79 160L69 160C58 88 32 19 0 2.5Z'
const A = P.union(turn(V, 146), P.intersect('M24 101C50 107 78 105 98 96L98 117C80 111 54 110 18 114Z', turn(vOut, 146)))
const A1 = P.union(turn(V, 146), P.intersect('M24 101C50 107 78 105 98 96L98 140L10 140Z', turn(vOut, 146))) // the blade will cut the lower edge of this bar
const S = S3
const layout = (L, g) => { let x = 0; const parts = [L[0]], at = [0]; for (let i = 1; i < 8; i++) { x = Math.round(kiss(parts[i - 1], L[i], g[i - 1])); at.push(x); parts.push(mv(L[i], x)) } return { parts, at } }
const G = [12, 9, 11, 11, 11, 12, 12]
const items = []
const add = (name, d) => { const b = P.bounds(d), box = [b[0] - 4, b[1] - 4, b[2] - b[0] + 8, b[3] - b[1] + 8]; items.push({ name: `${name}   ${((b[2] - b[0]) / 160).toFixed(2)}:1`, box, d }); save('w4-' + name, box, d) }
const full = layout([D, A, S, T, O, V, I, A], G), cutA = layout([D, A1, S, T, O, V, I, A], G), { at } = full
console.log(at.join(' '))
const ox = at[4] + 83
// knife: straight lower edge through slope m, upper edge parallel, then curving down to the point
const knife = (m, w, tipX = at[7] + 92) => { const y = (x) => 80 + w / 2 - (x - ox) * m; const n = (v) => Math.round(v * 100) / 100
  return `M54 ${n(y(54))}L${tipX} ${n(y(tipX))}C${n(tipX - 110)} ${n(y(tipX - 110) - w * .8)} ${n(tipX - 220)} ${n(y(tipX - 220) - w)} ${n(tipX - 330)} ${n(y(tipX - 330) - w)}L54 ${n(y(54) - w)}Z` }
// the first letter: keep the stem whole, the blade starts in the counter
const crossed = (b, ps = cutA.parts) => ps.map((d) => P.subtract(d, b)).join('')
add('0-uncut', full.parts.join(''))
add('a-knife-1in11-13', crossed(knife(1 / 11, 13)))
add('b-knife-1in11-10', crossed(knife(1 / 11, 10)))
add('c-knife-1in9-12', crossed(knife(1 / 9, 12)))
// small: hairlines doubled, joins closed, no long blade
const vB = 'M0 0L146 0L146 6C122 24 96 92 84 160L64 160C53 88 28 24 0 6Z'
const vs = P.subtract(vB, 'M62 -1L112 -1C92 40 80 84 74 132C71 92 66 44 62 -1Z')
const As = P.union(turn(vs, 146), P.intersect('M24 97L98 97L98 120L14 120Z', turn(vB, 146)))
const Ds = P.subtract(stone(154, 14, 6), sabre(104, 19, 54, 169, 34, 10))
const circle = (cx, cy, r) => `M${cx} ${cy - r}A${r} ${r} 0 1 1 ${cx} ${cy + r}A${r} ${r} 0 1 1 ${cx} ${cy - r}Z`
const Os = P.subtract(circle(83, 80, 83), sabre(103, 19, 63, 141, 37, 33))
const Ss = 'M106 1L91 46L84 46C80 25 70 13 56 13C44 13 37 20 37 30C37 43 48 50 66 61C92 77 108 92 108 117C108 146 85 163 54 163C36 163 18 161.500 2 159L17 114L24 114C28 136 37 147 51 147C64 147 72 140 72 129C72 114 60 106 43 96C18 81 3 67 3 42C3 15 25 -3 53 -3C72 -3 89 -1.500 106 1Z'
const Ts = 'M15 0L140 0L124.500 46.500L117 46.500C114 28 106 20 88 19C86 60 87 120 100 154L100 160L34 160L34 154C48 120 49 60 47 19C29 20 18 28 7 46.500L-.500 46.500Z'
const Is = 'M0 0L54 0L54 6C45 40 45 120 54 154L54 160L0 160L0 154C9 120 9 40 0 6Z'
const small = layout([Ds, As, Ss, Ts, Os, vs, Is, As], [15, 13, 15, 15, 15, 17, 17])
add('d-small', small.parts.join(''))
await sheet(here + '/contact-sheet-6-words.png', items, { cols: 1, cell: [1500, 340], big: 1300, sizes: [240, 200, 160, 120, 96, 72], by: 'width' })
