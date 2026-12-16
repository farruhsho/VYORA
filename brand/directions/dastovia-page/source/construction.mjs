// Draws the construction sheet and the live-text source: node brand/directions/dastovia-page/source/construction.mjs
// Both contain live text on purpose (they are sources, not logo masters). PNG previews are written next to them.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from './geometry.mjs'
import { withPage } from '../../../tools/lib.mjs'

const here = path.dirname(fileURLToPath(import.meta.url)), { nero, ivory } = G.INK, line = '#B3261E', soft = '#B9AE9C', r = G.r3
const font = `<style>@font-face{font-family:"Inter";src:url("../../../fonts/inter/Inter.ttf");font-weight:100 900}@font-face{font-family:"Playfair Display";src:url("../../../fonts/playfairdisplay/PlayfairDisplaySemibold.ttf");font-weight:1 1000}text{font-family:Inter,sans-serif}</style>`
const text = (x, y, s, size = 15, o = {}) => `<text x="${r(x)}" y="${r(y)}" font-size="${size}" fill="${o.fill ?? nero}" text-anchor="${o.at ?? 'start'}" font-weight="${o.w ?? 450}">${s}</text>`
const fill = (d, op = 1, c = nero) => `<path d="${d}" fill="${c}" fill-opacity="${op}"/>`
const draw = (d, w = 1, dash = '', c = line) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`
const grid = (x0, y0, x1, y1, step) => { let d = ''; for (let x = x0; x <= x1 + .01; x += step) d += `M${x} ${y0}V${y1}`; for (let y = y0; y <= y1 + .01; y += step) d += `M${x0} ${y}H${x1}`; return d }
const group = (x, y, k, body) => `<g transform="translate(${x} ${y}) scale(${k})">${body}</g>`
const dim = (a, b, y, label) => draw(`M${r(a)} ${y - 4}V${y + 4}M${r(b)} ${y - 4}V${y + 4}M${r(a)} ${y}H${r(b)}`, .7) + text((a + b) / 2, y + 12, label, 8, { at: 'middle', fill: line })

const name = G.compose(G.SET, G.GAPS), W = name.width, K = 1.24, at = Object.fromEntries(name.parts.map((p) => [p.id, p]))
const q = G.door(), dx = at.D.x, o = at.O.x + 83, L = G.LENS, mid = at.I.x + G.I_W / 2
const top = group(80, 170, K, [
  draw(grid(-20, -20, W + 21, 180, 10), .3, '', soft), draw(grid(-20, -20, W + 21, 180, 40), .7, '', soft),
  ...name.parts.map((p) => fill(p.d, .88)), draw(`M-20 0H${W + 21}M-20 160H${W + 21}`, .9),
  draw(G.circle(dx + q.c, 80, 80), 1), draw(G.circle(dx + q.ix, 80, 80), 1, '4 3'), draw(`M${q.foot ?? dx + 51} ${r(q.top)}h84V160h-84Z`, 1),
  draw(G.circle(o, 80, 83), 1), draw(G.circle(o - L.shift, 80, 83), 1, '4 3'), draw(G.circle(o + L.shift, 80, 83), 1, '4 3'), draw(`M${r(o - L.w / 2)} ${r(80 - L.h / 2)}h${r(L.w)}v${r(L.h)}h${r(-L.w)}Z`, 1),
  draw(`M${mid} -14V174M${mid - 10} 80H${mid + 10}`, 1),
  ...name.parts.map((p, i) => dim(p.x, p.x + p.w, i % 2 ? 206 : 192, `${p.id[0]} ${p.w / 10}`)),
].join(''))
const cell = (x, title, lines, art) => group(x, 560, 1, text(0, 0, title, 20, { w: 650 }) + lines.map((l, i) => text(0, 28 + i * 21, l, 14.5)).join('')) + group(x, 690, 1.25, art)
const bar = G.P.intersect(G.BAR_REG, G.halfTurn(G.drawV(G.V_REG, false), 150))
const via = (x, d) => G.move(d, x)
const body = [
  `<rect width="1560" height="980" fill="${ivory}"/>`,
  text(80, 70, 'DASTOVIA: construction', 30, { w: 650 }), text(80, 100, 'Module 10u. Cap height 16 modules. Letter widths in modules. Only the O passes the cap line and baseline, by 3u.', 16), top,
  cell(80, '1. The doorway', ['The bowl: two equal circles, radius 8', 'modules, 2.6 apart. The opening is exactly', '9:16 and leaves through the floor. Its left', 'edge is one arc, upright on the baseline.'],
    draw(grid(0, 0, 170, 160, 10), .35, '', soft) + fill(G.drawD(), .88) + fill(G.drawLight(), .22, line) + draw(G.circle(q.c, 80, 80)) + draw(G.circle(q.ix, 80, 80), 1, '4 3') + draw(`M51 ${r(q.top)}h84V160h-84Z`)),
  cell(430, '2. The lens', ['The O of the approved Monument logo,', 'unchanged: circles of 8.3 modules.', 'Where the outer two overlap, the', 'counter is 9:16 again.'],
    group(40, 0, 1, fill(G.O_REG, .88) + draw(G.circle(83 - L.shift, 80, 83), 1, '4 3') + draw(G.circle(83 + L.shift, 80, 83), 1, '4 3') + draw(`M${r(83 - L.w / 2)} ${r(80 - L.h / 2)}h${r(L.w)}v${r(L.h)}h${r(-L.w)}Z`))),
  cell(800, '3. V I A', ['A half-turn around the middle of the I', 'carries the V onto the A and the I onto', 'itself. Only the bar of the A (red)', 'is added.'],
    group(0, 0, .96, fill(G.SET.V[0], .88) + fill(via(158, G.I_REG), .88) + fill(via(234, G.halfTurn(G.drawV(), 150)), .88) + fill(via(234, bar), 1, line) + draw('M192 -10V170M180 80H204', 1))),
  cell(1310, '4. The tile', ['The D cut into a square', 'stone. It stands on the', 'lower edge, so the light', 'leaves the tile.'], group(0, 0, .72, fill(G.tile(), .88) + draw('M0 0H230V230H0Z'))),
].join('\n')
fs.writeFileSync(path.join(here, 'construction-grid.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1560 980" width="1560" height="980">\n${font}\n${body}\n</svg>\n`)

