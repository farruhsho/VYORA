// Round 1: eight ways to cut a D out of one block. 160u cap height, 10u module.
import { pathops } from '../../../../tools/pathops.mjs'
import { save, sheet, here } from './lib.mjs'
const P = await pathops()
// the uncut stone: waisted stem side with beaks, round bowl
const STONE = 'M0 0L66 0C118 0 150 34 150 80C150 126 118 160 66 160L0 160L0 157.5C11 148 15 120 15 80C15 40 11 12 0 2.5Z'
const out = []
const add = (name, d, w = 150) => { const b = P.bounds(d), p = 6; const box = [b[0] - p, b[1] - p, b[2] - b[0] + 2 * p, b[3] - b[1] + 2 * p]; out.push({ name, box, d }); save('s1-' + name, box, d) }
// 1 the blade enters from the cap line and opens the counter; point at the foot
add('01-open-top', P.subtract(STONE, 'M72 -2C70 40 66 100 62 150C92 140 108 112 108 80C108 48 100 22 88 -2Z'))
// 2 solid stone, one curved cut right through
add('02-through-cut', P.subtract(STONE, 'M28 170C52 110 84 50 130 -8L140 -2C100 54 64 112 40 170Z'))
// 3 the counter is a leaning blade that leaves through the foot
add('03-leaning-blade', P.subtract(STONE, 'M98 12C112 46 100 104 40 164L34 164C56 112 70 60 98 12Z'))
// 4 two stones: heavy stem, light crescent, one gap all the way
add('04-two-stones', P.subtract(STONE, 'M62 -2C66 50 66 110 62 162L76 162C104 140 118 112 118 80C118 48 104 20 76 -2Z'))
// 5 counter lens plus a long shallow sabre
add('05-sabre', P.subtract(STONE, 'M72 12C100 40 100 120 72 148C44 120 44 40 72 12Z', 'M-4 116C50 108 110 88 156 52L156 58C112 98 52 120 -4 122Z'))
// 6 a 9:16 block with the D cut as two strokes of light
add('06-stele', P.subtract('M0 0H110V196H0Z', 'M26 24L52 24C84 46 92 74 92 98C92 122 84 150 52 172L26 172C34 150 36 120 36 98C36 76 34 46 26 24Z') + 'M52 44C66 62 72 80 72 98C72 116 66 134 52 152Z')
// 7 stem is a blade, bowl is a sail
add('07-sail', 'M0 0L40 0C30 50 30 110 40 160L0 160L0 157.5C10 130 12 110 12 80C12 50 10 30 0 2.5Z' + 'M52 0C112 4 146 40 146 80C146 120 112 156 52 160C88 130 96 60 52 0Z')
// 8 half-turn pair: the cut enters at the top and at the foot, the stone holds on a thin bridge
add('08-s-cut', P.subtract(STONE, 'M58 -4L66 -4C62 40 64 62 88 72C112 84 112 120 84 164L76 164C92 126 92 100 74 90C48 76 50 40 58 -4Z'))
await sheet(here + '/contact-sheet-1-symbols.png', out, { cols: 4 })
