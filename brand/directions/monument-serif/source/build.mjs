// Builds every file in svg/ from geometry.mjs. Run from anywhere: node brand/directions/monument-serif/source/build.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from './geometry.mjs'

const here = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(here, '../svg')
fs.mkdirSync(OUT, { recursive: true })
const { P, wordmark } = await G.letters()
const { nero, ivory, lamp } = G.INK, velvet = '#5A0F1C'
const r = (v) => Math.round(v * 1000) / 1000

/* Tagline: Inter outlines made by outline.py (tagline.json), spaced out to the exact width of the name. */
const tag = JSON.parse(fs.readFileSync(path.join(here, 'tagline.json'), 'utf8')).glyphs
export function tagline(x0, width, baseline) {
  const ink = tag.filter((g) => g.d), from = ink[0].bounds[0], now = ink.at(-1).bounds[2] - from
  const extra = (width - now) / (tag.length - 1)
  return ['tagline', tag.map((g, i) => g.d && P.transform(g.d, [1, 0, 0, 1, x0 - from + i * extra, baseline])).filter(Boolean).join('')]
}
/** The tagline as three lines between cap line and baseline: each line 32u high, set like the single line. */
function stacked(x) {
  const k = 32 / 22, tight = 11 * k // the single line is spaced for justification; here it is closed up by 11u
  let w = 0
  const d = [[0, 7, 32], [8, 15, 96], [16, 22, 160]].map(([a, b, y]) => {
    const g = tag.slice(a, b), dx = x - g[0].bounds[0] * k
    w = Math.max(w, g.at(-1).bounds[2] * k + dx - x - (g.length - 1) * tight)
    return g.map((q, i) => P.transform(q.d, [k, 0, 0, k, dx - i * tight, y])).join('')
  }).join('')
  return { d, w: r(w) }
}
const shift = (parts, dx, dy, k = 1) => parts.map(([id, d]) => [id, k === 1 ? G.move(d, dx, dy) : G.size(d, k, dx, dy)])

/* Lockups: name -> parts and box [x, y, w, h]. Clear space is half the cap height (80u), the height of half an O. */
const CLEAR = 80, W = G.AT.width
const seal = [['seal', G.seal(P)]]
const tagBase = 160 + 44 + 22
const lockups = {
  wordmark: { title: 'VYORA wordmark', parts: wordmark, box: [0, -3, W, 166] },
  main: { title: 'VYORA main logo', parts: [...wordmark, tagline(2, W - 4, tagBase)], box: [0, -3, W, tagBase + 3] },
  secondary: { title: 'VYORA secondary logo: the seal', parts: seal, box: [0, 0, 180, 320] },
  symbol: { title: 'VYORA symbol: the cut', parts: [['V', G.V]], box: [0, 0, G.V_W, 160] },
  monogram: { title: 'VYORA monogram: first letter, lens, last letter', parts: [['monogram', G.monogram(P)]], box: [0, 0, G.MONO_W, 160] },
  horizontal: (() => { const k = 0.78, w = 180 * k, rule = w + 62, x = rule + 5 + 62; return { title: 'VYORA horizontal logo: seal, rule, name', parts: [...shift(seal, 0, 80 - 160 * k, k), ['rule', `M${r(rule)} -20H${r(rule + 5)}V180H${r(rule)}Z`], ...shift(wordmark, x, 0)], box: [0, 80 - 160 * k, x + W, 320 * k] } })(),
  'horizontal-tagline': (() => { const x = W + 48 + 5 + 48, t = stacked(x); return { title: 'VYORA horizontal logo: name, rule, tagline in three lines', parts: [...wordmark, ['rule', `M${W + 48} 0H${W + 53}V160H${W + 48}Z`], ['tagline', t.d]], box: [0, -3, x + t.w, 166] } })(),
  vertical: (() => { const k = 1.05, top = -(320 * k + 64); return { title: 'VYORA vertical logo', parts: [...shift(seal, G.AT.axis - 90 * k, top, k), ...wordmark, tagline(2, W - 4, tagBase)], box: [0, top, W, tagBase - top] } })(),
}

