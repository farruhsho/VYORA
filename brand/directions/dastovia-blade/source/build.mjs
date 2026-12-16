// Builds every file in svg/ from geometry.mjs. Run from anywhere: node brand/directions/dastovia-blade/source/build.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from './geometry.mjs'

const here = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(here, '../svg')
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true })
const { P, W, W_S, r3 } = G, { nero, ivory, velvet } = G.INK

/* Tagline: Inter outlines made by outline.py (tagline.json, 24u capitals), spaced out to the exact width of the name. */
const tag = JSON.parse(fs.readFileSync(path.join(here, 'tagline.json'), 'utf8')).glyphs, K = 27 / 24
export function tagline(x0, width, baseline) {
  const from = tag[0].bounds[0] * K, now = tag.at(-1).bounds[2] * K - from, extra = (width - now) / (tag.length - 1)
  return ['tagline', tag.map((g, i) => g.d && P.transform(g.d, [K, 0, 0, K, x0 - from + i * extra, baseline])).filter(Boolean).join('')]
}
const place = (parts, k, x, y) => parts.map(([id, d]) => [id, G.size(d, k, x, y)])

/* Lockups: name -> parts and box [x, y, w, h]. Clear space is half the cap height (80u) on every side. */
const CLEAR = 80, BASE = 160 + 52 + 27
const symbol = [['symbol', G.D]]
const lockups = {
  main: { title: 'DASTOVIA main logo: name and tagline', parts: [...G.wordCut, tagline(1, W - 2, BASE)], box: [0, -3, W, BASE + 3] },
  wordmark: { title: 'DASTOVIA wordmark', parts: G.wordCut, box: [0, -3, W, 166] },
  'wordmark-small': { title: 'DASTOVIA wordmark for 64 to 200 px wide', parts: G.wordSmall, box: [0, -3, W_S, 166] },
  symbol: { title: 'DASTOVIA symbol: the cut D', parts: symbol, box: [0, 0, G.D_W, 160] },
  horizontal: (() => { // the rule leans 3 up, 1 across, like every short cut
    const k = 1.5, w = G.D_W * k, top = 80 - 80 * k, h = 160 * k, x = w + 44, t = 8, name = x + h / 3 + t + 44
    const rule = `M${r3(x + h / 3)} ${top}h${t}L${r3(x + t)} ${top + h}h-${t}Z`
    return { title: 'DASTOVIA horizontal logo: symbol, rule, name', parts: [...place(symbol, k, 0, top), ['rule', rule], ...place(G.wordCut, 1, name, 0)], box: [0, top, name + W, h] }
  })(),
  vertical: (() => { const k = 2.4, top = -(160 * k + 88); return { title: 'DASTOVIA vertical logo: symbol, name, tagline', parts: [...place(symbol, k, W / 2 - 80 * k, top), ...G.wordCut, tagline(1, W - 2, BASE)], box: [0, top, W, BASE - top] } })(),
}

const file = (name, title, box, body, note = '') => fs.writeFileSync(path.join(OUT, name + '.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map(r3).join(' ')}" role="img" aria-label="DASTOVIA">\n  <title>${title}</title>\n${note ? `  <!-- ${note} -->\n` : ''}${body}\n</svg>\n`)
const paths = (parts, fill) => `  <g fill="${fill}">\n${parts.map(([id, d]) => `    <path id="${id}" d="${d}"/>`).join('\n')}\n  </g>`
const grow = ([x, y, w, h], c) => [x - c, y - c, w + 2 * c, h + 2 * c]
const rect = (b, fill) => `  <rect x="${r3(b[0])}" y="${r3(b[1])}" width="${r3(b[2])}" height="${r3(b[3])}" fill="${fill}"/>\n`
for (const [name, { title, parts, box }] of Object.entries(lockups)) {
  const panel = grow(box, name === 'symbol' ? 40 : CLEAR), note = 'Background included; the margin is the clear space.'
  file(`${name}-dark`, `${title}, dark version`, panel, rect(panel, nero) + paths(parts, ivory), note)
  file(`${name}-light`, `${title}, light version`, panel, rect(panel, ivory) + paths(parts, nero), note)
  file(`${name}-transparent-on-dark`, `${title}, transparent, for dark backgrounds`, box, paths(parts, ivory))
  file(`${name}-transparent-on-light`, `${title}, transparent, for light backgrounds`, box, paths(parts, nero))
  file(`${name}-mono-black`, `${title}, one colour black`, box, paths(parts, '#000000'))
  file(`${name}-mono-white`, `${title}, one colour white`, box, paths(parts, '#FFFFFF'))
}

/* App icon: 1024, square; the stores round the corners. The D is 720 high and stands 6 px right of centre, because its weight is on the left. */
const S = 1024, tile = [0, 0, S, S], D = (k, dx = 0) => [['D', G.size(G.D, k, S / 2 - (G.D_W / 2) * k + dx, S / 2 - 80 * k)]]
const note = 'Full-bleed and square: iOS and Google Play round the corners themselves.'
for (const [name, bg, fg] of [['app-icon', nero, ivory], ['app-icon-light', ivory, nero], ['app-icon-velvet', velvet, ivory]])
  file(name, 'DASTOVIA app icon', tile, rect(tile, bg) + paths(D(4.5, 6), fg), note)
file('app-icon-android-foreground', 'DASTOVIA Android adaptive icon, foreground layer', tile, paths(D(2.8, 4), ivory), 'Background layer: flat #100E0C. The D stays inside the 66 dp safe circle.')
file('app-icon-android-monochrome', 'DASTOVIA Android adaptive icon, monochrome layer', tile, paths(D(2.8, 4), '#FFFFFF'))

/* Favicon, drawn for 16 px: 32-unit tile, 1 px = 2 units. Back, top and foot lie on whole pixels; the cut is at least 2 px wide and keeps the 1 : 3 lean. */
const FAV = P.subtract('M4 4H16A12 12 0 0 1 16 28H4Z', 'M17 8C23.500 12 23.500 21 15 26L14 29L10 29Z')
export { FAV }
const fav = (bg, fg, d = FAV) => `  <rect width="32" height="32" rx="6" fill="${bg}"/>\n` + paths([['D', d]], fg)
file('favicon', 'DASTOVIA', [0, 0, 32, 32], fav(nero, ivory), 'Drawn for 16 px: 1 px = 2 units. Flat back, wide cut.')
file('favicon-light', 'DASTOVIA', [0, 0, 32, 32], fav(ivory, nero))
file('symbol-small', 'DASTOVIA symbol for 16 to 32 px', [0, 0, G.D_W, 160], paths([['D', G.SYMBOL_S]], ivory))
file('symbol-small-on-light', 'DASTOVIA symbol for 16 to 32 px', [0, 0, G.D_W, 160], paths([['D', G.SYMBOL_S]], nero))
/* A strip for the board: wordmark-small at real pixels, 200 to 72 wide. The board shows it at 1 : 1. */
for (const [name, fill] of [['sizes-on-dark', ivory], ['sizes-on-light', nero]]) {
  let x = 0.76; const ds = [200, 160, 120, 96, 72].map((w) => { const k = w / W_S, d = P.transform(G.wordSmall.map(([, q]) => q).join(''), [k, 0, 0, k, x, r3(70 - Math.round(160 * k))]); x += w + 23; return [`w${w}`, d] })
  fs.writeFileSync(path.join(here, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 741.52 100">\n${paths(ds, fill)}\n</svg>\n`)
}
export { lockups }
console.log(fs.readdirSync(OUT).length, 'files in svg/')
