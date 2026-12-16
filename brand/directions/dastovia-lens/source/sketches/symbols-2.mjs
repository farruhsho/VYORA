// Round 2: how does the light get into the stone? Eight refinements of 02, 03, 05 and 10.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pathops } from '../../../../tools/pathops.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), P = await pathops()
const n = (v) => Math.round(v * 1000) / 1000
const lens = (cx, cy, h, ratio = 9 / 16) => { const s = h * ratio / 2, R = n((h * h / 4 + s * s) / (2 * s)); return `M${n(cx)} ${n(cy - h / 2)}A${R} ${R} 0 0 1 ${n(cx)} ${n(cy + h / 2)}A${R} ${R} 0 0 1 ${n(cx)} ${n(cy - h / 2)}Z` }
const turn = (d, deg, cx, cy) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return P.transform(d, [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy]) }
const save = (name, title, ...ds) => { const all = ds.join(''), b = P.bounds(all), m = Math.max(b[2] - b[0], b[3] - b[1]), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; fs.writeFileSync(path.join(here, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[cx - m / 2, cy - m / 2, m, m].map(n).join(' ')}">\n  <title>${title}</title>\n${ds.map((d) => `  <path fill="#F3ECDF" d="${d}"/>`).join('\n')}\n</svg>\n`) }
const carved = (cx, rx = 80, w = 10) => `M0 0L${cx} 0A${rx} 80 0 0 1 ${cx} 160L0 160L0 157.5C${w * .7} 148 ${w} 120 ${w} 80C${w} 40 ${w * .7} 12 0 2.5Z`
// a) closed, tuned
save('t1-closed', 'Closed: stem 34, lens 79.8 x 141.9, bowl 43', P.subtract(carved(84, 83, 10), lens(84, 80, 141.9)))
// b) light just breaks the cap line
save('t2-light-from-above', 'The upper tip breaks the cap line by 10u', P.subtract(carved(86, 84, 10), lens(86, 72, 158)))
// c) both tips break: two stones
save('t3-two-stones', 'Two stones, the lens runs between them, 9u openings', P.subtract(carved(88, 86, 10), lens(88, 80, 169.5)))
// d) two stones, thicker bowl, straight back
save('t4-two-stones-bold', 'Two stones, heavier', P.subtract(carved(92, 92, 8), lens(91, 80, 168)))
// e) tilt, closed
save('t5-tilt-closed', 'Tilt 10 degrees, closed', P.subtract(carved(85, 83, 10), turn(lens(85, 80, 144), -10, 85, 80)))
// f) tilt, both tips open: a diagonal film cut
save('t6-tilt-open', 'Tilt 9 degrees, both tips open', P.subtract(carved(88, 86, 10), turn(lens(88, 80, 172), -9, 88, 80)))
// g) blade bowl: open above, the bowl swells toward the foot
save('t7-blade', 'Bowl as a blade, open above', P.subtract(`M0 0L80 0C134 0 168 36 168 84C168 130 132 160 78 160L0 160L0 157.5C7 148 10 120 10 80C10 40 7 12 0 2.5Z`, lens(85, 70, 158)))
// h) blade bowl that overlaps the stem: the point hangs over the block
save('t8-hook', 'Point hangs over the stem', P.subtract(`M0 0L64 0C132 0 170 34 170 84C170 130 134 160 78 160L0 160L0 157.5C7 148 10 120 10 80C10 40 7 12 0 2.5Z`, turn(lens(86, 72, 162), -12, 86, 72)))
