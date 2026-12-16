// Round 4, second refinement: dot weight, dot order, the brush dot, the stroke's press. Grid 240.
import fs from 'node:fs'
import { pathops } from '../../../tools/pathops.mjs'
import { line, curve, rhomb, circle } from '../source/pen.mjs'
const P = await pathops(), G = '#F0B23E', W = '#F7F1E3', N = [48, -36]
const out = (name, ...s) => fs.writeFileSync(new URL(`./r4-${name}.svg`, import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-6 -6 252 252">${s.map(([d, f]) => `<path fill="${f}" d="${d}"/>`).join('')}</svg>\n`)
const stem = (head, c, n = N) => P.union(line(head[0], head[1], n), ...curve(c, n))
const S = stem([[26, 18], [98, 18]], [[64, 18], [68, 112], [90, 202], [134, 222]])
const at = (i, x = 161, y = 160) => [x + 25 * i, y - 60 * i]
const R = (p) => [rhomb(p, 27, 36), G], C = (p) => [circle(p, 25), G]
// brush dots centred on c: t1 leaning drop, t2 comma with flat back, t3 pen-cut tick
const place = (f) => ([x, y]) => [f((a, b) => `${(x + a).toFixed(1)} ${(y + b).toFixed(1)}`), G]
const t1 = place((q) => `M${q(20, -39)}C${q(27, -14)} ${q(27, 8)} ${q(16, 21)}C${q(6, 33)} ${q(-12, 33)} ${q(-20, 21)}C${q(-29, 7)} ${q(-18, -11)} ${q(20, -39)}Z`)
const t2 = place((q) => `M${q(-18, -38)}C${q(8, -30)} ${q(28, -10)} ${q(25, 12)}C${q(22, 31)} ${q(2, 35)} ${q(-9, 21)}C${q(-19, 8)} ${q(-21, -14)} ${q(-18, -38)}Z`)
const t3 = place((q) => `M${q(-22, 22)}L${q(2, -20)}L${q(34, -44)}C${q(34, -18)} ${q(28, 6)} ${q(14, 20)}C${q(4, 30)} ${q(-14, 33)} ${q(-22, 22)}Z`)
out('a-rhombs', [S, W], R(at(0)), R(at(1)), R(at(2)))
out('b-round-rhomb-drop', [S, W], C(at(0)), R(at(1)), t1(at(2)))
out('c-round-rhomb-dian', [S, W], C(at(0)), R(at(1)), t2(at(2)))
out('d-round-drop-rhomb', [S, W], C(at(0)), t2(at(1)), R(at(2)))
out('e-drop-round-rhomb', [S, W], t1(at(0)), C(at(1)), R(at(2)))
out('f-round-rhomb-tick', [S, W], C(at(0)), R(at(1)), t3(at(2)))
out('g-rounds', [S, W], C(at(0)), C(at(1)), C(at(2)))
out('h-one-dot', [S, W], [rhomb(at(1.25, 163), 38, 50), G])
