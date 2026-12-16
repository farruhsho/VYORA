// Round 1: twelve different ideas on a 100 unit square. Run: node brand/directions/many-voices/sketches/round1.mjs
import fs from 'node:fs'
import { pathops } from '../../../tools/pathops.mjs'
import { nib, line, curve, rhomb, circle, poly, add } from '../source/pen.mjs'
const P = await pathops(), G = '#F2B544', W = '#F4F0E6', R = '#E8503A'
const out = (name, ...shapes) => fs.writeFileSync(new URL(`./r1-${name}.svg`, import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${shapes.map(([d, f]) => `<path fill="${f}" d="${d}"/>`).join('')}</svg>\n`)
const n = nib(27, 30)
// 01 the voiced letter: pen-written V, rhombic dot held between the arms
out('01-voiced-v', [P.union(line([20, 16], [50, 84], n), line([50, 84], [82, 16], n)), W], [rhomb([51, 22], 10, 12), G])
// 02 the severed dot: the top of the rising arm is cut loose and becomes the dot
{ const v = P.union(line([20, 16], [49, 86], nib(26, 20)), line([49, 86], [80, 16], nib(26, 20))); const gap = poly([40, 44], [100, 30], [100, 38], [40, 52]); out('02-severed-dot', [P.subtract(v, gap), W]) }
// 03 the hung letter: headline, press, bowl, rise, dot in one movement
{ const m = nib(20, 35); out('03-hung-letter', [P.union(line([12, 20], [46, 20], m), ...curve([[26, 20], [30, 60], [36, 84], [54, 84]], m), ...curve([[54, 84], [72, 84], [80, 66], [82, 46]], m)), W], [rhomb([81, 22], 10, 12), G]) }
// 04 vertical title mark: the guillemet turned for vertical setting, two pens
out('04-title-mark', [P.union(line([16, 12], [50, 52], nib(20, 30)), line([50, 52], [84, 12], nib(20, 30))), W], [P.union(line([16, 48], [50, 88], nib(20, -30)), line([50, 88], [84, 48], nib(20, -30))), G])
// 05 the chime: strokes of five scripts hang from one headline, their lengths draw the V
{ const bar = poly([8, 10], [92, 10], [92, 19], [8, 19]); const s = [poly([12, 19], [24, 19], [24, 36], [12, 44]), poly([29, 19], [41, 19], [41, 62], [35, 70], [29, 62]), 'M46 19H58V70C58 80 54 88 52 92C50 88 46 80 46 70Z', poly([63, 19], [75, 19], [75, 66], [63, 58]), 'M80 19H92V34A6 6 0 0 1 80 34Z']; out('05-chime', [P.union(bar, ...s), W]) }
// 06 confluence: three terminals flow into one stem (Y, Cyrillic U, CJK fork)
out('06-confluence', [P.union(...curve([[14, 12], [16, 40], [40, 44], [48, 62]], nib(16, 30)), ...curve([[86, 12], [84, 40], [60, 44], [50, 62]], nib(16, 30)), poly([41, 56], [57, 48], [57, 92], [41, 92])), W], [rhomb([50, 22], 10, 12), G])
// 07 the seal: a 9:16 tile, the V cut out of it, the dot left standing
out('07-seal', [P.union(P.subtract('M22 4H78V96H22Z', P.union(line([28, 14], [50, 80], nib(16, 30)), line([50, 80], [73, 14], nib(16, 30)))), ''.padEnd(0) || rhomb([50, 24], 7, 8.500)), R])
// 08 one story, many voices: solid arm and an arm of three rhombic dots on one rhombic lattice
{ const a = 13, b = 20, V = [50, 74], at = (i, s) => [V[0] + s * i * a * 1.0, V[1] - i * b * 1.0]; const g = 0.86
  const left = poly([V[0], V[1] + b], [V[0] - 4 * a, V[1] + b - 4 * b], [V[0] - 3 * a, V[1] - 4 * b], [V[0] + a, V[1]])
  out('08-stroke-and-dots', [left, W], ...[1, 2, 3].map((i) => [rhomb([V[0] + i * a * 1.13, V[1] - i * b * 1.13 + 1], a * g, b * g), G])) }
// 09 the same idea with each dot in its native shape: round bindu, reed-pen rhomb, brush dot
{ const left = 'M12 12L30 6C36 30 44 54 58 78C60 84 56 92 50 92C42 92 38 86 35 78C28 58 20 34 12 12Z'; out('09-native-dots', [left, W], [circle([64, 62], 10), G], [rhomb([73, 37], 11, 13), G], ['M74 8C84 6 94 10 95 19C95 25 88 26 84 22C80 18 76 13 74 8Z', G]) }
// 10 voicing ticks: the dakuten that turns a letter into its voiced partner
out('10-voicing-ticks', [P.union(line([16, 22], [42, 86], n), line([42, 86], [66, 34], n)), W], [line([66, 10], [72, 26], nib(11, 30)), G], [line([82, 7], [88, 23], nib(11, 30)), G])
// 11 the conjunct: V and Y tied under one headline, sharing a stem
out('11-conjunct', [P.union(poly([6, 10], [94, 10], [94, 20], [6, 20]), line([18, 20], [38, 60], nib(15, 30)), line([38, 60], [58, 20], nib(15, 30)), line([58, 20], [70, 52], nib(15, 30)), poly([63, 50], [77, 42], [77, 94], [63, 94])), W], [rhomb([38, 33], 6, 7), G])
// 12 three dots over the bowl, as Arabic writes the sound V
out('12-three-dots', [P.union(line([16, 30], [50, 90], nib(20, 30)), line([50, 90], [84, 30], nib(20, 30))), W], [rhomb([50, 14], 9, 10.5), G], [rhomb([39, 33], 9, 10.5), G], [rhomb([61, 33], 9, 10.5), G])
