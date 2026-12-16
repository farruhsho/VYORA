// Round 3: the double-curved cut looked like a leaf (see sheet 7, tile 8). Cuts with one straight edge, and cuts that go right through.
import * as G from '../geometry.mjs'
import { save, sheet, here } from './lib.mjs'
const { P } = G, out = []
const add = (name, c, b = G.block()) => { const d = P.subtract(b, c), box = [-6, -6, 166, 172]; out.push({ name, box, d }); save('s3-' + name, box, d) }
add('0-leaf-rejected', G.lens([105, 15, 53, 171, 36, 12]))
// straight back on the 1:3 line, edge follows the bowl
add('a-straight-back', 'M104 12C118 40 122 100 60 165L50 165L54 162Z')
add('b-straight-back-2', 'M103 13C113 33 115 52 115 68C115 108 92 140 56 166L52 166Z')
add('c-back-slightly-hollow', 'M104 13C113 33 115 50 115 66C115 108 92 140 58 163L50 163C62 118 80 66 104 13Z')
add('d-through-straight', 'M112.700 -6C117 22 118 44 118 62C118 106 96 138 58 166L55.300 166L50 166L107.300 -6Z')
add('e-through-lens', G.lens([114, -14, 50, 178, 26, 20]))
add('f-through-hollow', 'M122 -4C121 60 96 120 58 164L46 164C58 100 78 46 108 -4Z')
add('g-steep-1-4', 'M96 12C109 34 112 54 112 72C112 110 92 138 62 163L56 163Z', G.block(18))
await sheet(here + '/contact-sheet-8-symbols.png', out, { cols: 4 })
