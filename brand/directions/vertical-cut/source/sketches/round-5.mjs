// Round 5 (second refinement). G1 turned out to share its arrangement with Vuetify's logo: triangle, diagonal channel, bar running to the point.
// Answer: the seam goes vertical, along the edge the two 9:16 frames share. The half frame stays whole; the cut ends upright beside it.
// node brand/directions/vertical-cut/source/sketches/round-5.mjs   (from the repository root)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'round-5')
fs.mkdirSync(out, { recursive: true })
const k = 9 / 16, f = (n) => +n.toFixed(4), W = '#F4F5F8', A = '#F59E1F'
const cut = (b, g, top = 18) => `M${f(top - b)} 0H${f(top)}L${f(9 + g)} ${f((top - 9 - g) / k)}V${f((top - b - 9 - g) / k)}Z`
const save = (name, parts, vb = '0 0 18 16') => fs.writeFileSync(path.join(out, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">\n${parts.map(([c, d]) => `  <path fill="${c}" d="${d}"/>`).join('\n')}\n</svg>\n`)
const half = 'M0 0H9V16Z'
save('a-vertical-seam', [[W, half], [A, cut(2.25, 1.125)]])
save('b-vertical-seam-amber', [[A, half], [A, cut(2.25, 1.125)]])
save('c-heavier-cut', [[W, half], [A, cut(2.8125, 1.125)]])
save('d-cut-2.8-gap-1.4', [[W, half], [A, cut(2.8125, 1.40625)]])
save('e-cut-shifted-full-width', [[W, half], [A, cut(2.25, 1.125, 19.125)]], '0 0 19.125 16')
save('f-flat-foot', [[W, 'M0 0H9V16H8.2Z'], [A, cut(2.25, 1.125)]])
save('g-cut-to-the-foot', [[W, half], [A, 'M16.875 0H19.125L10.125 16V12Z']], '0 0 19.125 16')
save('h-ghost-of-the-frame', [['#2F3542', 'M0 0V16H9Z'], [W, half], [A, cut(2.25, 1.125)]])
