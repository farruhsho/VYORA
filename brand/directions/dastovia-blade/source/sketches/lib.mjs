// Sketch helpers: write one SVG per idea, and a quick raster sheet with sharp (no browser needed).
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
export const here = path.dirname(fileURLToPath(import.meta.url))
export const NERO = '#100E0C', IVORY = '#F3ECDF'
export const svg = (box, d, fill = NERO) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}"><path fill="${fill}" fill-rule="evenodd" d="${d}"/></svg>\n`
export const save = (name, box, d) => { const f = path.join(here, name + '.svg'); fs.writeFileSync(f, svg(box, d)); return f }
/** items: [{ name, box, d }]. Large drawing, then true-pixel sizes (widths in px). */
export async function sheet(out, items, { cols = 4, cell = [460, 420], big = 260, sizes = [64, 32, 16], by = 'height', bg = IVORY, fg = NERO } = {}) {
  const [CW, CH] = cell, rows = Math.ceil(items.length / cols), comps = []
  const ras = async (box, d, w, h, over = 4) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.join(' ')}" width="${w * over}" height="${h * over}"><path fill="${fg}" fill-rule="evenodd" d="${d}"/></svg>`)).resize(w, h, { fit: 'fill' }).png().toBuffer()
  for (const [i, it] of items.entries()) {
    const x = (i % cols) * CW, y = Math.floor(i / cols) * CH, [, , bw, bh] = it.box
    const k = by === 'height' ? big / bh : big / bw, w = Math.round(bw * k), h = Math.round(bh * k)
    comps.push({ input: await ras(it.box, it.d, w, h, 2), left: Math.round(x + (CW - w) / 2), top: y + 44 })
    let sx = x + 24
    for (const s of sizes) { const kk = by === 'height' ? s / bh : s / bw, sw = Math.max(1, Math.round(bw * kk)), sh = Math.max(1, Math.round(bh * kk)); comps.push({ input: await ras(it.box, it.d, sw, sh), left: sx, top: y + CH - 24 - sh }); sx += sw + 26 }
    comps.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${CW}" height="34"><text x="20" y="26" font-family="Arial" font-size="17" fill="${fg}" opacity=".65">${it.name}</text></svg>`), left: x, top: y })
  }
  await sharp({ create: { width: cols * CW, height: rows * CH, channels: 3, background: bg } }).composite(comps).png().toFile(out)
}
