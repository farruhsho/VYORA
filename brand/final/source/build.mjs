// Builds every file in brand/final/svg/ from geometry.mjs. node brand/final/source/build.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from './geometry.mjs'
import { CYR_WORD } from './cyrillic.mjs'
import { pairs } from './check.mjs'

const here = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(here, '../svg')
fs.rmSync(OUT, { recursive: true, force: true })
const { P, WORD, WORD_S } = G, { nero, ivory, lamp, velvet } = G.INK
const r = (v) => Math.round(v * 1000) / 1000
const W = WORD.width, D = G.GLYPH.D[0]
for (const [n, w] of [['main', WORD], ['small', WORD_S], ['cyrillic', CYR_WORD]]) for (const [p, c] of pairs(w)) if (c < 8) throw new Error(`${n} ${p}: only ${c.toFixed(1)}u apart`)

/* Tagline: Inter outlines made by outline.py (tagline.json), spaced to the exact width of the name. */
const tag = JSON.parse(fs.readFileSync(path.join(here, 'tagline.json'), 'utf8')).glyphs
export const tagline = (x0, width, baseline) => {
  const ink = tag.filter((g) => g.d), from = ink[0].bounds[0], extra = (width - (ink.at(-1).bounds[2] - from)) / (tag.length - 1)
  return ['tagline', tag.map((g, i) => g.d && G.place(g.d, x0 - from + i * extra, baseline)).filter(Boolean).join('')]
}
/** The tagline as three lines between cap line and baseline. */
const stacked = (x) => {
  const k = 33 / 28, tight = 13 * k
  let w = 0
  const d = [[0, 7, 33], [8, 15, 96.5], [16, 22, 160]].map(([a, b, y]) => {
    const g = tag.slice(a, b), dx = x - g[0].bounds[0] * k
    w = Math.max(w, g.at(-1).bounds[2] * k + dx - x - (g.length - 1) * tight)
    return g.map((q, i) => G.place(q.d, dx - i * tight, y, k)).join('')
  }).join('')
  return { d, w: r(w) }
}
const name = (w) => w.letters.map((l) => [l.id, l.d])

/* Lockups: parts and box [x, y, w, h]. Clear space is half the cap height (80u) unless stated. */
const CLEAR = 80, BASE = 160 + 46 + 28
export const lockups = {
  main: { title: 'DASTOVIA main logo', parts: [...name(WORD), tagline(1, W - 2, BASE)], box: [0, -3, W, BASE + 4] },
  wordmark: { title: 'DASTOVIA wordmark', parts: name(WORD), box: [0, -3, W, 166] },
  'wordmark-small': { title: 'DASTOVIA wordmark for widths of 72 to 160 px', parts: name(WORD_S), box: [0, -3, WORD_S.width, 166], clear: 60 },
  symbol: { title: 'DASTOVIA symbol: the cut D', parts: [['D', D]], box: [0, 0, G.D_W, 160], clear: 40 },
  monogram: { title: 'DASTOVIA monogram: first and last letter', parts: G.monogram, box: [0, 0, G.MONO_W, 160] },
  secondary: { title: 'DASTOVIA secondary logo: the slab', parts: [['slab', G.slab]], box: [0, 0, G.SLAB.w, G.SLAB.h], clear: 18 },
  horizontal: (() => { const x = W + 52 + 5 + 52, t = stacked(x); return { title: 'DASTOVIA horizontal logo: name, rule, tagline', parts: [...name(WORD), ['rule', `M${W + 52} 0L${W + 57} 0L${W + 57} 160L${W + 52} 160Z`], ['tagline', t.d]], box: [0, -3, x + t.w, 166] } })(),
  vertical: (() => { const k = 2.4, top = -(160 * k + 112); return { title: 'DASTOVIA vertical logo', parts: [['symbol', G.place(D, W / 2 - 79 * k, top, k)], ...name(WORD), tagline(1, W - 2, BASE)], box: [0, top, W, BASE + 1 - top] } })(),
  initial: { title: 'DASTOVIA with a large initial: posters and title cards only', parts: name(G.INITIAL), box: [0, -3, G.INITIAL.width, G.INITIAL.h + 3] },
  'wordmark-cyrillic': { title: 'ДАСТОВИЯ: Cyrillic companion wordmark', label: 'ДАСТОВИЯ', parts: name(CYR_WORD), box: [0, -3, CYR_WORD.width, 191] },
}

