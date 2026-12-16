// Builds every master in ../svg from one construction. Run from the repository root:
//   node brand/directions/vertical-cut/source/build.mjs
// All versions share these numbers; change them here and nowhere else.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pathops } from '../../../tools/pathops.mjs'
import { H, letters, loadFont } from './wordmark.mjs'

const here = path.dirname(fileURLToPath(import.meta.url)), SVG = path.join(here, '../svg')
const P = await pathops()
const n = (v) => +v.toFixed(3)

// ---- colour (packages/design-tokens) ----
export const C = { ink: '#0A0C10', paper: '#F4F5F8', lumen: '#F59E1F', lumenDeep: '#AD6505', black: '#000000', white: '#FFFFFF' }
const THEMES = {
  dark: { frame: C.paper, cut: C.lumen, note: 'for dark backgrounds' },
  light: { frame: C.ink, cut: C.lumenDeep, note: 'for light backgrounds' },
  'mono-white': { frame: C.white, cut: C.white, note: 'one colour, white' },
  'mono-black': { frame: C.black, cut: C.black, note: 'one colour, black' },
}

// ---- the symbol: two 9 x 16 frames side by side, unit u ----
export const FRAME = 'M0 0H9V16Z' //                         the first frame, halved on its diagonal
export const CUT = 'M15.75 0H18L10.125 14V10Z' //            the diagonal of the second frame: a quarter frame wide, stopping one eighth short
// drawn for 16 to 24 px on a 16 x 16 tile: upright edge on a pixel line, wider seam, heavier cut
const SMALL_FRAME = 'M1 2H8V14.444Z', SMALL_CUT = 'M12.45 2H15L9.5 11.778V7.244Z'
// ---- the monogram: frame, cut, frame (V and A on one shared cut), three frames wide ----
const MONO = ['M0 0H9V16Z', 'M16.875 0V4L10.125 16V12Z', 'M18 0V16H27Z']

const place = (d, s, x, y) => P.transform(d, [s, 0, 0, s, x, y])
const symbol = (s, x, y) => [['frame', place(FRAME, s, x, y)], ['cut', place(CUT, s, x, y)]]

// ---- letters ----
const LEAN = 9 / 16
const word = letters(P, loadFont(path.join(here, 'outlines/playfair-vyora.json')), {
  lean: LEAN, heavy: 31, hair: 10, seam: 6, grow: 3.3, stem: 26, yWidth: 94, gaps: [18, 22, 36, 17],
})
const shift = (parts, dx, dy = 0, s = 1) => parts.map(([k, d]) => [k, P.transform(d, [s, 0, 0, s, dx, dy])])
const wordParts = Object.entries(word.glyphs).flatMap(([, g]) => g.parts.map((d) => ['frame', d]))
// the logotype: the symbol, at cap height, is the V
const U = H / 16, { V, ...rest } = word.glyphs, GAP_V = 20
const logoParts = [...symbol(U, 0, -H), ...shift(Object.values(rest).flatMap((g) => g.parts.map((d) => ['frame', d])), 18 * U + GAP_V - rest.Y.x)]
const LOGO_W = n(word.width - rest.Y.x + 18 * U + GAP_V)
// the line
const tag = loadFont(path.join(here, 'outlines/inter-tagline.json')).filter((g) => g.d)
const tagParts = (x, y, w) => {
  const x0 = tag[0].bounds[0], s = w / (tag.at(-1).bounds[2] - x0)
  return { cap: 100 * s, parts: tag.map((g) => ['frame', P.transform(g.d, [s, 0, 0, s, x - x0 * s, y])]) }
}

// ---- writing ----
const OVER = 1.6 // the round O stands this much above and below
const merged = (parts) => parts.reduce((m, [k, d]) => { const last = m.at(-1); last?.[0] === k && !k.startsWith('!') ? (last[1] += d) : m.push([k, d]); return m }, [])
const doc = (box, title, body, size = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box.map(n).join(' ')}"${size} role="img" aria-label="${title}">\n${body}\n</svg>\n`
const made = []
function write(name, text) { fs.mkdirSync(SVG, { recursive: true }); fs.writeFileSync(path.join(SVG, name), text); made.push(name) }
function set(name, box, parts, what) {
  for (const [theme, t] of Object.entries(THEMES)) {
    write(`${name}-${theme}.svg`, doc(box, 'VYORA', `  <!-- ${what}. Direction "The Vertical Cut". ${t.note}; background transparent. Built by source/build.mjs -->\n` +
      merged(parts).map(([k, d]) => `  <path${k === 'cut' ? ' id="cut"' : ''} fill="${k === 'cut' ? t.cut : t.frame}" d="${d}"/>`).join('\n')))
  }
}

