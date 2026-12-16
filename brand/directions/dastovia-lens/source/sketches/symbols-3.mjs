// Round 3: weight, waist and opening of the two-stone D; then drawings for 16 to 32 px on a pixel grid (1 px = 2 units).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from '../geometry.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), { P } = G
const save = (name, title, d, box) => { const b = box ?? (() => { const b = P.bounds(d), m = Math.max(b[2] - b[0], b[3] - b[1]); return [(b[0] + b[2] - m) / 2, (b[1] + b[3] - m) / 2, m, m] })(); fs.writeFileSync(path.join(here, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.join(' ')}">\n  <title>${title}</title>\n  <path fill="#F3ECDF" d="${d}"/>\n</svg>\n`) }
const open = (cx, gap, w = 90) => { const b = (w - gap) / 2, R = (6400 + b * b) / (2 * b), a = cx - gap / 2, c = cx + gap / 2; return `M${a} -8L${a} 0A${R} ${R} 0 0 0 ${a} 160L${a} 168L${c} 168L${c} 160A${R} ${R} 0 0 0 ${c} 0L${c} -8Z` }
save('u1-now', 'Stem 34, bowl 42, opening 10, waist 10', P.subtract(G.blockD(96, 80, 10), open(89, 10)))
save('u2-heavier-bowl', 'Bowl 47', P.subtract(G.blockD(101, 80, 10), open(89, 10)))
save('u3-shallow-waist', 'Waist 5, stem 41', P.subtract(G.blockD(98, 80, 5), open(91, 10)))
save('u4-opening-6', 'Opening 6', P.subtract(G.blockD(98, 80, 8), open(90, 6)))
save('u5-narrow', 'Light 80 wide, all heavier', P.subtract(G.blockD(96, 80, 8), open(87, 10, 80)))
// 16 px: 32-unit field, edges on whole pixels
const F = [0, 0, 32, 32], fav = (d) => d
save('u6-fav-closed', '16 px: closed lens 5 x 9 px, stem 3 px, bowl 4 px', P.subtract('M4 4H16A12 12 0 0 1 16 28H4Z', G.lens(15, 16, 18, 10)), F)
save('u7-fav-open', '16 px: light runs through, 1 px openings', P.subtract('M3 3H16A13 13 0 0 1 16 29H3Z', `M14 0V3.5A21 21 0 0 0 14 28.5V32H16V28.5A21 21 0 0 0 16 3.5V0Z`), F)
save('u8-fav-wide', '16 px: larger D, lens 5 x 9.5 px', P.subtract('M3 3H16A13 13 0 0 1 16 29H3Z', G.lens(15, 16, 20, 11)), F)
