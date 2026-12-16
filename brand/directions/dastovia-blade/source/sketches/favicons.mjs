// Favicon candidates at true 16, 24 and 32 px, and 16 px enlarged 14x.
import * as G from '../geometry.mjs'
import sharp from 'sharp'
import { here } from './lib.mjs'
const { P } = G, { nero, ivory } = G.INK, comps = []
const k = 24 / 160
const c = {
  'A symbol shrunk': G.size(G.D, k, 5, 4), 'B symbol-small': G.size(G.SYMBOL_S, k, 5, 4),
  'C on the pixel grid': P.subtract('M4 4H15A12 12 0 0 1 15 28H4Z', 'M19 8A16 16 0 0 1 16 29L12 29Z'),
  'D wider': P.subtract('M4 4H16A12 12 0 0 1 16 28H4Z', 'M18 8C24 12 24 21 16 26L16 29L11 29Z'),
  'G chosen: lighter back': P.subtract('M4 4H16A12 12 0 0 1 16 28H4Z', 'M17 8C23.500 12 23.500 21 15 26L14 29L10 29Z'),
  'F full height': P.subtract('M3 2H15A14 14 0 0 1 15 30H3Z', 'M18 7C24.500 11 24.500 20 17 26C15.500 27.500 15 29 14 31L10 31Z'),
}
let i = 0
for (const [bg, fg] of [[nero, ivory], [ivory, nero]]) for (const [name, d] of Object.entries(c)) {
  const X = (i % 6) * 300, Y = Math.floor(i / 6) * 330; i++
  const s = (w) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="${w * 8}" height="${w * 8}"><rect width="32" height="32" rx="6" fill="${bg}"/><path d="${d}" fill="${fg}"/></svg>`)).resize(w, w).png().toBuffer()
  comps.push({ input: await sharp(await s(16)).resize(224, 224, { kernel: 'nearest' }).png().toBuffer(), left: X + 20, top: Y + 36 })
  let x = X + 20; for (const w of [16, 24, 32, 48]) { comps.push({ input: await s(w), left: x, top: Y + 270 }); x += w + 14 }
  comps.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="300" height="30"><text x="20" y="24" font-family="Arial" font-size="16">${name}</text></svg>`), left: X, top: Y })
}
await sharp({ create: { width: 1800, height: 660, channels: 3, background: '#B9BEC9' } }).composite(comps).png().toFile(here + '/contact-sheet-12-favicons.png')