const file = (name, title, box, body, note = '') => fs.writeFileSync(path.join(OUT, name + '.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map(r).join(' ')}" role="img" aria-label="VYORA">\n  <title>${title}</title>\n${note ? `  <!-- ${note} -->\n` : ''}${body}\n</svg>\n`)
const paths = (parts, fill) => `  <g fill="${fill}">\n${parts.map(([id, d]) => `    <path id="${id}" d="${d}"/>`).join('\n')}\n  </g>`
const grow = ([x, y, w, h], c) => [x - c, y - c, w + 2 * c, h + 2 * c]
const rect = (b, fill) => `  <rect x="${r(b[0])}" y="${r(b[1])}" width="${r(b[2])}" height="${r(b[3])}" fill="${fill}"/>\n`

for (const [name, { title, parts, box }] of Object.entries(lockups)) {
  const panel = grow(box, CLEAR)
  file(`${name}-dark`, `${title}, dark version`, panel, rect(panel, nero) + paths(parts, ivory), 'Background included; the margin is the clear space.')
  file(`${name}-light`, `${title}, light version`, panel, rect(panel, ivory) + paths(parts, nero), 'Background included; the margin is the clear space.')
  file(`${name}-transparent-on-dark`, `${title}, transparent, for dark backgrounds`, box, paths(parts, ivory))
  file(`${name}-transparent-on-light`, `${title}, transparent, for light backgrounds`, box, paths(parts, nero))
  file(`${name}-mono-black`, `${title}, one colour black`, box, paths(parts, '#000000'))
  file(`${name}-mono-white`, `${title}, one colour white`, box, paths(parts, '#FFFFFF'))
}

/* App icon: the V hangs from the top edge and fills the tile. */
const S = 1024, k = S / G.V_W, tile = [0, 0, S, S]
const colossus = (d, kk, y) => G.size(d, kk, S / 2 - (G.V_W / 2) * kk, y)
const note = 'Full-bleed and square: iOS and Google Play round the corners themselves.'
for (const [name, bg, fg] of [['app-icon', nero, ivory], ['app-icon-light', ivory, nero], ['app-icon-velvet', velvet, ivory]])
  file(name, 'VYORA app icon', tile, rect(tile, bg) + paths([['V', colossus(G.V, k, 0)]], fg), note)
/* Android adaptive layers: 108 dp canvas, the middle 72 dp is visible. The V starts 9 dp above that window, so a parallax shift never shows its top edge. */
const dp = S / 108, ka = (72 * dp * 1.13) / G.V_W
file('app-icon-android-foreground', 'VYORA Android adaptive icon, foreground layer', tile, paths([['V', colossus(G.V, ka, 9 * dp)]], ivory), 'Background layer: flat #100E0C.')
file('app-icon-android-monochrome', 'VYORA Android adaptive icon, monochrome layer', tile, paths([['V', colossus(G.V, ka, 9 * dp)]], '#FFFFFF'))
/* Favicon: 32-unit tile, drawn for 16 px (1 px = 2 units). */
const kf = 32 / G.V_W
const fav = (bg, fg) => `  <rect width="32" height="32" rx="6" fill="${bg}"/>\n` + paths([['V', P.intersect(G.size(G.V_SMALL, kf * 1.02, 16 - 85 * kf * 1.02, 0), 'M6 0H26A6 6 0 0 1 32 6V32H0V6A6 6 0 0 1 6 0Z')]], fg)
file('favicon', 'VYORA', [0, 0, 32, 32], fav(nero, ivory), 'Optical size for 16 to 48 px: wide cut, no hairline.')
file('favicon-light', 'VYORA', [0, 0, 32, 32], fav(ivory, nero))
file('symbol-small', 'VYORA symbol for 16 to 32 px', [0, 0, G.V_W, 160], paths([['V', G.V_SMALL]], ivory))

export { lockups, file }
console.log(fs.readdirSync(OUT).length, 'files in svg/')
