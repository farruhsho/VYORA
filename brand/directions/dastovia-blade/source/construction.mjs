// Draws the construction sheet and the live-text source: node brand/directions/dastovia-blade/source/construction.mjs
// Both hold live text on purpose (they are sources, not logo masters). PNG previews are written next to them.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from './geometry.mjs'
import { withPage } from '../../../tools/lib.mjs'

const here = path.dirname(fileURLToPath(import.meta.url)), { P, W, AT, AXIS, r3 } = G
const { nero, ivory } = G.INK, line = '#B3261E', soft = '#B9AE9C', BLUE = '#1F5FA8'
const font = `<style>@font-face{font-family:"Inter";src:url("../../../fonts/inter/Inter.ttf");font-weight:100 900}@font-face{font-family:"Playfair Display";src:url("../../../fonts/playfairdisplay/PlayfairDisplaySemibold.ttf");font-weight:1 1000}text{font-family:Inter,sans-serif}</style>`
const text = (x, y, s, size = 15, o = {}) => `<text x="${x}" y="${y}" font-size="${size}" fill="${o.fill ?? nero}" text-anchor="${o.at ?? 'start'}" font-weight="${o.w ?? 450}">${s}</text>`
const fill = (d, op = 1, c = nero) => `<path d="${d}" fill="${c}" fill-opacity="${op}"/>`
const draw = (d, c = line, w = 1, extra = '') => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" ${extra}/>`
const grid = (x0, y0, x1, y1, step) => { let d = ''; for (let x = x0; x <= x1 + .01; x += step) d += `M${x} ${y0}V${y1}`; for (let y = y0; y <= y1 + .01; y += step) d += `M${x0} ${y}H${x1}`; return d }
const dim = (x0, x1, y, label, k) => draw(`M${x0} ${y - 4}V${y + 4}M${x1} ${y - 4}V${y + 4}M${x0} ${y}H${x1}`, line, 1 / k) + text((x0 + x1) / 2, y + 13 / k + 3, label, 12 / k, { at: 'middle', fill: line })
const group = (x, y, k, body) => `<g transform="translate(${x} ${y}) scale(${k})">${body}</g>`
const lean = (x, y0 = -24, y1 = 184) => `M${r3(x + (160 - y0) / 3)} ${y0}L${r3(x + (160 - y1) / 3)} ${y1}` // a 3 : 1 line that meets the baseline at x

const K = 1.27, widths = [G.D_W, 148, 106, 138, 166, 148, 54, 148]
// feet of the leaning lines: back of the D, arm of the A, ends of S and T, axis of the O, arm of the V, arm of the last A
const feet = [G.CUT_D[0] - 149 / 3, AT[1] + 22.667, AT[2] + 104 - 53, AT[3] + 14 - 53.333, AT[3] + 138 - 53.333, AXIS - 80 / 3, AT[5] + 125.333 - 53.333, AT[7] + 22.667]
const top = group(110, 200, K, [
  draw(grid(-40, -40, W + 39, 200, 10), soft, 0.3), draw(grid(-40, -40, W + 39, 200, 40), soft, 0.7),
  ...G.wordCut.map(([, d]) => fill(d, 0.88)),
  draw(`M-40 0H${W + 39}M-40 160H${W + 39}`, line, 0.9),
  ...feet.map((x) => draw(lean(x), BLUE, 1.1)),
  draw(`M-40 ${G.line(-40)}L${W + 39} ${G.line(W + 39)}`, line, 1.1, 'stroke-dasharray="7 4"'),
  draw(G.circle(AXIS, 80, 83)), draw(`M${AXIS - 7} 80h14M${AXIS} 73v14`, line, 1.4),
  ...widths.map((w, i) => dim(AT[i], AT[i] + w, i % 2 ? 226 : 209, `${G.NAME[i]} ${w / 10}`, K)),
].join(''))

