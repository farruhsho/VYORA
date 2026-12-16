// Monogram: V and A, the first and last letters, share one cut. Units as the symbol (frame 9 x 16). Run from the repository root.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pathops } from '../../../../tools/pathops.mjs'
const P = await pathops(), out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'monogram-round-1')
fs.mkdirSync(out, { recursive: true })
const W = '#F4F5F8', A = '#F59E1F'
const save = (name, parts) => {
  const b = parts.map(([, d]) => P.bounds(d)), x0 = Math.min(...b.map((q) => q[0])), x1 = Math.max(...b.map((q) => q[2]))
  fs.writeFileSync(path.join(out, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} 0 ${x1 - x0} 16">\n${parts.map(([c, d]) => `  <path fill="${c}" d="${d}"/>`).join('\n')}\n</svg>\n`)
}
const frame = 'M0 0H9V10L7.3125 13Z', cutPoint = 'M15.75 0H18L9 16L7.875 14Z', cutFlat = 'M15.75 0H18L9 16H6.75Z'
const turn = (d, cx) => P.transform(d, [-1, 0, 0, -1, 2 * cx, 16])
// the middle of the flat blade is at x = 12.375, y = 8
save('A-flat-cut', [[W, frame], [A, cutFlat], [W, turn(frame, 12.375)]])
const both = P.intersect(cutFlat, P.union('M0 0H18L9 16Z', 'M6.75 8L0 8L0 0L30 0L30 8Z')), pointed = P.intersect(both, turn(P.union('M0 0H18L9 16Z', 'M0 0H30V8H0Z'), 12.375))
save('B-pointed-cut', [[W, frame], [A, pointed], [W, turn(frame, 12.375)]])
// V and Y: the wordmark pair on one cut
save('C-v-and-y', [[W, frame], [A, cutPoint], [W, 'M20.25 0H27L31.5 8V8.000L31.5 16H25.5V9.333Z'], [W, 'M36.5 0H39L32.75 11.111V6.667Z']])
