// The small drawing at true pixels, 1x, next to the small drawings of the three variants. Each row is also shown 3x enlarged.
import sharp from 'sharp'
import path from 'node:path'
import * as G from '../geometry.mjs'
import * as L from '../../../directions/dastovia-lens/source/geometry.mjs'
import * as B from '../../../directions/dastovia-blade/source/geometry.mjs'
import * as Pg from '../../../directions/dastovia-page/source/geometry.mjs'
import { here } from './lib.mjs'
const j = (w) => w.letters.map((l) => l.d).join(''), c = Pg.compose(Pg.SET_SMALL, Pg.GAPS_SMALL)
const words = { 'final small': [j(G.WORD_S), G.WORD_S.width], 'final main': [j(G.WORD), G.WORD.width], 'lens small': [j(L.WORD_S), L.WORD_S.width], 'blade small': [B.wordSmall.map((q) => q[1]).join(''), B.W_S], 'page small': [c.parts.map((p) => p.d).join(''), c.width] }
const sizes = [72, 96, 120, 160], comps = [], rows = Object.entries(words), K = 3, RH = 110
const W = 40 + sizes.reduce((s, v) => s + v * K + 40, 0)
for (const [side, bg, fg] of [[0, '#100E0C', '#F3ECDF'], [1, '#F3ECDF', '#100E0C']]) {
  comps.push({ input: { create: { width: W, height: RH * rows.length, channels: 4, background: bg } }, left: 0, top: side * RH * rows.length })
  for (const [r, [name, [d, w]]] of rows.entries()) { let x = 40
    const y = (side * rows.length + r) * RH
    comps.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="20"><text x="0" y="13" font-family="Arial" font-size="12" fill="${fg}" opacity=".7">${name}</text></svg>`), left: 12, top: y + 4 })
    for (const s of sizes) { const h = Math.ceil(166 * s / w)
      const px = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s}" height="${h}" viewBox="0 -3 ${w} ${h * w / s}"><rect x="-9" y="-9" width="3000" height="3000" fill="${bg}"/><path d="${d}" fill="${fg}"/></svg>`)).png().toBuffer()
      comps.push({ input: await sharp(px).resize(s * K, h * K, { kernel: 'nearest' }).png().toBuffer(), left: x, top: y + 26 }); x += s * K + 40 } }
}
await sharp({ create: { width: W, height: RH * rows.length * 2, channels: 4, background: '#888' } }).composite(comps).png().toFile(path.join(here, '05-small.png'))
