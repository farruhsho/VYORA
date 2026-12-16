// Horizontal and vertical lockups: what stands beside and above the name without reading "D DASTOVIA".
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from '../geometry.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), { P } = G
const tag = JSON.parse(fs.readFileSync(path.join(here, '../tagline.json'), 'utf8')).glyphs
const line = (x0, width, y) => { const ink = tag.filter((g) => g.d), from = ink[0].bounds[0], e = (width - ink.at(-1).bounds[2] + from) / 21; return tag.map((g, i) => g.d && P.transform(g.d, [1, 0, 0, 1, x0 - from + i * e, y])).filter(Boolean).join('') }
const stack = (x, k, track = 6) => [[0, 7], [8, 15], [16, 22]].map(([a, b], j) => { const g = tag.slice(a, b), dx = x - g[0].bounds[0] * k; return g.map((q, i) => P.transform(q.d, [k, 0, 0, k, dx + i * track, 160 - (2 - j) * (160 - 28 * k) / 2])).join('') }).join('')
const c = G.compose(G.SET, G.GAPS), name = c.parts.map((p) => p.d).join(''), W = c.width, d = G.drawD(), at = (p, dx, dy = 0, k = 1) => G.size(p, k, dx, dy)
const save = (n, [x, y, w, h], body) => fs.writeFileSync(path.join(here, n + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x - 60} ${y - 60} ${w + 120} ${h + 120}"><rect x="${x - 60}" y="${y - 60}" width="${w + 120}" height="${h + 120}" fill="#100E0C"/><path fill="#F3ECDF" d="${body}"/></svg>\n`)
save('h1-symbol-rule', [0, -60, 1520, 280], at(d, 0, -40, 1.5) + 'M302 -40H307V200H302Z' + at(name, 370))
save('h2-name-rule-tagline', [0, -3, W + 420, 166], name + `M${W + 54} 0H${W + 59}V160H${W + 54}Z` + stack(W + 110, 1.18))
const tile = P.subtract('M0 0H230V230H0Z', at(G.drawD(G.D_ICON), 115 - 80.5 * 1.1 + 2, 230 - 176, 1.1))
save('h3-tile', [0, -35, 230 + 54 + W, 230], at(tile, 0, -35) + at(name, 284))
save('v1-symbol', [0, -404, W, 646], at(d, W / 2 - 78 * 2, -404, 2) + name + line(2, W - 4, 242))
save('v2-symbol-large', [0, -700, W, 942], at(d, W / 2 - 80 * 3.8, -700, 3.8) + name + line(2, W - 4, 242))
save('v3-on-the-axis', [0, -564, W, 806], at(d, W / 2 - 80 * 3, -564, 3) + name + line(2, W - 4, 242))
