// Round 4: how round may the edge of the knife be before the front of the D turns into a crescent moon?
import * as G from '../geometry.mjs'
import { save, sheet, here } from './lib.mjs'
const out = []
const add = (name, args, b = G.block()) => { const d = G.P.subtract(b, G.knife(args)), box = [-6, -6, 166, 172]; out.push({ name, box, d }); save('s4-' + name, box, d) }
add('a-43', [94, 11, 56, 43])
add('b-38', [95, 11, 60, 38])
add('c-33', [97, 11, 63, 33])
add('d-28', [99, 11, 65, 28])
add('e-38-deep-waist', [98, 11, 63, 36], G.block(24, 3))
add('f-small-44', [95, 23, 60, 44], G.block(12, 12))
add('g-small-38', [98, 24, 68, 37], G.block(10, 12))
add('h-small-blunt', [98, 24, 72, 34], G.block(0, 12))
await sheet(here + '/contact-sheet-11-symbols.png', out, { cols: 4, sizes: [64, 32, 24, 16] })
