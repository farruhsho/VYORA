// Twelve quick symbol ideas. node source/sketches/sketches.mjs (from any folder) writes 01-*.svg ... next to this file.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pathops } from '../../../../tools/pathops.mjs'
const here = path.dirname(fileURLToPath(import.meta.url))
const P = await pathops()
const C = '#F2ECE0'
const n = (v) => Math.round(v * 1000) / 1000
const poly = (...p) => 'M' + p.map(([x, y]) => `${n(x)} ${n(y)}`).join('L') + 'Z'
const save = (name, title, ...ds) => fs.writeFileSync(path.join(here, name + '.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">\n  <title>${title}</title>\n${ds.map((d) => typeof d === 'string' ? `  <path fill="${C}" d="${d}"/>` : `  <path fill="${d.fill}" d="${d.d}"/>`).join('\n')}\n</svg>\n`)
const rot = (d, cx = 100, cy = 100) => P.transform(d, [-1, 0, 0, -1, 2 * cx, 2 * cy])

// 01 stele: a 9:16 slab with a thick-and-thin V cut into it
{
  const slab = poly([55, 20], [145, 20], [145, 180], [55, 180])
  const v = poly([55 + 8, 10], [55 + 40, 10], [106.5, 136], [139, 10], [145, 10], [108, 162], [100.5, 162])
  save('01-stele', 'Stele: 9:16 slab, V cut in', P.subtract(slab, v))
}
// 02 wedge: one cuneiform mark in two planes
{
  const left = 'M30 26 Q66 42 97 40 L97 184 C92 128 72 66 30 26Z'
  const right = 'M170 26 Q134 42 103 40 L103 184 C108 128 128 66 170 26Z'
  save('02-wedge', 'Wedge: the first written stories were pressed wedges', left, right)
}
// 03 V-cut: flared V with the valley line of real stone carving
{
  const body = 'M14 30 L84 30 C76 34 73 38 76 48 L112 138 L146 52 C149 42 146 35 138 30 L186 30 C176 34 168 42 163 54 L108 184 L100 184 L38 48 C33 38 26 33 14 30Z'
  const line = P.stroke('M14 28 L49 40 L104 170 M84 28 L49 40', { width: 3.6 })
  save('03-v-cut', 'V-cut: valley line forks at the terminals', P.subtract(body, line))
}
// 04 lens: O with a pointed 9:16 counter, opened at the top into a V
{
  const ring = 'M100 20A80 80 0 1 1 100 180A80 80 0 1 1 100 20Z'
  const almond = 'M100 24 C150 66 150 134 100 176 C50 134 50 66 100 24Z'
  save('04-lens', 'Lens: O with a 9:16 pointed counter', P.subtract(ring, almond))
}
// 05 lozenge: V below, the same form turned above
{
  const v = poly([46, 100], [72, 100], [103, 160], [146, 100], [154, 100], [103, 192], [97, 192])
  save('05-lozenge', 'Lozenge: V and its half-turn', v, rot(v))
}
// 06 V + A sharing the hairline
{
  save('06-va', 'VA ligature: half-turn symmetry', poly([8, 40], [50, 40], [82, 128], [114, 40], [150, 40], [192, 160], [150, 160], [118, 72], [86, 160], [50, 160]))
}
// 07 proscenium: slab, V opened like two curtains
{
  const slab = poly([55, 20], [145, 20], [145, 180], [55, 180])
  const v = 'M70 10 C76 70 88 130 108 168 C122 130 132 80 134 10Z'
  const fold = 'M55 180 L55 180Z'
  save('07-proscenium', 'Proscenium: the light between two curtains', P.subtract(slab, v))
}
// 08 fan: one thick stroke, then thinner and thinner: pages, episodes
{
  const o = [104, 182], R = 170
  const ray = (a0, a1) => { const f = (a) => [o[0] + R * Math.sin(a * Math.PI / 180), o[1] - R * Math.cos(a * Math.PI / 180)]; return `M${o.join(' ')}L${f(a0).map(n).join(' ')}A${R} ${R} 0 0 1 ${f(a1).map(n).join(' ')}Z` }
  save('08-fan', 'Fan: one book opening, thick to hairline', ray(-34, -17), ray(-8, -1), ray(9, 12.5), ray(21.5, 23.3), ray(32, 33))
}
// 09 colophon: V standing on the stem of the Y
{
  const v = 'M22 24 L92 24 C82 28 80 32 84 42 L108 96 L136 44 C140 34 138 28 130 24 L178 24 C168 28 160 36 154 46 L110 124 L100 124 L46 42 C40 32 34 27 22 24Z'
  const stem = 'M92 120 L118 120 L118 160 C118 172 122 178 134 182 L76 182 C88 178 92 172 92 160Z'
  save('09-vy', 'VY colophon', P.subtract(v, 'M0 0Z'), P.subtract(stem, P.stroke('M40 24 L105 130 L170 24', { width: 8 })))
}
// 10 blade: one concave spire, hairline counter
{
  const outer = 'M16 24 L184 24 C150 44 118 110 103 186 L97 186 C82 110 50 44 16 24Z'
  const cut = 'M92 16 L150 16 C128 50 110 96 102 150 C100 100 98 50 92 16Z'
  save('10-blade', 'Blade: concave flare, sharp counter', P.subtract(outer, cut))
}
// 11 amphitheatre: nested V steps
{
  const band = (k) => poly([100 - 84 * k, 20], [100 - 84 * k + 26 * k + 4, 20], [100, 20 + 112 * k], [100 + 84 * k - 6, 20], [100 + 84 * k, 20], [102, 20 + 164 * k], [98, 20 + 164 * k])
  save('11-steps', 'Amphitheatre: V within V', band(1), band(0.52))
}
// 12 colossal: V so large that the frame crops it; only the two counters remain
{
  const slab = poly([55, 20], [145, 20], [145, 180], [55, 180])
  save('12-cropped', 'Cropped colossus', P.intersect(slab, poly([20, 0], [96, 0], [124, 118], [146, 0], [156, 0], [122, 190], [84, 190])))
}
