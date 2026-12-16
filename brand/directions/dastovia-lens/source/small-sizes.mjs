// True-pixel test, each sample also enlarged 4x without smoothing. node brand/directions/dastovia-lens/source/small-sizes.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { withPage } from '../../../tools/lib.mjs'
import sharp from 'sharp'
const here = path.dirname(fileURLToPath(import.meta.url)), svg = (n) => fs.readFileSync(path.join(here, '../svg', n + '.svg'), 'utf8')
const uri = (n) => 'data:image/svg+xml;base64,' + Buffer.from(svg(n)).toString('base64')
const rows = [
  ['wordmark', [240, 160, 120]], ['wordmark-small', [140, 120, 96, 72]], ['horizontal', [240, 180, 140]], ['main', [300, 240, 200]], ['symbol', [64, 48, 32, 24]],
]
const W = 1500, strip = (on, bg, fg) => `<div style="background:${bg};color:${fg};padding:10px 30px">${rows.map(([n, s]) => `<div style="display:flex;gap:44px;align-items:center;min-height:74px"><span style="width:120px;opacity:.6">${n}</span>${s.map((p) => `<span style="opacity:.6">${p}</span><img src="${uri(`${n}-transparent-${on}`)}" style="width:${p}px;margin-left:-32px">`).join('')}</div>`).join('')}
 <div style="display:flex;gap:44px;align-items:center;min-height:74px"><span style="width:120px;opacity:.6">small drawings</span>${[32, 24, 16].map((p) => `<span style="opacity:.6">${p}</span><img src="${uri(`symbol-small-${on}`)}" style="width:${p}px;margin-left:-32px"><img src="${uri(on === 'on-dark' ? 'favicon-light' : 'favicon')}" style="width:${p}px;margin-left:-24px">`).join('')}</div></div>`
const shot = await withPage(async (p) => { await p.setViewportSize({ width: W, height: 900 }); await p.setContent(`<body style="margin:0;font:12px sans-serif">${strip('on-dark', '#100E0C', '#F3ECDF')}${strip('on-light', '#F3ECDF', '#100E0C')}</body>`); await p.waitForTimeout(200); return p.screenshot({ fullPage: true }) })
fs.writeFileSync(path.join(here, 'small-sizes.png'), shot)
// enlargements of the smallest cases
const tiles = [['wordmark-small-transparent-on-dark', 72], ['wordmark-small-transparent-on-dark', 96], ['wordmark-transparent-on-dark', 120], ['favicon', 16], ['symbol-small-on-dark', 16], ['symbol-small-on-dark', 24]]
const out = []; let x = 10, y = 10
for (const [n, w] of tiles) {
  const s = svg(n), [, , vw, vh] = s.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number), h = Math.round(w * vh / vw)
  const b = await sharp(Buffer.from(s.replace('<svg ', `<svg width="${w}" height="${h}" `))).flatten({ background: '#100E0C' }).png().toBuffer(), k = w < 40 ? 12 : 8
  if (w < 40 && x === 10) y += 0
  out.push({ input: await sharp(b).resize(w * k, h * k, { kernel: 'nearest' }).png().toBuffer(), left: x, top: y })
  if (w < 40) x += w * k + 14; else y += h * k + 14
}
await sharp({ create: { width: 990, height: y + 300, channels: 3, background: '#555' } }).composite(out).png().toFile(path.join(here, 'small-sizes-enlarged.png'))
