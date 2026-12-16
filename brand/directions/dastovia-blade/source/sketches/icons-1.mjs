// App icon ideas, seen through a rounded mask, at 360 px and at true phone sizes.
import * as G from '../geometry.mjs'
import sharp from 'sharp'
import fs from 'node:fs'
import { here } from './lib.mjs'
const LEAF = [105, 15, 53, 171, 36, 12], D = G.P.subtract(G.block(), G.lens(LEAF)) // the double-curved cut of round 1, rejected: it looks like a leaf
const { nero, ivory, velvet, lamp } = G.INK, S = 1024
const at = (d, k, x, y) => G.size(d, k, x, y)
const full = G.P.subtract('M-20 -2L74 -2L74 0A80 80 0 0 1 74 160L74 162L-20 162Z', G.lens(LEAF))
const items = {
  '1 centred': [nero, ivory, at(D, 4.1, 512 - 79 * 4.1, 512 - 80 * 4.1)],
  '2 tile is the block': [nero, ivory, at(full, 6.4, 20, 0)],
  '3 from the left edge': [nero, ivory, at(full.replace(/-20/g, '-40'), 4.9, 110, 512 - 80 * 4.9)],
  '4 bleeds off left': [nero, ivory, at(G.P.subtract(G.block(), G.lens(LEAF)), 5.6, 60, 512 - 80 * 5.6)],
  '5 big, hangs from the top': [nero, ivory, at(D, 5.4, 512 - 80 * 5.4, 0) ],
  '6 on velvet': [velvet, ivory, at(D, 4.4, 512 - 79 * 4.4, 512 - 80 * 4.4)],
  '7 paper': [ivory, nero, at(D, 4.4, 512 - 79 * 4.4, 512 - 80 * 4.4)],
  '8 only the light': [nero, ivory, at(G.lens([105, 5, 53, 161, 36, 12]), 5.2, 512 - 73 * 5.2, 512 - 83 * 5.2)],
}
const comps = []; let i = 0
for (const [name, [bg, fg, d]] of Object.entries(items)) {
  const X = (i % 4) * 440, Y = Math.floor(i / 4) * 520
  const svg = (w) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="${w}" height="${w}"><defs><clipPath id="c"><rect width="1024" height="1024" rx="230"/></clipPath></defs><g clip-path="url(#c)"><rect width="1024" height="1024" fill="${bg}"/><path d="${d}" fill="${fg}"/></g></svg>`)
  comps.push({ input: svg(320), left: X + 40, top: Y + 44 })
  let sx = X + 40; for (const w of [72, 48, 32]) { comps.push({ input: await sharp(svg(w * 4)).resize(w, w).png().toBuffer(), left: sx, top: Y + 390 }); sx += w + 24 }
  comps.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="440" height="34"><text x="40" y="26" font-family="Arial" font-size="17" fill="#333">${name}</text></svg>`), left: X, top: Y })
  i++
}
await sharp({ create: { width: 1760, height: 1040, channels: 3, background: '#C9CDD6' } }).composite(comps).png().toFile(here + '/contact-sheet-7-icons.png')