const cell = (x, title, lines, art, k = 1.25) => group(x, 600, 1, text(0, 0, title, 20, { w: 650 }) + lines.map((l, i) => text(0, 28 + i * 21, l, 14.5)).join('')) + group(x, 715, k, art)
const [px, py, foot, bulge] = G.CUT_D, rad = G.radius(px, py, foot, 162, bulge)
// centre of the edge circle: from the chord's middle, back along the normal
const ec = (() => { const mx = (px + foot) / 2, my = (py + 162) / 2, h = Math.hypot(foot - px, 162 - py), n = [(162 - py) / h, (px - foot) / h]; return [mx - n[0] * (rad - bulge), my - n[1] * (rad - bulge)] })()
// only the part of that circle near the letter
const arcOf = ([cx, cy], r) => { const at = (a) => [r3(cx + r * Math.cos(a)), r3(cy + r * Math.sin(a))].join(' '); return `M${at(-0.72)}A${r3(r)} ${r3(r)} 0 0 1 ${at(1.12)}` }
const A1 = G.move(P.union(...[G.wordCut[1][1]]), -AT[1])
const stPair = G.move(G.S, 0) + G.move(G.T, AT[3] - AT[2])
const body = [
  `<rect width="1600" height="1010" fill="${ivory}"/>`,
  text(110, 70, 'DASTOVIA: construction', 30, { w: 650 }),
  text(110, 99, 'Module 10u, cap height 16 modules, letter widths in modules. O and S overshoot by 3u.', 16), text(110, 122, 'Blue: every short cut leans 3 up, 1 across. Dashed red: the long cut rises 1 in 11 and passes through the centre of the O.', 16),
  top,
  cell(110, '1. The cut D', ['A block with a waisted back and a', 'half circle (r 80) in front. The knife:', `straight back 3 : 1, round edge r ${Math.round(rad)}.`],
    draw(grid(0, 0, 160, 160, 10), soft, .35) + fill(G.D, .88) + draw(G.circle(74, 80, 80)) + draw(arcOf(ec, rad), line, 1.1, 'stroke-dasharray="4 3"') + draw(`M${px + 5} ${py - 15}L${r3(px - 163 / 3)} 174`, BLUE, 1.3)),
  cell(490, '2. The cut makes the bar', ['The first A has no drawn crossbar.', 'The stone left between its opening', 'and the long cut is the bar.'],
    draw(grid(0, 0, 150, 160, 10), soft, .35) + fill(A1, .88) + draw(`M-10 ${r3(G.line(AT[1] - 10))}L158 ${r3(G.line(AT[1] + 158))}`, line, 1, 'stroke-dasharray="7 4"')),
  cell(820, '3. The gap is a cut', ['S ends and T begins on the same', '3 : 1 line. The light between them', 'is 11u, about the long cut (12u).'],
    draw(grid(0, 0, 240, 160, 10), soft, .35) + fill(stPair, .88) + draw(lean(104 - 53) + lean(AT[3] - AT[2] + 14 - 53.333) + lean(AT[3] - AT[2] + 138 - 53.333), BLUE, 1.2)),
  cell(1250, '4. Drawn again for small sizes', ['64 to 200 px wide: hairlines about', 'doubled, D closed, no long cut.', 'Red: the large drawing.'],
    group(0, 0, .8, draw(grid(0, 0, 290, 160, 10), soft, .4) + fill(G.wordSmall[0][1] + G.wordSmall[1][1], .88) + draw(G.wordWhole[0][1] + G.wordWhole[1][1], line, 1.2))),
].join('\n')
fs.writeFileSync(path.join(here, 'construction-grid.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1010" width="1600" height="1010">\n${font}\n${body}\n</svg>\n`)

/* Live text: the name in the model font, the drawn letters below it, the tagline as editable Inter. */
const pf = JSON.parse(fs.readFileSync(path.join(here, 'playfair.json'), 'utf8')).glyphs, kern = [0, -10, -14, -14, -20, -28, -24, -24]
const live = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-40 -60 1200 560" width="1400" height="653" role="img" aria-label="DASTOVIA">
  <!-- Live-text source. Install brand/fonts/inter/Inter.ttf and brand/fonts/playfairdisplay/PlayfairDisplaySemibold.ttf to edit it in a vector editor.
       id="reference": Playfair Display SemiBold (OFL) at the same cap height: the model for proportion, stress and weight.
       id="outlines": the drawn letters. id="tagline": Inter, weight 560, spaced to the width of the name. -->
  ${font}
  <rect x="-40" y="-60" width="1200" height="560" fill="${ivory}"/>
  <text id="reference" y="130" font-family="Playfair Display" style="font-family:'Playfair Display'" font-size="226" fill="#8A7F70">${pf.map((g, i) => `<tspan x="${r3(g.x + kern[i] - 8)}">${G.NAME[i]}</tspan>`).join('')}</text>
  <g id="outlines" fill="${nero}">
    ${G.wordCut.map(([id, d]) => `<path id="${id}" d="${G.move(d, 0, 210)}"/>`).join('\n    ')}
  </g>
  <text id="tagline" x="0" y="450" font-size="37.1" textLength="${W}" lengthAdjust="spacing" fill="${nero}" style="font-family:Inter;font-weight:560">STORIES WITHOUT LIMITS</text>
</svg>
`
fs.writeFileSync(path.join(here, 'dastovia.live.svg'), live)

await withPage(async (page) => {
  for (const [f, w, h] of [['construction-grid', 1600, 1010], ['dastovia.live', 1400, 653]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.goto('file:///' + path.join(here, f + '.svg').replace(/\\/g, '/'))
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(here, f + '.png') })
  }
})
console.log('construction-grid.svg, dastovia.live.svg and their PNG previews')