set('symbol', [0, 0, 180, 160], symbol(10, 0, 0), 'Symbol: half a 9:16 frame and the cut')
set('wordmark', [0, -H - OVER, word.width, H + 2 * OVER], wordParts, 'Wordmark')
set('main', [0, -H - OVER, LOGO_W, H + 2 * OVER], logoParts, 'Main logo: the symbol is the V of the name')
set('monogram', [0, 0, 270, 160], MONO.map((d, i) => [i === 1 ? 'cut' : 'frame', place(d, 10, 0, 0)]), 'Monogram: V and A, the first and last letters, on one shared cut')
const TAG_X = 18 * U + GAP_V, TAG_Y = 30 //               the line starts under the Y and ends under the A; the foot of the V keeps its column free
{ // secondary: the logotype with the line
  const t = tagParts(TAG_X, 0, LOGO_W - TAG_X), y = TAG_Y + t.cap
  set('secondary', [0, -H - OVER, LOGO_W, H + OVER + y + 1], [...logoParts, ...tagParts(TAG_X, y, LOGO_W - TAG_X).parts], 'Secondary logo: the logotype with the line "Stories Without Limits"')
}
{ // horizontal: the symbol stands free, half as tall again as the capitals, centred on them
  const u = 10, h = 16 * u, w = 18 * u, gap = 5.5 * u, top = -H / 2 - h / 2
  set('horizontal', [0, top, w + gap + word.width, h], [...symbol(u, 0, top), ...shift(wordParts, w + gap)], 'Horizontal logo: symbol and wordmark in one line')
}
{ // vertical: symbol above the wordmark; its upright edge stands on the axis of the name
  const u = 17, h = 16 * u, w = word.width, gap = 70
  set('vertical', [0, 0, w, h + gap + H + OVER], [...symbol(u, w / 2 - 9 * u, 0), ...shift(wordParts, 0, h + gap + H)], 'Vertical logo: symbol above the wordmark')
}

// ---- icons: flat colour, no gradient ----
{
  const icon = (bg, a, b, note) => {
    const s = 36, x = 512 - 9 * s, y = 288 //                mark 648 px wide; optically centred (the box would sit 64 px higher)
    return doc([0, 0, 1024, 1024], 'VYORA', `  <!-- App icon for stores, iOS and web: full bleed and square, the systems cut the corners. ${note} Built by source/build.mjs -->\n  <path id="tile" fill="${bg}" d="M0 0H1024V1024H0Z"/>\n  <path fill="${a}" d="${place(FRAME, s, x, y)}"/>\n  <path id="cut" fill="${b}" d="${place(CUT, s, x, y)}"/>`, ' width="1024" height="1024"')
  }
  write('app-icon.svg', icon(C.ink, C.paper, C.lumen, 'Ink 950 tile.'))
  write('app-icon-amber.svg', icon(C.lumen, C.ink, C.ink, 'Alternative on Lumen 500.'))
  const R = (9 ** 2 + 16 ** 2) / 32 //                       circle through the three outer corners of the symbol; its centre is (9, 16 - R)
  const s = (313 * 0.97) / R, x = 512 - 9 * s, y = 512 - (16 - R) * s // inside the Android safe circle, radius 313 of 1024
  const layer = (a, b, note) => doc([0, 0, 1024, 1024], 'VYORA', `  <!-- ${note} Every corner is inside the Android safe circle. Built by source/build.mjs -->\n  <path fill="${a}" d="${place(FRAME, s, x, y)}"/>\n  <path id="cut" fill="${b}" d="${place(CUT, s, x, y)}"/>`, ' width="1024" height="1024"')
  write('app-icon-android-foreground.svg', layer(C.paper, C.lumen, 'Android adaptive icon, foreground layer (background: flat #0A0C10).'))
  write('app-icon-android-mono.svg', layer(C.white, C.white, 'Android themed icon and iOS tinted icon, one-colour layer.'))
}
write('favicon.svg', doc([0, 0, 16, 16], 'VYORA', `  <!-- Favicon, drawn for 16 px: upright edge and top edge on pixel lines, seam 1.5 px, heavier cut -->\n  <path fill="${C.ink}" d="M3.5 0H12.5A3.5 3.5 0 0 1 16 3.5V12.5A3.5 3.5 0 0 1 12.5 16H3.5A3.5 3.5 0 0 1 0 12.5V3.5A3.5 3.5 0 0 1 3.5 0Z"/>\n  <path fill="${C.paper}" d="${SMALL_FRAME}"/>\n  <path id="cut" fill="${C.lumen}" d="${SMALL_CUT}"/>`))
for (const [theme, t] of Object.entries(THEMES)) write(`symbol-small-${theme}.svg`, doc([1, 2, 14, 12.444], 'VYORA', `  <!-- Symbol for 16 to 24 px: wider seam, heavier cut. ${t.note}; background transparent -->\n  <path fill="${t.frame}" d="${SMALL_FRAME}"/>\n  <path id="cut" fill="${t.cut}" d="${SMALL_CUT}"/>`))

// ---- shared with the motion pages and the construction sheet ----
fs.writeFileSync(path.join(here, 'construction.json'), JSON.stringify({ cap: H, logoWidth: LOGO_W, wordWidth: word.width, over: OVER, gapV: GAP_V, symbolUnit: U, frame: FRAME, cut: CUT, monogram: MONO,
  letters: Object.fromEntries(Object.entries(rest).map(([k, g]) => [k, g.parts.map((d) => P.transform(d, [1, 0, 0, 1, 18 * U + GAP_V - rest.Y.x, 0]))])),
  wordmark: Object.fromEntries(Object.entries(word.glyphs).map(([k, g]) => [k, { x: n(g.x), width: g.width, parts: g.parts }])),
  tagline: tagParts(TAG_X, TAG_Y + tagParts(TAG_X, 0, LOGO_W - TAG_X).cap, LOGO_W - TAG_X).parts.map(([, d]) => d) }, null, 1))
console.log(made.length + ' masters in svg/:', made.join(' '))
