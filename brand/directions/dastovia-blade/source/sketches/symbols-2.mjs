// Round 2: the leaning blade (idea 03), eight refinements.
import { pathops } from '../../../../tools/pathops.mjs'
import { save, sheet, here } from './lib.mjs'
import { blade } from './words-2.mjs'
const P = await pathops(), out = []
const add = (name, d) => { const b = P.bounds(d), p = 6, box = [b[0] - p, b[1] - p, b[2] - b[0] + 2 * p, b[3] - b[1] + 2 * p]; out.push({ name, box, d }); save('s2-' + name, box, d) }
const stone = (w = 150, waist = 15, beak = 2.5) => `M0 0L${w * .44} 0C${w * .79} 0 ${w} 34 ${w} 80C${w} 126 ${w * .79} 160 ${w * .44} 160L0 160L0 ${160 - beak}C${waist * .75} 148 ${waist} 120 ${waist} 80C${waist} 40 ${waist * .75} 12 0 ${beak}Z`
const S0 = stone()
add('a-as-in-word', P.subtract(S0, blade(101, 8, 47, 170, 26)))
add('b-thin-exit', P.subtract(S0, blade(102, 8, 49, 167, 27)))
add('c-wide', P.subtract(stone(156), blade(108, 8, 54, 167, 32)))
add('d-through', P.subtract(stone(156), blade(114, -12, 50, 172, 28)))
// one nearly straight edge, one bowed edge: the same cut as the V of Monument, after a lean
add('e-knife', P.subtract(stone(154), 'M108 9C80 62 60 112 45 164L52 164C94 132 116 92 116 56C116 38 113 22 108 9Z'))
add('f-deep-stone', P.subtract(stone(160, 24, 3), blade(110, 8, 58, 167, 27)))
add('g-knife-left-belly', P.subtract(stone(154), 'M110 9C72 44 46 96 50 164L56 164C92 124 112 66 110 9Z'))
add('h-small', P.subtract(stone(156, 12, 12), blade(112, 20, 48, 178, 30)))
await sheet(here + '/contact-sheet-4-symbols.png', out, { cols: 4 })
