// Builds every file in svg/ from geometry.mjs. Run from anywhere: node brand/directions/dastovia-lens/source/build.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from './geometry.mjs'
import { clearance, pairs } from './check.mjs'

const here = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(here, '../svg')
fs.rmSync(OUT, { recursive: true, force: true }); fs.mkdirSync(OUT, { recursive: true })
const { P, WORD, WORD_S, GLYPH } = G, { nero, ivory, lamp, velvet } = G.INK
const r = (v) => Math.round(v * 1000) / 1000
const W = WORD.width, D = GLYPH.D[0]

for (const w of [WORD, WORD_S]) for (const [p, c] of pairs(w)) if (c < 8) throw new Error(`${p}: only ${c.toFixed(1)}u apart`)

/* Tagline: Inter outlines made by outline.py (tagline.json), spaced to the exact width of the name. */
const tag = JSON.parse(fs.readFileSync(path.join(here, 'tagline.json'), 'utf8')).glyphs
const tagline = (x0, width, baseline) => {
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
const name = (w, dx = 0) => w.letters.map((l) => [l.id, dx ? G.place(l.d, dx) : l.d])

/* Lockups: parts and box [x, y, w, h]. Clear space is half the cap height (80u). */
const CLEAR = 80, BASE = 160 + 46 + 28
const lockups = {
  symbol: { title: 'DASTOVIA symbol: two stones, one light', parts: [['D', D]], box: [0, 0, G.D_W, 160] },
  wordmark: { title: 'DASTOVIA wordmark', parts: name(WORD), box: [0, -3, W, 166] },
  main: { title: 'DASTOVIA main logo', parts: [...name(WORD), tagline(2, W - 4, BASE)], box: [0, -3, W, BASE + 3] },
  // initial: an epic opens with a large first letter. The symbol is the D of the name, so no letter appears twice.
  horizontal: (() => {
    const k = 1.55, H = 160 * k, d = G.place(D, 0, 0, k), [, ...rest] = WORD.letters, from = rest[0].x
    let x = 240; while (clearance(d, G.place(rest[0].d, x - from)) < 17) x++ // the A keeps 17u from the round of the D
    const end = x + W - from
    return { title: 'DASTOVIA horizontal logo: the symbol as the initial', parts: [['D', d], ...rest.map((l) => [l.id, G.place(l.d, x - from)]), tagline(x + 2, end - x - 4, H)], box: [0, -3, end, H + 3] }
  })(),
  'horizontal-tagline': (() => { const x = W + 52 + 5 + 52, t = stacked(x); return { title: 'DASTOVIA horizontal logo: name, rule, tagline in three lines', parts: [...name(WORD), ['rule', `M${W + 52} 0H${W + 57}V160H${W + 52}Z`], ['tagline', t.d]], box: [0, -3, x + t.w, 166] } })(),
  vertical: (() => { const k = 2.5, top = -(160 * k + 116); return { title: 'DASTOVIA vertical logo', parts: [['symbol', G.place(D, W / 2 - 90 * k, top, k)], ...name(WORD), tagline(2, W - 4, BASE)], box: [0, top, W, BASE - top] } })(),
  'wordmark-small': { title: 'DASTOVIA wordmark for widths of 72 to 160 px', parts: name(WORD_S), box: [0, -3, WORD_S.width, 166], clear: 60 },
}

const file = (name, title, box, body, note = '') => fs.writeFileSync(path.join(OUT, name + '.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map(r).join(' ')}" role="img" aria-label="DASTOVIA">\n  <title>${title}</title>\n${note ? `  <!-- ${note} -->\n` : ''}${body}\n</svg>\n`)
const paths = (parts, fill) => `  <g fill="${fill}">\n${parts.map(([id, d]) => `    <path id="${id}" d="${d}"/>`).join('\n')}\n  </g>`
const grow = ([x, y, w, h], c) => [x - c, y - c, w + 2 * c, h + 2 * c]
const rect = (b, fill) => `  <rect x="${r(b[0])}" y="${r(b[1])}" width="${r(b[2])}" height="${r(b[3])}" fill="${fill}"/>\n`

for (const [n, { title, parts, box, clear = CLEAR }] of Object.entries(lockups)) {
  const panel = grow(box, clear)
  file(`${n}-dark`, `${title}, dark version`, panel, rect(panel, nero) + paths(parts, ivory), 'Background included; the margin is the clear space.')
  file(`${n}-light`, `${title}, light version`, panel, rect(panel, ivory) + paths(parts, nero), 'Background included; the margin is the clear space.')
  file(`${n}-transparent-on-dark`, `${title}, transparent, for dark backgrounds`, box, paths(parts, ivory))
  file(`${n}-transparent-on-light`, `${title}, transparent, for light backgrounds`, box, paths(parts, nero))
  file(`${n}-mono-black`, `${title}, one colour black`, box, paths(parts, '#000000'))
  file(`${n}-mono-white`, `${title}, one colour white`, box, paths(parts, '#FFFFFF'))
}

/* App icon: the D stands free in the tile. It must never touch the edge: cropped by a round mask it turns into an eye. */
const S = 1024, tile = [0, 0, S, S]
const inset = (h) => { const k = h / 160; return G.place(D, S / 2 - 90.5 * k, S / 2 - 80 * k, k) }
for (const [n, bg, fg] of [['app-icon', nero, ivory], ['app-icon-light', ivory, nero], ['app-icon-lamp', lamp, nero], ['app-icon-velvet', velvet, ivory]])
  file(n, 'DASTOVIA app icon', tile, rect(tile, bg) + paths([['D', inset(600)]], fg), 'Full-bleed and square: the stores round the corners themselves.')
/* Android adaptive layers: 108 dp canvas. Every corner of the D lies inside the 66 dp safe circle (radius 313). */
file('app-icon-android-foreground', 'DASTOVIA Android adaptive icon, foreground layer', tile, paths([['D', inset(412)]], ivory), 'Background layer: flat #100E0C.')
file('app-icon-android-monochrome', 'DASTOVIA Android adaptive icon, monochrome layer', tile, paths([['D', inset(412)]], '#FFFFFF'))

/* Favicon: 32-unit tile, drawn for 16 px (1 px = 2 units). Stem 3 px, lens 5 x 9 px, bowl 4 px, all edges on whole pixels. */
const fav = P.subtract('M4 4H16A12 12 0 0 1 16 28H4Z', G.lens(15, 16, 18, 10))
const favicon = (bg, fg) => `  <rect width="32" height="32" rx="6" fill="${bg}"/>\n` + paths([['D', fav]], fg)
file('favicon', 'DASTOVIA', [0, 0, 32, 32], favicon(nero, ivory), 'Optical size for 16 to 32 px: closed lens, straight back, edges on whole pixels.')
file('favicon-light', 'DASTOVIA', [0, 0, 32, 32], favicon(ivory, nero))
/* Symbol for 16 to 32 px without a tile: 14 x 14 px drawing on a 16 px field. */
const small = P.subtract('M2 2H16A14 14 0 0 1 16 30H2Z', G.lens(15, 16, 64 / 3))
for (const [v, c] of [['on-dark', ivory], ['on-light', nero], ['mono-black', '#000000']]) file(`symbol-small-${v}`, 'DASTOVIA symbol for 16 to 32 px', [0, 0, 32, 32], paths([['D', small]], c))

console.log(fs.readdirSync(OUT).length, 'files in svg/')