/* Live text: the OFL model under the drawn letters, and the tagline as editable Inter. Playfair's cap height is 0.708 em, so 160u = 226. */
const lsb = { D: 8, A: -3, S: 13, T: 6, O: 10, V: -2, I: 8 } // left side bearings at this size, so each model letter starts where ours does
const spans = name.parts.map((p) => `<tspan x="${r(p.x - lsb[p.id[0]])}">${p.id[0]}</tspan>`).join('')
const live = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-40 -100 1190 800" width="1190" height="800" role="img" aria-label="DASTOVIA">
  <!-- Live-text source. Install brand/fonts/inter/Inter.ttf and brand/fonts/playfairdisplay/PlayfairDisplaySemibold.ttf to edit it in a vector editor.
       id="model": Playfair Display SemiBold (OFL) at the same cap height, the model for stress, weight and widths.
       id="compare": the model in grey with our outlines on top in red. id="outlines": the drawn letters. id="tagline": Inter, weight 560. -->
  ${font}
  <rect x="-40" y="-100" width="1190" height="800" fill="${ivory}"/>
  <text id="model" y="100" style="font-family:'Playfair Display'" font-size="226" fill="${nero}">${spans}</text>
  <g id="compare" transform="translate(0 170)">
    <text y="160" style="font-family:'Playfair Display'" font-size="226" fill="#CBBFAB">${spans}</text>
    ${name.parts.map((p) => `<path d="${p.d}" fill="none" stroke="${line}" stroke-width="1.6"/>`).join('\n    ')}
  </g>
  <g id="outlines" transform="translate(0 400)" fill="${nero}">
    ${name.parts.map((p) => `<path id="${p.id}" d="${p.d}"/>`).join('\n    ')}
  </g>
  <text id="tagline" x="0" y="642" font-size="38.5" textLength="${W - 2}" lengthAdjust="spacing" fill="${nero}" style="font-family:Inter;font-weight:560">STORIES WITHOUT LIMITS</text>
</svg>
`
fs.writeFileSync(path.join(here, 'dastovia.live.svg'), live)
await withPage(async (page) => {
  for (const [f, w, h] of [['construction-grid', 1560, 980], ['dastovia.live', 1190, 800]]) {
    await page.setViewportSize({ width: w, height: h })
    await page.goto('file:///' + path.join(here, f + '.svg').replace(/\\/g, '/'))
    await page.waitForTimeout(400)
    await page.screenshot({ path: path.join(here, f + '.png') })
  }
})
console.log('construction-grid.svg, dastovia.live.svg and their PNG previews')
