// Builds every file in svg/ from geometry.mjs: node brand/directions/dastovia-page/source/build.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from './geometry.mjs'

const here = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(here, '../svg')
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true })
const { P } = G, { nero, ivory, velvet } = G.INK, r = G.r3

const ids = (c) => c.parts.map((p) => [p.id, p.d])
const name = G.compose(G.SET, G.GAPS), small = G.compose(G.SET_SMALL, G.GAPS_SMALL), W = name.width

/* Tagline: Inter outlines (tagline.json), spaced out to a given width. */
const tag = JSON.parse(fs.readFileSync(path.join(here, 'tagline.json'), 'utf8')).glyphs
function tagline(x0, width, baseline, k = 1) {
  const ink = tag.filter((g) => g.d), from = ink[0].bounds[0] * k, extra = (width - (ink.at(-1).bounds[2] * k - from)) / (tag.length - 1)
  return ['tagline', tag.map((g, i) => g.d && P.transform(g.d, [k, 0, 0, k, x0 - from + i * extra, baseline])).filter(Boolean).join('')]
}
/** The tagline as three lines between cap line and baseline. */
function stacked(x, k, track = 6) {
  let w = 0
  const d = [[0, 7], [8, 15], [16, 22]].map(([a, b], j) => { const g = tag.slice(a, b), dx = x - g[0].bounds[0] * k
    w = Math.max(w, g.at(-1).bounds[2] * k + dx - x + (g.length - 1) * track)
    return g.map((q, i) => P.transform(q.d, [k, 0, 0, k, dx + i * track, 160 - (2 - j) * (160 - 28 * k) / 2])).join('') }).join('')
  return { d, w: r(w) }
}
const shift = (parts, dx, dy, k = 1) => parts.map(([id, d]) => [id, k === 1 ? G.move(d, dx, dy) : G.size(d, k, dx, dy)])

/* Lockups: name -> parts and ink box [x, y, w, h]. Clear space: half the cap height, 80u. */
const CLEAR = 80, tagBase = 160 + 54 + 28
const lockups = {
  main: { title: 'DASTOVIA main logo: name and tagline', parts: [...ids(name), tagline(2, W - 4, tagBase)], box: [0, -3, W, tagBase + 3] },
  wordmark: { title: 'DASTOVIA wordmark', parts: ids(name), box: [0, -3, W, 166] },
  'wordmark-small': { title: 'DASTOVIA wordmark, small cut for 72 to 140 px', parts: ids(small), box: [0, -3, small.width, 166] },
  symbol: { title: 'DASTOVIA symbol: the doorway', parts: [['D', G.drawD()]], box: [0, 0, G.D_W, 160] },
  horizontal: (() => { const x = G.TILE + 54, y = 80 - G.TILE / 2; return { title: 'DASTOVIA horizontal logo: tile and name', parts: [...shift([['tile', G.tile()]], 0, y), ...shift(ids(name), x, 0)], box: [0, y, x + W, G.TILE] } })(),
  'horizontal-tagline': (() => { const x = W + 54 + 5 + 54, t = stacked(x, 1.18); return { title: 'DASTOVIA horizontal logo: name, rule, tagline in three lines', parts: [...ids(name), ['rule', `M${W + 54} 0H${W + 59}V160H${W + 54}Z`], ['tagline', t.d]], box: [0, -3, x + t.w, 166] } })(),
  vertical: (() => { const k = 3, top = -(160 * k + 84); return { title: 'DASTOVIA vertical logo: symbol over name and tagline', parts: [['symbol', G.size(G.drawD(), k, W / 2 - 80 * k, top)], ...ids(name), tagline(2, W - 4, tagBase)], box: [0, top, W, tagBase - top] } })(),
}

const file = (f, title, box, body, note = '') => fs.writeFileSync(path.join(OUT, f + '.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map(r).join(' ')}" role="img" aria-label="DASTOVIA">\n  <title>${title}</title>\n${note ? `  <!-- ${note} -->\n` : ''}${body}\n</svg>\n`)
const paths = (parts, fill) => `  <g fill="${fill}">\n${parts.map(([id, d]) => `    <path id="${id}" d="${d}"/>`).join('\n')}\n  </g>`
const grow = ([x, y, w, h], c) => [x - c, y - c, w + 2 * c, h + 2 * c]
const rect = (b, fill) => `  <rect x="${r(b[0])}" y="${r(b[1])}" width="${r(b[2])}" height="${r(b[3])}" fill="${fill}"/>\n`

for (const [f, { title, parts, box }] of Object.entries(lockups)) {
  const panel = grow(box, CLEAR)
  file(`${f}-dark`, `${title}, dark version`, panel, rect(panel, nero) + paths(parts, ivory), 'Background included; the margin is the clear space.')
  file(`${f}-light`, `${title}, light version`, panel, rect(panel, ivory) + paths(parts, nero), 'Background included; the margin is the clear space.')
  file(`${f}-transparent-on-dark`, `${title}, transparent, for dark backgrounds`, box, paths(parts, ivory))
  file(`${f}-transparent-on-light`, `${title}, transparent, for light backgrounds`, box, paths(parts, nero))
  file(`${f}-mono-black`, `${title}, one colour black`, box, paths(parts, '#000000'))
  file(`${f}-mono-white`, `${title}, one colour white`, box, paths(parts, '#FFFFFF'))
}

/* App icon: the D stands on the lower edge of the tile, so the light leaves the icon through the door. */
const S = 1024, tile = [0, 0, S, S], K = 4.7, icon = G.size(G.drawD(G.D_ICON), K, S / 2 - 80.5 * K + 8, S - 160 * K)
const note = 'Full-bleed and square: iOS and Google Play round the corners themselves.'
for (const [f, bg, fg] of [['app-icon', nero, ivory], ['app-icon-light', ivory, nero], ['app-icon-velvet', velvet, ivory]]) file(f, 'DASTOVIA app icon', tile, rect(tile, bg) + paths([['D', icon]], fg), note)
/* Android adaptive layers: 108 dp canvas. Launchers may cut a circle of 66 dp, so here the D is centred inside it. */
const dp = S / 108, ka = (46 * dp) / 161, droid = G.size(G.drawD(G.D_ICON), ka, S / 2 - 78 * ka, S / 2 - 80 * ka)
file('app-icon-android-foreground', 'DASTOVIA Android adaptive icon, foreground layer', tile, paths([['D', droid]], ivory), `Background layer: flat ${nero}.`)
file('app-icon-android-monochrome', 'DASTOVIA Android adaptive icon, monochrome layer', tile, paths([['D', droid]], '#FFFFFF'))
/* Favicon: drawn by hand on a 16 px grid, 1 px = 2 units. */
const fav = (bg, fg) => `  <rect width="32" height="32" rx="6" fill="${bg}"/>\n` + paths([['D', G.D_16]], fg)
const favNote = 'Drawn for 16 px: edges sit on whole pixels, the door is two pixels wide at the floor.'
file('favicon', 'DASTOVIA', [0, 0, 32, 32], fav(nero, ivory), favNote)
file('favicon-light', 'DASTOVIA', [0, 0, 32, 32], fav(ivory, nero), favNote)
file('symbol-small', 'DASTOVIA symbol for 16 to 40 px', [0, 0, 161, 160], paths([['D', G.drawD(G.D_TINY)]], ivory))
file('symbol-small-on-light', 'DASTOVIA symbol for 16 to 40 px, for light backgrounds', [0, 0, 161, 160], paths([['D', G.drawD(G.D_TINY)]], nero))
console.log(fs.readdirSync(OUT).length, 'files in svg/, name', W, 'x 166')
