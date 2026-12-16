// Round 1: twelve symbol ideas for a D whose counter is a 9:16 lens. node brand/directions/dastovia-lens/source/sketches/symbols-1.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pathops } from '../../../../tools/pathops.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), P = await pathops()
const n = (v) => Math.round(v * 1000) / 1000
const lens = (cx, cy, h, ratio = 9 / 16) => { const s = h * ratio / 2, R = n((h * h / 4 + s * s) / (2 * s)); return `M${n(cx)} ${n(cy - h / 2)}A${R} ${R} 0 0 1 ${n(cx)} ${n(cy + h / 2)}A${R} ${R} 0 0 1 ${n(cx)} ${n(cy - h / 2)}Z` }
const turn = (d, deg, cx, cy) => { const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a); return P.transform(d, [c, s, -s, c, cx - c * cx + s * cy, cy - s * cx - c * cy]) }
const save = (name, title, ...ds) => { const all = ds.join(''), b = P.bounds(all), m = Math.max(b[2] - b[0], b[3] - b[1]), cx = (b[0] + b[2]) / 2, cy = (b[1] + b[3]) / 2; fs.writeFileSync(path.join(here, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[cx - m / 2, cy - m / 2, m, m].map(n).join(' ')}">\n  <title>${title}</title>\n${ds.map((d) => `  <path fill="#F3ECDF" d="${d}"/>`).join('\n')}\n</svg>\n`) }
const box = (x0, y0, x1, y1) => `M${x0} ${y0}H${x1}V${y1}H${x0}Z`
const disc = (cx, cy, r) => `M${cx} ${cy - r}A${r} ${r} 0 0 1 ${cx} ${cy + r}A${r} ${r} 0 0 1 ${cx} ${cy - r}Z`

// plain D silhouette: straight back, half circle
const plain = (cx, r = 80) => `M0 0H${cx}A${r} ${r} 0 0 1 ${cx} 160H0Z`
// carved D: waisted back with Monument beaks
const carved = (cx, rx = 80, w = 10) => `M0 0L${cx} 0A${rx} 80 0 0 1 ${cx} 160L0 160L0 157.5C${w * .7} 148 ${w} 120 ${w} 80C${w} 40 ${w * .7} 12 0 2.5Z`
// 01 portal
save('s01-portal', 'Portal: plain block, upright lens', P.subtract(plain(78), lens(78, 80, 132)))
// 02 split: the lens runs through cap line and baseline
save('s02-split', 'Split: the cut goes right through', P.subtract(plain(86, 80), lens(84, 80, 176)))
// 03 carved
save('s03-carved', 'Carved: waisted back, beaks, lens of the O', P.subtract(carved(88), lens(88, 80, 141.9)))
// 04 open top, the Monument V logic
save('s04-opentop', 'Light from above: the lens breaks the cap line', P.subtract(carved(84), lens(86, 66, 168)))
// 05 tilted lens
save('s05-tilt', 'Calligraphic stress: lens tilted 14 degrees', P.subtract(carved(88), turn(lens(88, 80, 144), -14, 88, 80)))
// 06 tall D in 9:16
{ const W = 112, H = 200, R = n((H * H / 4 + W * W) / (2 * W)); save('s06-bow', 'Bow: the D itself is 9:16', P.subtract(`M0 0H10A${R} ${R} 0 0 1 10 ${H}H0Z`, lens(62, 100, 132))) }
// 07 seal: solid lens, D cut in
{ const d = P.transform(P.subtract(carved(88), lens(88, 80, 141.9)), [.56, 0, 0, .56, 100 - 89 * .56, 160 - 80 * .56]); save('s07-seal', 'Seal: solid lens with the D cut in', P.subtract(lens(100, 160, 320), d)) }
// 08 lens as solid light beside the stem: D by closure
save('s08-closure', 'Closure: stem and crescent only, lens runs past', P.subtract(P.union(carved(88), ''), lens(90, 80, 230)))
// 09 echo: second, finer cut follows the bowl
{ const ring = P.subtract(disc(80, 80, 73), disc(74, 80, 73)); save('s09-echo', 'Echo: a second hairline cut in the bowl', P.subtract(plain(80), lens(76, 80, 124), P.intersect(ring, box(80, 0, 160, 160)))) }
// 10 horn: block back, the bowl is a blade that tapers to a point and closes onto the stem
save('s10-blade', 'Blade bowl: thick at the foot, hairline at the top', `M0 0L60 0C128 0 160 40 160 84C160 128 126 160 60 160L0 160L0 157.5C8 148 11 120 11 80C11 40 8 12 0 2.5Z`.replace(/Z$/, 'Z') && P.subtract(`M0 0L72 0C130 0 162 34 162 82C162 130 126 160 72 160L0 160L0 157.5C8 148 11 120 11 80C11 40 8 12 0 2.5Z`, turn(lens(86, 74, 152), 8, 86, 74)))
// 11 gate: D block with the lens standing on the baseline (a doorway)
save('s11-door', 'Door: half the lens stands on the baseline', P.subtract(plain(78), P.intersect(lens(78, 160, 256), box(0, 0, 200, 161))))
// 12 nested: lens inside lens, iris
save('s12-slit', 'Iris: a solid sliver inside the lens', P.subtract(plain(84), lens(82, 80, 144)), lens(82, 80, 100, .16))