const file = (n, title, box, body, note = '', label = 'DASTOVIA') => { const f = path.join(OUT, n + '.svg'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f,
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map(r).join(' ')}" role="img" aria-label="${label}">\n  <title>${title}</title>\n${note ? `  <!-- ${note} -->\n` : ''}${body}\n</svg>\n`) }
const paths = (parts, fill) => `  <g fill="${fill}">\n${parts.map(([id, d]) => `    <path id="${id}" d="${d}"/>`).join('\n')}\n  </g>`
const grow = ([x, y, w, h], c) => [x - c, y - c, w + 2 * c, h + 2 * c]
const rect = (b, fill) => `  <rect x="${r(b[0])}" y="${r(b[1])}" width="${r(b[2])}" height="${r(b[3])}" fill="${fill}"/>\n`

for (const [n, { title, label, parts, box, clear = CLEAR }] of Object.entries(lockups)) {
  const panel = grow(box, clear), note = 'Background included; the margin is the clear space.'
  file(`${n}/${n}-dark`, `${title}, dark version`, panel, rect(panel, nero) + paths(parts, ivory), note, label)
  file(`${n}/${n}-light`, `${title}, light version`, panel, rect(panel, ivory) + paths(parts, nero), note, label)
  file(`${n}/${n}-transparent-on-dark`, `${title}, transparent, for dark backgrounds`, box, paths(parts, ivory), '', label)
  file(`${n}/${n}-transparent-on-light`, `${title}, transparent, for light backgrounds`, box, paths(parts, nero), '', label)
  file(`${n}/${n}-mono-black`, `${title}, one colour black`, box, paths(parts, '#000000'), '', label)
  file(`${n}/${n}-mono-white`, `${title}, one colour white`, box, paths(parts, '#FFFFFF'), '', label)
}

/* App icon: full-bleed square; the stores round the corners. D is 66% of the tile height, moved 2u right because its back is heavier than its front. */
const S = 1024, tile = [0, 0, S, S], FULL = 'Full-bleed and square: the stores round the corners themselves.'
const inset = (share, dx, cx = G.D_W / 2) => { const k = (S * share) / 160; return G.place(D, S / 2 - (cx - dx) * k, S / 2 - 80 * k, k) }
/** Centre of the smallest circle around the D: 61.2u from its back. */
const ROUND = 61.247
for (const [n, bg, fg] of [['app-icon', lamp, nero], ['app-icon-nero', nero, ivory], ['app-icon-travertine', ivory, nero], ['app-icon-velvet', velvet, ivory]])
  file(`app-icon/${n}`, 'DASTOVIA app icon', tile, rect(tile, bg) + paths([['D', inset(.66, 2)]], fg), FULL)
/* Android adaptive layers: 108 dp canvas. Everything inside the 66 dp circle (radius 313) is never masked. */
const safe = (fill) => paths([['D', inset(.47, 0, ROUND + 8)]], fill)
file('app-icon/android-background', 'DASTOVIA Android adaptive icon, background layer', tile, rect(tile, lamp).trimEnd())
file('app-icon/android-foreground', 'DASTOVIA Android adaptive icon, foreground layer', tile, safe(nero), 'Background layer: flat #F59E1F.')
file('app-icon/android-monochrome', 'DASTOVIA Android adaptive icon, monochrome layer', tile, safe('#FFFFFF'))
file('app-icon/ios-dark', 'DASTOVIA iOS icon, dark appearance', tile, rect(tile, nero) + paths([['D', inset(.66, 2)]], ivory), FULL)
file('app-icon/ios-tinted', 'DASTOVIA iOS icon, tinted appearance (greyscale)', tile, rect(tile, '#000000') + paths([['D', inset(.66, 2)]], '#FFFFFF'), 'iOS colours the light parts itself.')

/* Avatars: every network cuts a circle. The D is 60% of the height and sits between its box centre and its circle centre. */
for (const [n, bg, fg] of [['avatar', lamp, nero], ['avatar-nero', nero, ivory], ['avatar-velvet', velvet, ivory]])
  file(`avatar/${n}`, 'DASTOVIA avatar', tile, rect(tile, bg) + paths([['D', inset(.6, 0, 70)]], fg), 'Safe in a circle.')

/* Favicons, one drawing per size, in whole pixels. favicon.svg is the 32 px drawing. */
for (const [n, o] of Object.entries(G.TILE_PX)) file(`favicon/favicon-${n}`, 'DASTOVIA', [0, 0, +n, +n], `  <rect width="${n}" height="${n}" rx="${r(n * .1875)}" fill="${lamp}"/>\n` + paths([['D', G.pixelD(o)]], nero), `Drawn for ${n} px. Use it at this size only.`)
fs.copyFileSync(path.join(OUT, 'favicon/favicon-32.svg'), path.join(OUT, 'favicon/favicon.svg'))
for (const [n, o] of Object.entries(G.FREE_PX)) for (const [v, c] of [['on-dark', ivory], ['on-light', nero]]) file(`favicon/symbol-${n}-${v}`, 'DASTOVIA symbol', [0, 0, +n, +n], paths([['D', G.pixelD(o)]], c), `Drawn for ${n} px, without a tile.`)

console.log(Object.keys(lockups).length, 'logos x 6 versions;', fs.readdirSync(OUT, { recursive: true }).filter((f) => f.endsWith('.svg')).length, 'SVG files')
