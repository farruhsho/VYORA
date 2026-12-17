// App icon: five grounds at 60 pt (shown 2x), squircle and circle, on black, white and a photo-like gradient.
import sharp from 'sharp'
import path from 'node:path'
import * as G from '../geometry.mjs'
import { here } from './lib.mjs'
const D = G.GLYPH.D[0], K = G.INK
const opts = [['Nero', K.nero, K.ivory], ['Lamp', K.lamp, K.nero], ['Travertine', K.ivory, K.nero], ['Velvet', K.velvet, K.ivory], ['Basalt', K.basalt, K.ivory], ['Nero + Lamp D', K.nero, K.lamp], ['Velvet + Lamp D', K.velvet, K.lamp]]
const S = 120, out = [], rows = [['#000000', '#fff'], ['#FFFFFF', '#000'], ['url(#g)', '#fff']]
const tile = (x, y, [, bg, fg], s, round, h, dx) => { const k = s * h / 160; return `<g clip-path="url(#${round ? 'c' : 'q'}${s})" transform="translate(${x} ${y})"><rect width="${s}" height="${s}" fill="${bg}"/><path transform="translate(${s / 2 - (81 - dx) * k} ${s / 2 - 80 * k}) scale(${k})" d="${D}" fill="${fg}"/></g>` }
const defs = [60, 120, 240].map((s) => `<clipPath id="q${s}"><rect width="${s}" height="${s}" rx="${s * .225}"/></clipPath><clipPath id="c${s}"><circle cx="${s / 2}" cy="${s / 2}" r="${s / 2}"/></clipPath>`).join('') + '<linearGradient id="g" x2="1" y2="1"><stop stop-color="#1e2a45"/><stop offset="1" stop-color="#7a3b50"/></linearGradient>'
let y = 0
for (const [bg, fg] of rows) {
  out.push(`<rect y="${y}" width="1680" height="330" fill="${bg}"/>`)
  opts.forEach((o, i) => { const x = 24 + i * 236; out.push(tile(x, y + 30, o, 120, false, .66, 7), tile(x + 134, y + 30, o, 60, false, .66, 7), tile(x, y + 190, o, 120, true, .62, 13), tile(x + 134, y + 190, o, 60, true, .62, 13), `<text x="${x}" y="${y + 174}" font-family="Arial" font-size="14" fill="${fg}">${o[0]}</text>`) })
  y += 330
}
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1680" height="${y}"><defs>${defs}</defs>${out.join('')}</svg>`)).png().toFile(path.join(here, '07-icon.png'))
