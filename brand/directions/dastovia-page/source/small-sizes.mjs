// Proof of the name at phone size, and the true-pixel panel for the board: node brand/directions/dastovia-page/source/small-sizes.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import * as G from './geometry.mjs'
import { svgOf } from './sketches/lib.mjs'
const here = path.dirname(fileURLToPath(import.meta.url))
const word = (set, gaps) => { const c = G.compose(set, gaps); return { d: c.parts.map((p) => p.d).join(''), box: [0, -3, c.width, 166], w: c.width } }
const regular = word(G.SET, G.GAPS), small = word(G.SET_SMALL, G.GAPS_SMALL)

/* Sheet: rows = 1x, 2x, 3x screens at 72 css px; columns = regular and small cut. Enlarged without smoothing to the same width. */
const Z = 864, PAD = 36, comp = []
let y = 0
for (const dpr of [1, 2, 3]) {
  const w = 72 * dpr, z = Z / w
  let x = 0, hh = 0
  for (const [word, bg, fg] of [[regular, '#F3ECDF', '#100E0C'], [small, '#100E0C', '#F3ECDF']]) {
    const h = Math.round(w * 166 / word.w), ink = await sharp(Buffer.from(svgOf(word.d, word.box, fg).replace('<svg ', `<svg width="${w * 8}" height="${h * 8}" `))).resize(w, h, { fit: 'fill', kernel: 'cubic' }).png().toBuffer()
    const flat = await sharp({ create: { width: w, height: h, channels: 4, background: bg } }).composite([{ input: ink }]).png().toBuffer()
    const big = await sharp(flat).resize(w * z, Math.round(h * z), { kernel: 'nearest' }).png().toBuffer()
    hh = 156 + 2 * PAD
    comp.push({ input: { create: { width: Z + 2 * PAD, height: hh, channels: 4, background: bg } }, left: x, top: y }, { input: big, left: x + PAD, top: y + PAD })
    x += Z + 2 * PAD + 8
  }
  y += hh + 8
}
await sharp({ create: { width: 2 * (Z + 2 * PAD) + 8, height: y - 8, channels: 4, background: '#FFFFFF' } }).composite(comp).png().toFile(path.join(here, 'small-sizes-72px.png'))

/* Board panel: 360 x 200 units, shown 1:1 by board.mjs, so these are true 72, 96 and 140 px widths. */
const rows = [[140, 20], [96, 84], [72, 138]].map(([w, top]) => { const k = w / small.w; return `<path fill="#F3ECDF" d="${G.size(small.d, k, 180 - w / 2, top + 3 * k)}"/>` }).join('')
fs.writeFileSync(path.join(here, 'board-true-pixels.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 200">${rows}</svg>\n`)
console.log('small-sizes-72px.png, board-true-pixels.svg')
