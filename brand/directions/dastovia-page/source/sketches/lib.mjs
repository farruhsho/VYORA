// Contact sheet for wordmarks: big, then at true pixel widths (320, 160, 96, 72), on ivory and nero.
import fs from 'node:fs'
import path from 'node:path'
import { withPage, shoot } from '../../../../tools/lib.mjs'
export const svgOf = (d, [x, y, w, h], fill) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}"><path fill="${fill}" d="${d}"/></svg>`
const uri = (s) => 'data:image/svg+xml;base64,' + Buffer.from(s).toString('base64')
export async function wordSheet(items, out, { W = 1180, cols = 2, scale = 1 } = {}) {
  const H = 420, rows = Math.ceil(items.length / cols)
  const cell = ({ name, d, box }) => { const on = (fill) => uri(svgOf(d, box, fill)), im = (w, f) => `<img src="${on(f)}" style="width:${w}px;height:${w * box[3] / box[2]}px">`
    return `<div style="width:${W}px;height:${H}px;border:1px solid #0002;box-sizing:border-box;font:16px sans-serif"><div style="background:#F3ECDF;height:290px;display:flex;align-items:center;justify-content:center;position:relative"><span style="position:absolute;left:16px;top:12px">${name}</span>${im(Math.min(980, 230 * box[2] / box[3]), '#100E0C')}</div><div style="background:#100E0C;height:128px;display:flex;align-items:center;justify-content:space-evenly">${[320, 160, 96, 72].map((w) => im(w, '#F3ECDF')).join('')}</div></div>` }
  await withPage(async (page) => fs.writeFileSync(out, await shoot(page, `<div style="display:flex;flex-wrap:wrap;width:${cols * W}px">${items.map(cell).join('')}</div>`, { width: cols * W, height: rows * H })))
}
/** Words at phone size, rasterised by sharp and enlarged without smoothing. css px x dpr = device pixels. blur: rhythm test. */
export async function phoneSheet(items, out, { css = 72, dpr = 3, zoom = 4, blur = 0, themes = [['#100E0C', '#F3ECDF'], ['#F3ECDF', '#100E0C']] } = {}) {
  const { default: sharp } = await import('sharp')
  fs.mkdirSync(path.dirname(out), { recursive: true })
  const w = Math.round(css * dpr), pad = 8, cw = Math.round((w + 2 * pad) * zoom), tiles = []
  let y = 0
  for (const { d, box } of items) {
    const h = Math.round(w * box[3] / box[2]), ch = Math.round((h + 2 * pad) * zoom)
    for (const [i, [bg, fg]] of themes.entries()) {
      const big = svgOf(d, box, fg).replace('<svg ', `<svg width="${w * 4}" height="${h * 4}" `)
      const ink = await sharp(Buffer.from(big)).resize(w, h, { fit: 'fill', kernel: 'lanczos3' }).png().toBuffer()
      let t = await sharp({ create: { width: w + 2 * pad, height: h + 2 * pad, channels: 4, background: bg } }).composite([{ input: ink, left: pad, top: pad }]).png().toBuffer()
      if (blur) t = await sharp(t).blur(blur).png().toBuffer()
      tiles.push({ input: await sharp(t).resize(cw, ch, { kernel: 'nearest' }).png().toBuffer(), left: i * (cw + 8), top: y })
    }
    y += ch + 8
  }
  await sharp({ create: { width: themes.length * (cw + 8) - 8, height: y - 8, channels: 4, background: '#888888' } }).composite(tiles).png().toFile(out)
}
