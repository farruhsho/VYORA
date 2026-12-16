// App icon, favicon and slab candidates.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from '../geometry.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), { nero, ivory, velvet } = G.INK, S = 1024
const save = (name, w, h, body) => fs.writeFileSync(path.join(here, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>\n`)
const p = (d, f) => `<path fill="${f}" d="${d}"/>`, bg = (f, w = S, h = S, r = 0) => `<rect width="${w}" height="${h}" rx="${r}" fill="${f}"/>`
const d = G.drawD(), bold = G.drawD({ shift: 29, foot: 50, tip: 73, waist: 13, beak: 4 })
const k = S / 160
save('i1-full-bleed', S, S, bg(nero) + p(G.size(G.drawD({ shift: 29, foot: 50, tip: 73, waist: 0, beak: 0 }), k, -10, 0), ivory))
save('i2-on-the-floor', S, S, bg(nero) + p(G.size(bold, 5.1, 512 - 80.5 * 5.1, S - 160 * 5.1), ivory))
save('i3-centred', S, S, bg(nero) + p(G.size(d, 4, 512 - 80.5 * 4, 512 - 320), ivory))
save('i4-hung', S, S, bg(nero) + p(G.size(bold, 5.4, 512 - 80.5 * 5.4, 512 - 80 * 5.4), ivory))
// the light alone: a warm stone tile with only the doorway cut into it
save('i5-light-only', S, S, bg(ivory) + p(G.size(G.drawLight(), k, 512 - 93 * k, 0), nero))
save('i6-floor-velvet', S, S, bg(velvet) + p(G.size(bold, 5.1, 512 - 80.5 * 5.1, S - 160 * 5.1), ivory))
// slabs: a 9:16 stone with the D cut in
const slab = (y, kk) => G.P.subtract('M0 0H180V320H0Z', G.size(bold, kk, 90 - 80.5 * kk, y))
save('s1-slab-floor', 180, 320, p(slab(320 - 160 * 0.82, 0.82), nero))
save('s2-slab-middle', 180, 320, p(slab(160 - 80 * 0.8, 0.8), nero))
save('s3-slab-tall-d', 180, 320, p(G.P.subtract('M0 0H180V320H0Z', G.P.transform(G.drawLight(), [180 / 110, 0, 0, 320 / 160, -30 * 180 / 110, 0])), nero))
