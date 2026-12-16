// True pixels, enlarged 5x without smoothing: what a 1x screen shows.  node pixels.mjs OUT.png
import * as G from '../geometry.mjs'
import sharp from 'sharp'
const { nero, ivory } = G.INK, j = (p) => p.map(([, d]) => d).join(''), comps = []
let y = 10
for (const [bg, fg] of [[nero, ivory], [ivory, nero]]) for (const w of [72, 96, 120]) {
  let x = 10
  for (const [d, W] of [[j(G.wordSmall), G.W_S], [j(G.wordCut), G.W]]) {
    const h = Math.ceil(w * 166 / W) + 4, s = `<svg xmlns="http://www.w3.org/2000/svg" width="${(w + 4) * 4}" height="${h * 4}" viewBox="${-2 * W / w} ${-3 - 2 * W / w} ${(w + 4) * W / w} ${h * W / w}"><rect x="-99" y="-99" width="9999" height="999" fill="${bg}"/><path fill="${fg}" d="${d}"/></svg>`
    const one = await sharp(Buffer.from(s)).resize(w + 4, h, { kernel: 'lanczos3' }).png().toBuffer()
    comps.push({ input: await sharp(one).resize((w + 4) * 5, h * 5, { kernel: 'nearest' }).png().toBuffer(), left: x, top: y }, { input: one, left: x + (w + 4) * 5 + 14, top: y + 20 })
    x += 790
  }
  y += (Math.ceil(w * 166 / G.W) + 4) * 5 + 12
}
await sharp({ create: { width: 1590, height: y, channels: 3, background: '#7d7f86' } }).composite(comps).png().toFile(process.argv[2])
