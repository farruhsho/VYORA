// Wordmark round 1: four treatments of the eight letters.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from '../geometry.mjs'
import { wordSheet } from './lib.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), { P } = G
const items = []
const add = (name, parts, width, box) => items.push({ name, d: parts.map((p) => p.d ?? p).join(''), box: box ?? [0, -3, width, 166] })
//                                   DA  AS  ST  TO   OV   VI  IA
const row = G.compose(G.SET, [-8, 2, -2, -10, -14, 4, 4]); add('W1 row: every letter a separate block', row.parts, row.width)
const fr = G.compose(G.SET, [-20, -14, -14, -24, -26, -18, -18])
add('W2 frieze: blocks locked together', [P.union(...fr.parts.map((p) => p.d.replace(/Z(?=M)/, 'Z')))], fr.width)
// W3 versal: the D is an initial, 1.5 caps high
{ const k = 1.5, rest = G.compose(G.SET, [2, -2, -10, -14, 4, 4], 'ASTOVIA'), x = 161 * k + 6
  add('W3 versal: a tall opening letter', [G.size(G.SET.D[0], k), ...rest.parts.map((p) => G.move(p.d, x))], 0, [0, -3, x + rest.width, 246]) }
// W4 lit: thin strokes everywhere the light comes from the right; only D and O are round, narrower O
{ const set = { ...G.SET, O: [P.union(`M72 -3A72 83 0 0 1 144 80A72 83 0 0 1 72 163A72 83 0 0 1 0 80A72 83 0 0 1 72 -3Z`), 144] }
  set.O[0] = P.subtract(set.O[0], G.lens(72, 80, 142, 66)); const c = G.compose(set, [-8, 2, -2, -6, -10, 4, 4]); add('W4 compact: oval O, narrower line', c.parts, c.width) }
await wordSheet(items, path.join(here, 'contact-sheet-3-wordmarks.png'))
