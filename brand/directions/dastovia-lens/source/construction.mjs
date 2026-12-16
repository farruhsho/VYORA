// Draws the construction sheet and the live-text source: node brand/directions/dastovia-lens/source/construction.mjs
// Both contain live text on purpose (they are sources, not logo masters). PNG previews are written next to them.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from './geometry.mjs'
import { withPage } from '../../../tools/lib.mjs'

const here = path.dirname(fileURLToPath(import.meta.url)), { WORD, GLYPH } = G, { nero, ivory } = G.INK, line = '#B3261E', soft = '#B9AE9C'
const font = `<style>@font-face{font-family:"Inter";src:url("../../../fonts/inter/Inter.ttf");font-weight:100 900}@font-face{font-family:"Playfair Display";src:url("../../../fonts/playfairdisplay/PlayfairDisplaySemibold.ttf");font-weight:1 1000}text{font-family:Inter,sans-serif}</style>`
const text = (x, y, s, size = 15, o = {}) => `<text x="${x}" y="${y}" font-size="${size}" fill="${o.fill ?? nero}" text-anchor="${o.at ?? 'start'}" font-weight="${o.w ?? 450}">${s}</text>`
const fill = (d, op = 0.88, c = nero) => `<path d="${d}" fill="${c}" fill-opacity="${op}"/>`
const draw = (d, w = 1, extra = '', c = line) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" ${extra}/>`
const dash = 'stroke-dasharray="4 3"'
const grid = (x0, y0, x1, y1, step) => { let d = ''; for (let x = x0; x <= x1 + .01; x += step) d += `M${x} ${y0}V${y1}`; for (let y = y0; y <= y1 + .01; y += step) d += `M${x0} ${y}H${x1}`; return d }
const dim = (x0, x1, y, label, k) => draw(`M${x0} ${y - 4}V${y + 4}M${x1} ${y - 4}V${y + 4}M${x0} ${y}H${x1}`, 1 / k) + text((x0 + x1) / 2, y + 13 / k + 3, label, 12 / k, { at: 'middle', fill: line })
const group = (x, y, k, body) => `<g transform="translate(${x} ${y}) scale(${k})">${body}</g>`

const W = WORD.width, K = 1.36, at = Object.fromEntries(WORD.letters.map((l) => [l.id, l])), o = at.O.x + 83, shift = 83 - G.LENS_H * 9 / 32
const top = group(60, 190, K, [
  draw(grid(0, -40, W, 200, 10), 0.3, '', soft), draw(grid(0, -40, W, 200, 40), 0.7, '', soft),
  ...WORD.letters.map((l) => fill(l.d)), draw(`M0 0H${W}M0 160H${W}`, 0.9),
  draw(`M44 0H134V160H44Z`, 1.1), draw(G.disc(144, 80, 100), .8, dash), draw(G.disc(34, 80, 100), .8, dash),
  draw(G.disc(o - shift, 80, 83), .8, dash), draw(G.disc(o + shift, 80, 83), .8, dash), draw(`M${o - G.LENS_H * 9 / 32} ${80 - G.LENS_H / 2}h${G.LENS_H * 9 / 16}v${G.LENS_H}h${-G.LENS_H * 9 / 16}Z`, 1.1),
  ...WORD.letters.map((l, i) => dim(l.x, l.x + l.w, i % 2 ? 226 : 208, `${l.id[0]} ${l.w / 10}`, K)),
].join('').replace('<path', `<clipPath id="c"><path d="M0 -46H${W}V250H0Z"/></clipPath><g clip-path="url(#c)"><path`) + '</g>')

