// Favicon drawings at true pixels. 1 unit = 1 px here. k: knife cut with a straight back in pixel space.
import sharp from 'sharp'
import path from 'node:path'
import * as G from '../geometry.mjs'
import { here } from './lib.mjs'
const { P, radius, r3 } = G
// n px canvas, D from (x,y) size w x h, cut: point, foot left, foot width, right bulge, closed = stone left at the foot
export const pixelD = ({ x, y, w, h, ax, ay, fx, fw, bulge, closed = 0 }) => {
  const r = h / 2, block = `M${x} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x}Z`, yb = y + h - closed
  const R = radius(ax, ay, fx + fw, yb, bulge)
  return P.subtract(block, `M${ax} ${ay}A${R} ${R} 0 0 1 ${r3(fx + fw)} ${yb}${closed ? '' : `V${yb + 2}H${fx}`}L${fx} ${yb}Z`)
}
const C = {
  16: {
    'A open 1.5': { x: 2, y: 2, w: 12, h: 12, ax: 8, ay: 3, fx: 4.6, fw: 1.6, bulge: 3.8 },
    'B closed': { x: 2, y: 2, w: 12, h: 12, ax: 8, ay: 3.4, fx: 4.8, fw: 1, bulge: 3.6, closed: 1.5 },
    'C open wide': { x: 2, y: 2, w: 12, h: 12, ax: 8, ay: 3.5, fx: 5, fw: 2, bulge: 3.2 },
    'D bigger': { x: 1, y: 1, w: 14, h: 14, ax: 8, ay: 2.5, fx: 4, fw: 2, bulge: 4.2 },
    'E bigger closed': { x: 1, y: 1, w: 14, h: 14, ax: 8, ay: 2.6, fx: 4.2, fw: 1, bulge: 4.6, closed: 1.6 },
  },
  24: {
    'A open': { x: 3, y: 3, w: 18, h: 18, ax: 11.5, ay: 4.5, fx: 6.5, fw: 2, bulge: 5.8 },
    'B closed': { x: 3, y: 3, w: 18, h: 18, ax: 11.5, ay: 5, fx: 7, fw: 1, bulge: 5.4, closed: 2 },
    'C open 3': { x: 3, y: 3, w: 18, h: 18, ax: 11.5, ay: 4.5, fx: 7, fw: 3, bulge: 5.4 },
    'D bigger': { x: 2, y: 2, w: 20, h: 20, ax: 12, ay: 3.6, fx: 6.4, fw: 2.4, bulge: 6.4 },
    'E geometry': null,
  },
}
const comps = []; let y = 0
const W = 5 * 300
for (const n of [16, 24]) {
  for (const [side, bg, fg] of [[0, '#100E0C', '#F3ECDF'], [1, '#F3ECDF', '#100E0C']]) {
    let i = 0
    for (const [label, o] of Object.entries(C[n])) {
      const d = o ? pixelD(o) : G.place(G.GLYPH.D[0], 3, 3, 18 / 160)
      const tile = side ? `<rect width="${n}" height="${n}" rx="${n * .19}" fill="#100E0C"/><path d="${d}" fill="#F3ECDF"/>` : `<path d="${d}" fill="${fg}"/>`
      const px = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${n}" height="${n}">${side ? '' : `<rect width="${n}" height="${n}" fill="${bg}"/>`}${tile}</svg>`)).png().toBuffer()
      const z = n === 16 ? 12 : 8, left = i * 300
      comps.push({ input: { create: { width: 300, height: 220, channels: 4, background: bg } }, left, top: y })
      comps.push({ input: await sharp(px).resize(n * z, n * z, { kernel: 'nearest' }).png().toBuffer(), left: left + 14, top: y + 22 }, { input: px, left: left + 232, top: y + 60 })
      comps.push({ input: await sharp(px).resize(n * 2, n * 2, { kernel: 'cubic' }).png().toBuffer(), left: left + 226, top: y + 110 })
      comps.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="280" height="18"><text y="13" font-family="Arial" font-size="12" fill="${fg}">${n}px ${label}</text></svg>`), left: left + 14, top: y + 2 }); i++
    }
    y += 220
  }
}
await sharp({ create: { width: W, height: y, channels: 4, background: '#888' } }).composite(comps).png().toFile(path.join(here, '06-favicon.png'))
