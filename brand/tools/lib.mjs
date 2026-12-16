// Shared helpers: one headless system Chrome, SVG checks, CLI arguments.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

export const TOOLS = path.dirname(fileURLToPath(import.meta.url))
export const FONTS = path.resolve(TOOLS, '../fonts')

/** Runs fn(page) in one Chrome and always closes it, also after an error. */
export async function withPage(fn, size = { width: 800, height: 600 }) {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-extensions', '--renderer-process-limit=1', '--force-color-profile=srgb'] })
  try {
    return await fn(await browser.newPage({ viewport: size, deviceScaleFactor: 1 }))
  } finally {
    await browser.close()
  }
}

/** { _: [positional], flag: value }. Flags in `lists` take every value up to the next flag; flags in `bools` take none. */
export function cli({ bools = [], lists = [], usage }) {
  const o = { _: [] }, a = process.argv.slice(2)
  if (!a.length || a.includes('--help')) { console.log(usage); process.exit(a.length ? 0 : 1) }
  for (let i = 0; i < a.length; i++) {
    if (!a[i].startsWith('--')) { o._.push(a[i]); continue }
    const k = a[i].slice(2)
    if (bools.includes(k)) o[k] = true
    else if (lists.includes(k)) { o[k] = []; while (a[i + 1] !== undefined && !a[i + 1].startsWith('--')) o[k].push(a[++i]) }
    else { if (a[i + 1] === undefined) throw new Error(`--${k} needs a value`); o[k] = a[++i] }
  }
  return o
}

/** Reads a master SVG and refuses what a logo master must not contain. */
export function readSvg(file) {
  const text = fs.readFileSync(file, 'utf8')
  const body = text.replace(/<!--[\s\S]*?-->/g, '')
  const stop = (why) => { throw new Error(`${file}: ${why}`) }
  if (/<image\b|data:image\//i.test(body)) stop('contains a bitmap. A logo master is vector only.')
  if (/<foreignObject\b/i.test(body)) stop('contains foreignObject, which vector editors cannot open.')
  if (/<text\b/i.test(body)) stop('contains live text. Export the outlined version (outline.py), keep this one as the source.')
  const root = body.match(/<svg\b[^>]*>/)?.[0] ?? stop('no <svg> element')
  const vb = root.match(/viewBox="([^"]+)"/)?.[1].trim().split(/[\s,]+/).map(Number) ?? stop('needs a viewBox')
  if (vb.length !== 4 || !(vb[2] > 0 && vb[3] > 0)) stop('has an invalid viewBox')
  const notes = []
  if (/<(linear|radial)Gradient\b/.test(body)) notes.push('uses a gradient: check that the flat version works too')
  if (/<filter\b/.test(body)) notes.push('uses a filter: it will be a bitmap in the PDF')
  return { file, text, width: vb[2], height: vb[3], notes, uri: `data:image/svg+xml;base64,${Buffer.from(text).toString('base64')}` }
}

/** Size of the artwork when its longest side is `longest`. */
export const fit = (svg, longest) => {
  const k = longest / Math.max(svg.width, svg.height)
  return { width: Math.max(1, Math.round(svg.width * k)), height: Math.max(1, Math.round(svg.height * k)) }
}

/** Renders body HTML at an exact pixel size, transparent unless something paints a background. */
export async function shoot(page, html, { width, height }) {
  await page.setViewportSize({ width, height })
  await page.setContent(`<!doctype html><style>*{margin:0}html,body{background:transparent;overflow:hidden}img{display:block}</style>${html}`)
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode())))
  return page.screenshot({ omitBackground: true, animations: 'disabled', clip: { x: 0, y: 0, width, height } })
}

export const renderSvg = (page, svg, longest, style = '') => {
  const s = fit(svg, longest)
  return shoot(page, `<img src="${svg.uri}" style="width:${s.width}px;height:${s.height}px;${style}">`, s)
}

/** ICO container holding PNG images: [{ size, png }]. */
export function ico(images) {
  const head = Buffer.alloc(6 + 16 * images.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(images.length, 4)
  let offset = head.length
  images.forEach(({ size, png }, i) => {
    const at = 6 + 16 * i
    head.writeUInt8(size % 256, at); head.writeUInt8(size % 256, at + 1)
    head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6)
    head.writeUInt32LE(png.length, at + 8); head.writeUInt32LE(offset, at + 12)
    offset += png.length
  })
  return Buffer.concat([head, ...images.map((i) => i.png)])
}

export function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, data)
  return file
}
