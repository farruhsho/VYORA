// Builds every master in ../svg from one construction (mark.mjs + letters.mjs). Run from the repo root:
//   node brand/directions/open-aperture/source/build.mjs
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { pathops } from '../../../tools/pathops.mjs'
import { letters, word, RING } from './letters.mjs'
import { FOCUS, FULL, OPENING_HEIGHT, SMALL, lens, light, num, place } from './mark.mjs'

const here = (p) => fileURLToPath(new URL(p, import.meta.url))
const P = await pathops()
export const C = { ink: '#0A0C10', steel: '#2F3542', tungsten: '#FFBF7A', daylight: '#FFEFE5', white: '#FFFFFF', black: '#000000' }
// one colour logic: the lens is dark, the light is tungsten. In one colour the openings are real holes.
const THEME = {
  dark: { text: C.daylight, lens: C.steel, light: C.tungsten, for: 'dark backgrounds' },
  light: { text: C.ink, lens: C.ink, light: C.tungsten, for: 'light backgrounds' },
  white: { text: C.white, lens: C.white, for: 'one colour, dark backgrounds' },
  black: { text: C.black, lens: C.black, for: 'one colour, light backgrounds' },
}
const written = []
function save(name, title, box, body, note) {
  const [x, y, w, h] = box.map(num)
  fs.writeFileSync(here(`../svg/${name}.svg`), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${title}">
  <!-- ${note} Built by source/build.mjs: change the construction there, not here. -->
${body.map(([id, fill, d]) => `  <path id="${id}" fill="${fill}" d="${d}"/>`).join('\n')}
</svg>
`)
  written.push(name)
}
const mark = (t, cx, cy, R, cuts = FULL) => [...(t.light ? [['light', t.light, light(cx, cy, R, cuts, 0.5)]] : []), ['lens', t.lens, lens(cx, cy, R, cuts)]]
const W = word(5.6), SOLID = word(0)
const name = (t, x, y, s = 1, w = W, skip = '') => w.parts.filter((p) => p.char !== skip).map((p) => [`letter-${p.char}`, t.text, place(p.d, x + p.x * s, y, s)])
// brand line: three words, outlined Inter 500
const glyphs = JSON.parse(fs.readFileSync(here('./line.json'), 'utf8')).glyphs
const lineWord = (i, x, y, cap) => { // i-th word of the line, left aligned at x on baseline y
  const ws = glyphs.reduce((a, g) => (g.char === ' ' ? a.push([]) : a.at(-1).push(g), a), [[]])[i], x0 = ws[0].bounds[0], s = cap / 100
  return { d: ws.map((g) => place(quad(g.d), x - x0 * s, y, s)).join(''), w: (ws.at(-1).bounds[2] - x0) * s }
}
const quad = (d) => { let x = 0, y = 0; return d.replace(/([A-Z])([^A-Z]*)/g, (_, c, a) => { const n = (a.match(/-?[\d.]+/g) ?? []).map(Number); if (c === 'H') { x = n[0]; return `L${x} ${y}` } if (c === 'V') { y = n[0]; return `L${x} ${y}` } if (n.length) [x, y] = n.slice(-2); return c + a }) }

const R1 = 100 / OPENING_HEIGHT // main lockup: the V opening is exactly as tall as the letters
const mono = (() => { // V and Y: the V's right stroke stops one bridge before the Y's left arm, the same cut as inside the letters
  const L = letters(5.6), dx = 84, parts = (d) => d.split('Z').filter(Boolean).map((x) => x + 'Z')
  const [blade, stroke] = parts(L.V.d), y = place(L.Y.d, dx, 0)
  const [[x0, y0], [x1, y1]] = [...y.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].filter((_, i) => i === 0 || i === 5).map((m) => [+m[1], +m[2]]) // left edge of the arm
  const k = (x1 - x0) / (y1 - y0), gap = 5.6 * Math.hypot(1, k), at = (yy) => num(x0 - gap + k * (yy - y0))
  return { d: blade + P.subtract(stroke, `M${at(-140)} -140L${at(20)} 20L400 20L400 -140Z`) + y, w: dx + L.Y.w }
})()

for (const [v, t] of Object.entries(THEME)) {
  const n = `For ${t.for}.`
  save(`symbol-${v}`, 'VYORA symbol', [-100, -100, 200, 200], mark(t, 0, 0, 100), n)
  save(`symbol-small-${v}`, 'VYORA symbol', [-100, -100, 200, 200], mark(t, 0, 0, 100, SMALL), `${n} For 17 to 32 px: one ray, wider openings.`)
  save(`wordmark-${v}`, 'VYORA', [0, -101.2, W.width, 102.4], name(t, 0, 0), n)
  save(`wordmark-small-${v}`, 'VYORA', [0, -101.2, SOLID.width, 102.4], name(t, 0, 0, 1, SOLID), `${n} For cap heights under 20 px: no bridges.`)
  save(`monogram-${v}`, 'VY', [0, -100, mono.w, 100], [['monogram', t.text, mono.d]], n)
  { // main: symbol and name on one line
    const x = 2 * R1 + 44, cy = -(1 - FOCUS) * R1
    save(`logo-main-${v}`, 'VYORA', [0, cy - R1, x + W.width, 2 * R1], [...mark(t, R1, cy, R1), ...name(t, x, 0)], n)
    save(`logo-main-small-${v}`, 'VYORA', [0, cy - R1, x + SOLID.width, 2 * R1], [...mark(t, R1, cy, R1, SMALL), ...name(t, x, 0, 1, SOLID)], `${n} For 90 to 150 px wide: one ray, no bridges.`)
    // horizontal: plus the brand line in three rows that fill the cap height
    const X = x + W.width + 40, k = (W.parts[0].d.match(/L([\d.]+) -100L([\d.]+) 0/) ?? []).slice(1).map(Number), slant = (k[1] - k[0])
    const rule = `M${num(X)} -100L${num(X + 4)} -100L${num(X + 4 + slant)} 0L${num(X + slant)} 0Z`
    const rows = [0, 1, 2].map((i) => lineWord(i, X + slant + 32, -78 + i * 39, 22))
    save(`horizontal-${v}`, 'VYORA. Stories Without Limits', [0, cy - R1, X + slant + 32 + Math.max(...rows.map((r) => r.w)), 2 * R1],
      [...mark(t, R1, cy, R1), ...name(t, x, 0), ['rule', t.light ?? t.text, rule], ...rows.map((r, i) => [`line-${i + 1}`, t.text, r.d])], n)
  }
  { // vertical: the lens stands on the axis of the O
    const R = 2.2 * R1, cy = -100 - 50 - R
    save(`vertical-${v}`, 'VYORA', [0, cy - R, W.width, 2 * R + 151.2], [...mark(t, W.centreO, cy, R), ...name(t, 0, 0)], n)
  }
  // secondary, the title card: the lens is the O
  save(`logo-secondary-${v}`, 'VYORA', [0, -50 - RING, W.width, 2 * RING], [...name(t, 0, 0, 1, W, 'O'), ...mark(v === 'dark' ? { lens: C.tungsten } : v === 'light' ? { lens: C.ink, light: C.tungsten } : t, W.centreO, -50, RING)], n)
}
{ // app icon: the ink lens on lamp light, full bleed; favicon drawn for 16 px
  const bg = 'M0 0L1024 0L1024 1024L0 1024Z'
  save('app-icon', 'VYORA', [0, 0, 1024, 1024], [['ground', C.tungsten, bg], ['lens', C.ink, lens(512, 512, 380)]], 'Full-bleed master, 1024 px. The stores round the corners.')
  save('app-icon-dark', 'VYORA', [0, 0, 1024, 1024], [['ground', C.ink, bg], ...mark({ lens: C.steel, light: C.tungsten }, 512, 512, 380)], 'Alternative master for dark mode and tinted icons.')
const tiny = [[-4.9, 4.9, 0], [10, 13.2, 0.36]]
  save('favicon', 'VYORA', [0, 0, 16, 16], [['ground', C.tungsten, 'M3.5 0L12.5 0A3.5 3.5 0 0 1 16 3.5L16 12.5A3.5 3.5 0 0 1 12.5 16L3.5 16A3.5 3.5 0 0 1 0 12.5L0 3.5A3.5 3.5 0 0 1 3.5 0Z'], ['lens', C.ink, lens(8, 8, 7, tiny)]], 'Drawn for 16 px: the app icon with a wider V and one ray.')
}
console.log(`${written.length} masters in svg/`)
