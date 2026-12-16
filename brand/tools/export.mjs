// Master SVG -> vector PDF, transparent PNGs, optional ICO. Takes any number of masters in one browser run.
import path from 'node:path'
import zlib from 'node:zlib'
import { cli, fit, ico, readSvg, renderSvg, withPage, write } from './lib.mjs'

const o = cli({
  bools: ['no-pdf', 'ico'], lists: [],
  usage: `node brand/tools/export.mjs MASTER.svg [MORE.svg ...] --out DIR [--png 64,256,1024] [--ico] [--no-pdf] [--bg "#0A0C10"]
  --png   longest side in pixels, comma separated (default 64,256,1024,2048)
  --ico   also write NAME.ico with 16, 32 and 48 px (square masters only)
  --bg    paint a background into the PNGs (file name gets "-bg"); without it they are transparent`,
})
if (!o._.length || !o.out) throw new Error('needs at least one master SVG and --out DIR')
const sizes = (o.png ?? '64,256,1024,2048').split(',').map(Number)
if (sizes.some((s) => !Number.isInteger(s) || s < 1 || s > 8192)) throw new Error('--png takes whole pixel sizes from 1 to 8192')
const svgs = o._.map((f) => readSvg(f))

/** Proves that a PDF holds paths and no bitmap. Skia writes plain objects with deflated streams. */
function inspectPdf(pdf) {
  const raw = pdf.toString('latin1')
  let paths = 0
  for (const m of raw.matchAll(/stream\r?\n/g)) {
    const start = m.index + m[0].length, end = raw.indexOf('endstream', start)
    let s
    try { s = zlib.inflateSync(pdf.subarray(start, end), { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString('latin1') } catch { continue }
    paths += (s.match(/^\s*(?:f\*?|B\*?|S)\s*$/gm) ?? []).length
  }
  return { images: (raw.match(/\/Subtype\s*\/Image/g) ?? []).length, paths, pages: (raw.match(/\/Type\s*\/Page\b/g) ?? []).length }
}

await withPage(async (page) => {
  for (const svg of svgs) {
    const name = path.basename(svg.file, '.svg'), made = []
    for (const s of sizes) {
      const { width, height } = fit(svg, s)
      made.push(write(path.join(o.out, `${name}-${width}x${height}${o.bg ? '-bg' : ''}.png`), await renderSvg(page, svg, s, o.bg ? `background:${o.bg}` : '')))
    }
    if (o.ico) {
      if (Math.abs(svg.width - svg.height) > 0.01) throw new Error(`${svg.file}: an ICO needs a square viewBox, this one is ${svg.width} x ${svg.height}`)
      const images = []
      for (const size of [16, 32, 48]) images.push({ size, png: await renderSvg(page, svg, size) })
      made.push(write(path.join(o.out, `${name}.ico`), ico(images)))
    }
    if (!o['no-pdf']) {
      const { width, height } = fit(svg, 800)
      await page.setContent(`<!doctype html><style>@page{size:${width}px ${height}px;margin:0}*{margin:0}body{width:${width}px;height:${height}px;overflow:hidden}img{display:block;width:100%;height:100%}</style><img src="${svg.uri}">`)
      await page.evaluate(() => document.images[0].decode())
      const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true, pageRanges: '1' })
      const c = inspectPdf(pdf)
      if (c.images || !c.paths || c.pages !== 1) throw new Error(`${svg.file}: PDF is not clean vector (${c.images} bitmaps, ${c.paths} painted paths, ${c.pages} pages)`)
      made.push(write(path.join(o.out, `${name}.pdf`), pdf) + ` (vector: ${c.paths} painted paths, 0 bitmaps)`)
    }
    console.log([svg.file, ...svg.notes.map((n) => `  note: ${n}`), ...made.map((f) => `  ${f}`)].join('\n'))
  }
})
