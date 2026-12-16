// PNG and ICO files in export/, rasterised by sharp (librsvg).
// Why not brand/tools/export.mjs: headless Chrome flattens long curves into short straight pieces, which shows on these arcs at 2048 px. The PDFs do come from that tool.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { readSvg, fit, ico } from '../../../tools/lib.mjs'
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const PNG = path.join(root, 'export/png'), ICO = path.join(root, 'export/ico')
for (const d of [PNG, ICO]) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }) }

// drawn at 4x (2x for the largest) and reduced, so hairlines keep their true weight
async function png(name, longest) {
  const s = readSvg(path.join(root, 'svg', name + '.svg')), f = fit(s, longest), over = longest > 1200 ? 2 : 4
  const big = Buffer.from(s.text.replace('<svg ', `<svg width="${f.width * over}" height="${f.height * over}" `))
  return { ...f, data: await sharp(big).resize(f.width, f.height, { kernel: 'lanczos3', fit: 'fill' }).png({ compressionLevel: 9 }).toBuffer() }
}
let n = 0
const save = async (name, sizes) => { for (const size of sizes) { const p = await png(name, size); fs.writeFileSync(path.join(PNG, `${name}-${p.width}x${p.height}.png`), p.data); n++ } }
for (const l of ['main', 'secondary', 'symbol', 'wordmark', 'monogram', 'horizontal', 'horizontal-tagline', 'vertical']) {
  for (const v of ['transparent-on-dark', 'transparent-on-light', 'mono-black', 'mono-white']) await save(`${l}-${v}`, [512, 2048])
  for (const v of ['dark', 'light']) await save(`${l}-${v}`, [2048])
}
for (const a of ['app-icon', 'app-icon-light', 'app-icon-velvet', 'app-icon-android-foreground', 'app-icon-android-monochrome']) await save(a, [180, 512, 1024])
for (const f of ['favicon', 'favicon-light']) {
  await save(f, [16, 32, 48])
  fs.writeFileSync(path.join(ICO, f + '.ico'), ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, png: (await png(f, size)).data })))))
}
console.log(n, 'PNG files, 2 ICO files')
