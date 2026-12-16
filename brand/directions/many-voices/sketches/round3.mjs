// Round 3, first refinement: the chosen idea on a 240 unit grid. Pen = 3-4-5 nib (48,-36). Dot slope = 5-12-13.
import fs from 'node:fs'
import { pathops } from '../../../tools/pathops.mjs'
import { line, curve, rhomb, circle } from '../source/pen.mjs'
const P = await pathops(), G = '#E3A02B', W = '#151A3A', N = [48, -36]
const out = (name, ...s) => fs.writeFileSync(new URL(`./r3-${name}.svg`, import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -6 252 252">${s.map(([d, f]) => `<path fill="${f}" d="${d}"/>`).join('')}</svg>\n`)
const stem = (head, c, n = N) => P.union(line(head[0], head[1], n), ...curve(c, n))
const press = stem([[26, 18], [100, 18]], [[64, 18], [70, 100], [92, 176], [132, 222]])
const bowl = stem([[26, 18], [100, 18]], [[66, 18], [70, 130], [88, 222], [134, 222]])
const mid = stem([[26, 18], [100, 18]], [[64, 18], [68, 112], [90, 200], [136, 222]])
const drop = 'M236 -2C232 34 222 60 204 71C191 79 177 72 177 58C177 42 196 28 236 -2Z'
const touch = 'M238 0C229 12 226 28 222 44C218 62 206 74 192 73C178 72 171 59 177 46C183 33 200 22 238 0Z'
const dots = (x, y) => [[circle([x, y], 23), G], [rhomb([x + 25, y - 60], 24, 32), G]]
out('a-press-drop', [press, W], ...dots(158, 162), [drop, G])
out('b-bowl-drop', [bowl, W], ...dots(156, 156), [drop, G])
out('c-mid-touch', [mid, W], ...dots(158, 160), [touch, G])
out('d-mid-rhombs', [mid, W], ...[0, 1, 2].map((i) => [rhomb([158 + 25 * i, 158 - 60 * i], 24, 32), G]))
// heavier dots, closer to the stroke in weight
out('e-mid-heavy', [mid, W], [circle([162, 160], 27), G], [rhomb([188, 95], 29, 37), G], ['M246 -6C243 26 236 48 220 60C206 70 187 64 186 48C185 32 206 18 246 -6Z', G])
// slimmer pen: more elegance, less weight
{ const n = [40, -30]; out('f-slim', [stem([[22, 15], [98, 15]], [[58, 15], [62, 116], [86, 206], [140, 225]], n), W], [circle([162, 166], 23), G], [rhomb([187, 106], 24, 32), G], [drop.replace(/^/, ''), G]) }
// no headline: is it needed?
out('g-no-headline', [P.union(...curve([[34, 18], [52, 100], [84, 190], [132, 222]], N)), W], ...dots(158, 160), [drop, G])
// full headline over everything: the letter truly hangs
{ out('h-full-headline', [P.union(line([26, 18], [214, 18], N), ...curve([[64, 18], [68, 112], [90, 200], [136, 222]], N)), W], [circle([158, 168], 23), G], [rhomb([184, 104], 24, 32), G]) }
