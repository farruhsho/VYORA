// Writes source/live-text.svg: the name and the brand line as real, editable text, at the spacing of the outlined logo.
// The lens is the same path as in svg/. The bridges in the letters are cut only in the outlined version. Run from the repo root.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { word } from './letters.mjs'
import { FOCUS, OPENING_HEIGHT, lens, light, num } from './mark.mjs'
const here = (p) => fileURLToPath(new URL(p, import.meta.url))
const g = JSON.parse(fs.readFileSync(here('./inter-560.json'), 'utf8')).glyphs, W = word(0), R = 100 / OPENING_HEIGHT, x = 2 * R + 44
// Inter's own O is 91 units wide, the redrawn ring 102: the live O is centred on the ring
const xs = W.parts.map((p, i) => { const b = g[i].bounds, w = b[2] - b[0]; return num(x + p.x + (p.w - w) / 2 - (b[0] - g[i].x)) })
fs.writeFileSync(here('./live-text.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-30 -140 800 230" width="1600" height="460">
  <!-- Live-text source. Font: brand/fonts/inter/Inter.ttf (SIL OFL 1.1), weight 560 for the name, 500 for the line. Install it to edit in a vector editor. -->
  <style>@font-face { font-family: "Inter"; src: url("../../../fonts/inter/Inter.ttf"); font-weight: 1 1000 } text { font-family: "Inter" }</style>
  <path id="light" fill="#FFBF7A" d="${light(R, -(1 - FOCUS) * R, R)}"/>
  <path id="lens" fill="#0A0C10" d="${lens(R, -(1 - FOCUS) * R, R)}"/>
  <text y="0" font-size="137.5" fill="#0A0C10" style="font-variation-settings:'wght' 560">${[...'VYORA'].map((c, i) => `<tspan x="${xs[i]}">${c}</tspan>`).join('')}</text>
  <text x="${num(x)}" y="62" font-size="30.25" letter-spacing="6.6" fill="#0A0C10" style="font-variation-settings:'wght' 500">STORIES WITHOUT LIMITS</text>
</svg>
`)
