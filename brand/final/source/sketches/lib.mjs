// Contact sheets for sketches. Rendered with sharp (librsvg), so no browser is needed.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
export const here = path.dirname(fileURLToPath(import.meta.url))
/** cells: { label, d, box: [x,y,w,h], fg, bg } */
export async function sheet(file, cells, { cols = 4, w = 440, h = 400, pad = 60, small = [], bg = '#F3ECDF', fg = '#100E0C' } = {}) {
  const rows = Math.ceil(cells.length / cols), out = []
  cells.forEach((c, i) => {
    const x = (i % cols) * w, y = Math.floor(i / cols) * h, [bx, by, bw, bh] = c.box, sh = small.length ? 90 : 0
    const k = Math.min((w - pad * 2) / bw, (h - pad * 2 - sh) / bh), tx = x + (w - bw * k) / 2 - bx * k, ty = y + pad + (h - pad * 2 - sh - bh * k) / 2 - by * k
    out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c.bg ?? bg}" stroke="#8884"/><text x="${x + 16}" y="${y + 28}" font-family="Arial" font-size="17" fill="${c.fg ?? fg}" opacity=".75">${c.label}</text><path transform="translate(${tx} ${ty}) scale(${k})" d="${c.d}" fill="${c.fg ?? fg}"/>`)
    let sx = x + 60
    for (const s of small) { const q = s / Math.max(bw, bh); out.push(`<path transform="translate(${Math.round(sx) - bx * q} ${y + h - 80 - by * q}) scale(${q})" d="${c.d}" fill="${c.fg ?? fg}"/>`); sx += s + 24 }
  })
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cols * w}" height="${rows * h}">${out.join('')}</svg>`
  await sharp(Buffer.from(svg)).png().toFile(path.join(here, file))
  return path.join(here, file)
}
