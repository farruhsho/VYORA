// PNG previews and favicon.ico in export/, drawn by sharp (librsvg) at 4x and reduced. Vector PDFs: brand/tools/export.mjs, once a direction is chosen.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { readSvg, fit, ico } from '../../../tools/lib.mjs'
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(root, 'export')
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true })
async function png(name, longest) {
  const s = readSvg(path.join(root, 'svg', name + '.svg')), f = fit(s, longest), over = longest > 1200 ? 2 : 4
  const big = Buffer.from(s.text.replace('<svg ', `<svg width="${f.width * over}" height="${f.height * over}" preserveAspectRatio="none" `))
  return { ...f, data: await sharp(big).resize(f.width, f.height, { kernel: 'lanczos3', fit: 'fill' }).png({ compressionLevel: 9 }).toBuffer() }
}
let n = 0
const save = async (name, sizes) => { for (const size of sizes) { const p = await png(name, size); fs.writeFileSync(path.join(OUT, `${name}-${p.width}x${p.height}.png`), p.data); n++ } }
for (const l of ['main', 'wordmark', 'symbol', 'horizontal', 'vertical']) for (const v of ['dark', 'light', 'transparent-on-dark', 'transparent-on-light']) await save(`${l}-${v}`, [1600])
for (const v of ['transparent-on-dark', 'transparent-on-light']) await save(`wordmark-small-${v}`, [72, 96, 120, 200])
for (const a of ['app-icon', 'app-icon-light', 'app-icon-velvet']) await save(a, [180, 1024])
for (const f of ['favicon', 'favicon-light']) await save(f, [16, 32, 48])
fs.writeFileSync(path.join(OUT, 'favicon.ico'), ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, png: (await png('favicon', size)).data })))))
console.log(n, 'PNG files, 1 ICO')