const cell = (x, title, lines, art, k = 1.25) => group(x, 630, 1, text(0, 0, title, 20, { w: 650 }) + lines.map((l, i) => text(0, 28 + i * 21, l, 14.5)).join('')) + group(x, 750, k, art)
const A = GLYPH.A[0], V = GLYPH.V[0], S = GLYPH.S[0], D = GLYPH.D[0], O = GLYPH.O[0]
const body = [
  `<rect width="1520" height="1010" fill="${ivory}"/>`,
  text(60, 70, 'DASTOVIA: construction', 30, { w: 650 }), text(60, 100, 'Module 10u. Cap height 16 modules. Letter widths in modules. Round letters overshoot the cap line and the baseline by 3u.', 16),
  top,
  cell(60, '1. The light in the D', ['9 x 16 modules, cap line to baseline.', 'Two arcs, set by a 6-8-10 triangle.', 'The openings are 1 module wide.'],
    draw(grid(0, 0, 180, 160, 10), .35, '', soft) + fill(D) + draw('M44 0H134V160H44Z') + `<path d="M144 80L84 0V80Z" fill="${line}" fill-opacity=".14"/>` + draw('M144 80L84 0V80Z', 1.1) + text(78, 48, '8', 11, { fill: line, at: 'end', w: 600 }) + text(106, 93, '6', 11, { fill: line, at: 'middle', w: 600 }) + text(121, 40, '10', 11, { fill: ivory, w: 600 })),
  cell(420, '2. The lens in the O', ['Three circles, radius 8.3 modules.', 'Where the outer two overlap, the', 'lens is exactly 9:16.'],
    group(50, 0, 1, fill(O) + draw(G.disc(83 - shift, 80, 83), 1, dash) + draw(G.disc(83 + shift, 80, 83), 1, dash) + draw(`M${83 - G.LENS_H * 9 / 32} ${80 - G.LENS_H / 2}h${G.LENS_H * 9 / 16}v${G.LENS_H}h${-G.LENS_H * 9 / 16}Z`))),
  cell(840, '3. The half-turn', ['A is the V turned by 180 degrees, plus one chisel', 'stroke. I turns into itself. Apart from that stroke,', 'V-I-A is the same figure upside down.'],
    fill(V) + fill(G.place(GLYPH.I[0], 153)) + fill(G.place(A, 222)) + draw('M183 72V88M175 80H191', 1.4, '', ivory), .98),
  cell(1290, '4. The S', ['Its own half-turn:', 'two cuts, one from', 'each side.'],
    draw(grid(0, 0, 100, 160, 10), .35, '', soft) + fill(S) + draw('M50 72V88M42 80H58', 1.4, '', ivory)),
].join('\n')
fs.writeFileSync(path.join(here, 'construction-grid.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1520 1010" width="1520" height="1010">\n${font}\n${body}\n</svg>\n`)

/* Live text: the typeface the letters were measured against, the drawn letters, and the tagline as editable Inter. */
fs.writeFileSync(path.join(here, 'dastovia.live.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-40 -100 1330 600" width="1330" height="600" role="img" aria-label="DASTOVIA">
  <!-- Live-text source. Install brand/fonts/inter/Inter.ttf and brand/fonts/playfairdisplay/PlayfairDisplaySemibold.ttf to edit it in a vector editor.
       id="reference": Playfair Display SemiBold (SIL OFL 1.1) at the same cap height, the model for stress and weight. No outline of it is left in the logo.
       id="outlines": the drawn letters. id="tagline": Inter (SIL OFL 1.1), weight 560, tracked to the width of the name. -->
  ${font}
  <rect x="-40" y="-100" width="1330" height="600" fill="${ivory}"/>
  <g id="reference"><text y="90" font-family="Playfair Display" style="font-family:'Playfair Display'" font-size="226" fill="#8A7F70">DASTOVIA</text></g>
  <g id="outlines" transform="translate(0 190)" fill="${nero}">
    ${WORD.letters.map((l) => `<path id="${l.id}" d="${l.d}"/>`).join('\n    ')}
  </g>
  <text id="tagline" x="0" y="424" font-size="38.5" textLength="${W}" lengthAdjust="spacing" fill="${nero}" style="font-family:Inter;font-weight:560">STORIES WITHOUT LIMITS</text>
</svg>
`)
await withPage(async (page) => {
  for (const [f, w, h] of [['construction-grid', 1520, 1010], ['dastovia.live', 1330, 600]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.goto('file:///' + path.join(here, f + '.svg').replace(/\\/g, '/'))
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(here, f + '.png') })
  }
})
console.log('construction-grid.svg, dastovia.live.svg and their PNG previews')
