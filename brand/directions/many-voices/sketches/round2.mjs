// Round 2: one stroke (the story) answered by dots (the voices). Crosses ideas 03, 08 and 09.
import fs from 'node:fs'
import { pathops } from '../../../tools/pathops.mjs'
import { nib, line, curve, rhomb, circle, poly } from '../source/pen.mjs'
const P = await pathops(), G = '#E9A52F', W = '#151A3A'
const out = (name, ...shapes) => fs.writeFileSync(new URL(`./r2-${name}.svg`, import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${shapes.map(([d, f]) => `<path fill="${f}" d="${d}"/>`).join('')}</svg>\n`)
// flick: the rising brush stroke, heavy at lower left, point at upper right. c = centre of the heavy end, r = its radius, tip
const flick = ([x, y], r, [tx, ty]) => { const a = Math.atan2(ty - y, tx - x), L = Math.hypot(tx - x, ty - y), u = [Math.cos(a), Math.sin(a)], v = [-u[1], u[0]], q = (s, t) => `${(x + u[0] * s + v[0] * t).toFixed(2)} ${(y + u[1] * s + v[1] * t).toFixed(2)}`, k = r * 0.552
  return `M${q(-r, 0)}C${q(-r, -k)} ${q(-k, -r)} ${q(0, -r)}C${q(L * 0.35, -r)} ${q(L * 0.7, -r * 0.5)} ${q(L, 0)}C${q(L * 0.6, r * 0.75)} ${q(L * 0.3, r)} ${q(0, r)}C${q(-k, r)} ${q(-r, k)} ${q(-r, 0)}Z` }
// A straight pen stroke, three equal rhombs, rising in size
out('a-crescendo-rhombs', [poly([6, 20], [30, 8], [62, 80], [38, 94]), W], [rhomb([66, 62], 8, 10), G], [rhomb([76, 41], 10, 12.5), G], [rhomb([87, 15], 12, 15), G])
// B pressed stroke, native dots, flick as the third
out('b-press-native-flick', ['M8 19L33 8C38 34 47 57 60 78C64 85 59 94 50 94C42 94 37 89 33 82C22 62 13 42 8 19Z', W], [circle([69, 63], 9.5), G], [rhomb([79, 39], 10.5, 13), G], [flick([85, 18], 8, [99, 2]), G])
// C headline, pressed stroke and bowl that cradles the first dot
{ const m = nib(22, 35); out('c-hung-native', [P.union(line([10, 18], [44, 18], m), ...curve([[24, 18], [27, 60], [34, 86], [56, 86]], m), ...curve([[56, 86], [64, 86], [70, 82], [74, 76]], m)), W], [circle([65, 55], 9), G], [rhomb([76, 34], 9.5, 12), G], [flick([84, 14], 7, [97, 0]), G]) }
// D hung letter with equal rhombs
{ const m = nib(22, 35); out('d-hung-rhombs', [P.union(line([10, 18], [40, 18], m), ...curve([[24, 18], [30, 56], [38, 86], [56, 86]], m)), W], [rhomb([69, 66], 9.5, 11.5), G], [rhomb([78, 42], 9.5, 11.5), G], [rhomb([87, 18], 9.5, 11.5), G]) }
// E pen stroke, two dots only (for strength at 16 px)
out('e-two-dots', [poly([4, 21], [32, 7], [64, 79], [38, 94]), W], [circle([73, 55], 12), G], [rhomb([86, 22], 14, 17), G])
// F straight V arm, three native shapes on one slope, equal optical size
out('f-straight-native', [poly([6, 8], [31, 8], [62, 92], [37, 92]), W], [circle([66, 66], 9.5), G], [rhomb([76, 41], 10.8, 12.5), G], [poly([76, 24], [80, 8], [100, 8], [94, 24]), G])
// G both arms by one broad pen; the rising arm is lifted twice
{ const m = nib(30, 24); const arm = (p, q) => line(p, q, nib(22, 24)); out('g-pen-lifts', [line([19, 16], [48, 86], m), W], [arm([63, 68], [67.5, 56]), G], [arm([72, 46], [76.5, 34]), G], [arm([81, 24], [85.500, 12]), G]) }
// H headline grid: stroke hangs, dots are round, rhombic, brush; foot cut by the pen
out('h-hung-pressed', [P.union(poly([2, 8], [42, 8], [36, 20], [2, 20]), 'M10 8H33C37 36 46 60 61 82L44 95C26 74 14 44 10 8Z'), W], [circle([69, 64], 9.5), G], [rhomb([78, 40], 10.5, 13), G], [flick([84.500, 18], 8, [98, 1]), G])
