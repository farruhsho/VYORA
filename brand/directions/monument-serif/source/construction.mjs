// Draws the construction sheet and the live-text source: node brand/directions/monument-serif/source/construction.mjs
// Both contain live text on purpose (they are sources, not logo masters). PNG previews are written next to them.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from './geometry.mjs'
import { withPage } from '../../../tools/lib.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const { P, wordmark, A } = await G.letters()
const { nero, ivory } = G.INK, line = '#B3261E', soft = '#B9AE9C'
const font = `<style>@font-face{font-family:"Inter";src:url("../../../fonts/inter/Inter.ttf");font-weight:100 900}@font-face{font-family:"Playfair Display";src:url("../../../fonts/playfairdisplay/PlayfairDisplaySemibold.ttf");font-weight:1 1000}text{font-family:Inter,sans-serif}</style>`
const text = (x, y, s, size = 15, o = {}) => `<text x="${x}" y="${y}" font-size="${size}" fill="${o.fill ?? nero}" text-anchor="${o.at ?? 'start'}" font-weight="${o.w ?? 450}">${s}</text>`
const fill = (d, op = 1, c = nero) => `<path d="${d}" fill="${c}" fill-opacity="${op}"/>`
const draw = (d, c = line, w = 1, extra = '') => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" ${extra}/>`
const grid = (x0, y0, x1, y1, step) => { let d = ''; for (let x = x0; x <= x1 + .01; x += step) d += `M${x} ${y0}V${y1}`; for (let y = y0; y <= y1 + .01; y += step) d += `M${x0} ${y}H${x1}`; return d }
const dim = (x0, x1, y, label, k) => draw(`M${x0} ${y - 4}V${y + 4}M${x1} ${y - 4}V${y + 4}M${x0} ${y}H${x1}`, line, 1 / k) + text((x0 + x1) / 2, y + 13 / k + 3, label, 12 / k, { at: 'middle', fill: line })
const group = (x, y, k, body) => `<g transform="translate(${x} ${y}) scale(${k})">${body}</g>`

const W = G.AT.width, K = 1.62, o = G.AT.O + 83, L = G.LENS
const names = { V: [0, 170], Y: [G.AT.Y, G.AT.Y + G.Y_W], O: [G.AT.O, G.AT.O + 166], R: [G.AT.R, G.AT.R + 166], A: [G.AT.A, W] }
const top = group(110, 190, K, [
  draw(grid(-40, -40, W + 47, 200, 10), soft, 0.3), draw(grid(-40, -40, W + 47, 200, 40), soft, 0.7),
  ...wordmark.map(([, d]) => fill(d, 0.88)),
  draw(`M-40 0H${W + 47}M-40 160H${W + 47}`, line, 0.9),
  draw(G.circle(o, 80, 83)), draw(G.circle(o - L.shift, 80, 83), line, .9, 'stroke-dasharray="4 3"'), draw(G.circle(o + L.shift, 80, 83), line, .9, 'stroke-dasharray="4 3"'),
  draw(`M${o - L.w / 2} ${80 - L.h / 2}h${L.w}v${L.h}h${-L.w}Z`),
  ...Object.entries(names).map(([n, [a, b]], i) => dim(a, b, i % 2 ? 224 : 208, `${n} ${(b - a) / 10}`, K)),
].join(''))

const cell = (x, title, lines, art) => group(x, 660, 1, text(0, 0, title, 20, { w: 650 }) + lines.map((l, i) => text(0, 28 + i * 21, l, 14.5)).join('')) + group(x, 780, 1.25, art)
const lensV = G.lens(90, 160, 320)
const body = [
  `<rect width="1520" height="1080" fill="${ivory}"/>`,
  text(110, 70, 'VYORA: construction', 30, { w: 650 }), text(110, 100, 'Module 10u. Cap height 16 modules. Letter widths in modules. O overshoots the cap line and baseline by 3u.', 16),
  top,
  cell(110, '1. The cut', ['Two mirrored arcs meet in a 6u tip.', 'One off-centre cut (red) splits the', 'block into a heavy and a light stroke.'],
    draw(grid(0, 0, 170, 160, 10), soft, .35) + fill(G.V, .88) + fill(G.beam, .9, line)),
  cell(450, '2. The lens', ['Three circles, radius 8.3 modules.', 'Where the outer two overlap, the', 'counter is exactly 9:16.'],
    group(66, 0, 1, fill(G.O, .88) + draw(G.circle(83 - L.shift, 80, 83), line, 1, 'stroke-dasharray="4 3"') + draw(G.circle(83 + L.shift, 80, 83), line, 1, 'stroke-dasharray="4 3"') + draw(`M${83 - L.w / 2} ${80 - L.h / 2}h${L.w}v${L.h}h${-L.w}Z`))),
  cell(880, '3. The half-turn', ['A is the V turned 180 degrees, plus', 'one chisel stroke. Moved 8.5 modules,', 'the pair closes into the monogram.'],
    fill(G.V, .3) + fill(G.move(G.halfTurn(G.V, 170), 85), .88) + draw(G.V, line) + draw('M127.5 72V88M119.5 80H135.5', ivory, 1.4)),
  cell(1260, '4. The seal', ['The lens, solid, 9:16, with', 'the V cut in at 85 percent.', ''],
    group(0, 0, .62, draw('M0 0H180V320H0Z') + fill(G.seal(P), .88) + draw(lensV))),
].join('\n')
const sheet = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1520 1080" width="1520" height="1080">\n${font}\n${body}\n</svg>\n`
fs.writeFileSync(path.join(here, 'construction-grid.svg'), sheet)

/* Live text: what the name looked like before it was redrawn, and the tagline as editable Inter. */
const x = [0, 152, 300, 490, 640]
const live = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-40 -100 880 580" width="1320" height="870" role="img" aria-label="VYORA">
  <!-- Live-text source. Install brand/fonts/inter/Inter.ttf and brand/fonts/playfairdisplay/PlayfairDisplaySemibold.ttf to edit it in a vector editor.
       id="reference": Playfair Display SemiBold at the same cap height, the model for stress and weight. No outline of it is left in the logo.
       id="outlines": the drawn letters. id="tagline": Inter, weight 560, tracked to the width of the name. -->
  ${font}
  <rect x="-40" y="-100" width="880" height="580" fill="${ivory}"/>
  <g id="reference"><text y="100" font-family="Playfair Display" style="font-family:'Playfair Display'" font-size="226" fill="#8A7F70">${[...'VYORA'].map((c, i) => `<tspan x="${x[i]}">${c}</tspan>`).join('')}</text></g>
  <g id="outlines" transform="translate(0 200)" fill="${nero}">
    ${wordmark.map(([id, d]) => `<path id="${id}" d="${d}"/>`).join('\n    ')}
  </g>
  <text id="tagline" x="2" y="430" font-size="30.25" textLength="789" lengthAdjust="spacing" fill="${nero}" style="font-family:Inter;font-weight:560">STORIES WITHOUT LIMITS</text>
</svg>
`
fs.writeFileSync(path.join(here, 'vyora.live.svg'), live)

await withPage(async (page) => {
  for (const [f, w, h] of [['construction-grid', 1520, 1080], ['vyora.live', 1320, 870]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.goto('file:///' + path.join(here, f + '.svg').replace(/\\/g, '/'))
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(here, f + '.png') })
  }
})
console.log('construction-grid.svg, vyora.live.svg and their PNG previews')
