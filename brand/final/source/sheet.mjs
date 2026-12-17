// Contact sheet of finished SVG files on their own ground: node brand/final/source/sheet.mjs OUT.png "#888" cols w h FILE...
import sharp from 'sharp'
import path from 'node:path'
import { readSvg } from '../../tools/lib.mjs'
const [out, bg, cols, w, h, ...files] = process.argv.slice(2), C = +cols, cw = +w, ch = +h, comps = []
for (const [i, f] of files.entries()) {
  const s = readSvg(f), k = Math.min((cw - 30) / s.width, (ch - 50) / s.height), W = Math.round(s.width * k), H = Math.round(s.height * k), x = (i % C) * cw, y = Math.floor(i / C) * ch
  const b = /on-dark|mono-white|foreground|monochrome/.test(f) ? '#3a3a3a' : /on-light|mono-black/.test(f) ? '#d8d8d8' : bg
  comps.push({ input: { create: { width: cw - 4, height: ch - 4, channels: 4, background: b } }, left: x, top: y })
  comps.push({ input: await sharp(Buffer.from(s.text), { density: Math.min(2400, 72 * Math.max(1, k * 2)) }).resize(W, H, { fit: 'fill' }).png().toBuffer(), left: x + Math.round((cw - W) / 2), top: y + 30 + Math.round((ch - 50 - H) / 2) })
  comps.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cw - 10}" height="24"><text x="8" y="17" font-family="Arial" font-size="14" fill="${/on-light|mono-black/.test(f) ? '#222' : '#eee'}">${path.basename(f, '.svg')}</text></svg>`), left: x, top: y + 2 })
}
await sharp({ create: { width: C * cw, height: Math.ceil(files.length / C) * ch, channels: 4, background: bg } }).composite(comps).png().toFile(out)
