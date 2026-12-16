// Source sheets with live text: construction-grid.svg and live-text.svg. Run after build.mjs, from the repository root.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
const K = JSON.parse(fs.readFileSync(path.join(here, 'construction.json'), 'utf8'))
const INK = '#0A0C10', PAPER = '#F4F5F8', DEEP = '#AD6505', LINE = '#3A8DF0', MUTE = '#5C6476'
const FONTS = `  <style>
    @font-face { font-family: "Inter"; src: url("../../../fonts/inter/Inter.ttf"); font-weight: 100 900 }
    @font-face { font-family: "Playfair Display"; src: url("../../../fonts/playfairdisplay/PlayfairDisplaySemibold.ttf"); font-weight: 600 }
    text { font-family: Inter; fill: ${MUTE} }
    .h { font-size: 26px; font-weight: 600; fill: ${INK} } .l { font-size: 18px } .g { fill: none; stroke: ${LINE}; stroke-width: 1.25 } .d { stroke-dasharray: 5 5 }
  </style>`
const g = (x, y, s, body) => `  <g transform="translate(${x} ${y}) scale(${s})">${body}</g>`
const path_ = (d, fill) => `<path fill="${fill}" d="${d}"/>`
const ln = (x1, y1, x2, y2, c = 'g') => `  <path class="${c}" d="M${x1} ${y1}L${x2} ${y2}"/>`
const tx = (x, y, s, c = 'l', a = 'start') => `  <text class="${c}" x="${x}" y="${y}" text-anchor="${a}">${s}</text>`
const out = []

// ---- 1. the symbol on two frames ----
{
  const u = 32, x = 140, y = 190, X = (n) => x + n * u, Y = (n) => y + n * u
  out.push(tx(x - 60, 90, '1. Two frames, one cut', 'h'), tx(x - 60, 120, 'Unit u. Each frame is 9u x 16u. The only slope allowed is the frame&#8217;s own diagonal.'))
  for (let i = 0; i <= 18; i++) out.push(`  <path d="M${X(i)} ${Y(0)}V${Y(16)}" stroke="#C9CED8" stroke-width="1" fill="none"/>`)
  for (let i = 0; i <= 16; i++) out.push(`  <path d="M${X(0)} ${Y(i)}H${X(18)}" stroke="#C9CED8" stroke-width="1" fill="none"/>`)
  out.push(g(x, y, u, path_(K.frame, INK) + path_(K.cut, DEEP)))
  out.push(`  <path class="g" d="M${X(0)} ${Y(0)}H${X(9)}V${Y(16)}H${X(0)}ZM${X(9)} ${Y(0)}H${X(18)}V${Y(16)}H${X(9)}"/>`, ln(X(0), Y(0), X(9), Y(16)), ln(X(18), Y(0), X(9), Y(16)))
  out.push(ln(X(10.125), Y(0) - 14, X(10.125), Y(16) + 14, 'g d'), ln(X(9), Y(0) - 14, X(9), Y(16) + 14, 'g d'))
  out.push(tx(X(4.5), Y(0) - 24, '9u', 'l', 'middle'), tx(X(16.875), Y(0) - 24, '2.25u', 'l', 'middle'), tx(X(9.56), Y(16) + 38, 'seam 1.125u', 'l', 'middle'))
  for (const h of [0, 10, 14, 16]) out.push(tx(X(18) + 14, Y(h) + 6, `${h}u`))
  out.push(tx(X(0) - 14, Y(8) + 6, '16u', 'l', 'end'))
}
// ---- 2. the monogram on three frames ----
{
  const u = 20, x = 900, y = 190, X = (n) => x + n * u, Y = (n) => y + n * u
  out.push(tx(x, 90, '2. Three frames: shot, cut, next shot', 'h'), tx(x, 120, 'V and its half turn, A, share one cut. Point-symmetric.'))
  out.push(g(x, y, u, path_(K.monogram[0], INK) + path_(K.monogram[1], DEEP) + path_(K.monogram[2], INK)))
  for (const i of [0, 9, 18]) out.push(`  <path class="g" d="M${X(i)} ${Y(0)}H${X(i + 9)}V${Y(16)}H${X(i)}Z"/>`)
  out.push(ln(X(18), Y(0), X(9), Y(16)), tx(X(13.5), Y(16) + 30, '27u x 16u', 'l', 'middle'))
}
// ---- 3. clear space, as the symbol's own quarter height ----
{
  const u = 9, x = 940, y = 688, m = 4 * u
  out.push(tx(900, 590, '3. Clear space', 'h'), tx(900, 618, 'A quarter of the symbol&#8217;s height (4u) on every side.'))
  out.push(`  <path d="M${x - m} ${y - m}H${x + 18 * u + m}V${y + 16 * u + m}H${x - m}Z" fill="#E4E7ED"/>`, `  <path d="M${x} ${y}H${x + 18 * u}V${y + 16 * u}H${x}Z" fill="${PAPER}"/>`, g(x, y, u, path_(K.frame, INK) + path_(K.cut, DEEP)))
  out.push(tx(x - m / 2, y + 78, '4u', 'l', 'middle'), tx(x + 9 * u, y - 12, '4u', 'l', 'middle'))
}
// ---- 4. the logotype ----
{
  const s = 2.05, x = 140, y = 1180, X = (n) => x + n * s, Y = (n) => y + n * s, sym = K.symbolUnit
  out.push(tx(x - 60, 890, '4. The name on the same lean', 'h'), tx(x - 60, 918, 'The symbol, at cap height, is the V. Blue lines: all the same 9:16 diagonal. Dashed: the upright seams in V, Y and A.'))
  out.push(`  <g transform="translate(${x} ${y - 100 * s}) scale(${s * sym})">${path_(K.frame, INK)}${path_(K.cut, DEEP)}</g>`)
  for (const parts of Object.values(K.letters)) out.push(g(x, y, s, parts.map((d) => path_(d, INK)).join('')))
  for (const h of [0, -100]) out.push(ln(X(-12), Y(h), X(K.logoWidth + 12), Y(h)))
  // slopes and seams, read from the letters themselves
  const pts = (d) => [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1], +m[2]])
  const yP = pts(K.letters.Y[0]), yB = pts(K.letters.Y[1]), aP = K.letters.A.map(pts), y0 = Math.min(...yP.map((p) => p[0])), yR = Math.max(...yB.map((p) => p[0])), aR = Math.max(...aP.flat().map((p) => p[0])), aL = Math.min(...aP.flat().map((p) => p[0]))
  const slope = (xTop, dir) => ln(X(xTop - dir * 0.5625 * 14), Y(-114), X(xTop + dir * 0.5625 * 114), Y(14))
  out.push(slope(0, 1), slope(18 * sym, -1), slope(y0, 1), slope(yR, -1), slope(aR - 56.25, 1), slope(aL + 56.25, -1))
  const stemR = [...new Set(yP.map((p) => p[0]))].find((v) => yP.filter((p) => p[0] === v).length === 2 && yP.some((p) => p[0] === v && p[1] === 0) && v > y0 + 40)
  for (const v of [9 * sym, stemR, (aL + aR) / 2]) if (v) out.push(ln(X(v), Y(-118), X(v), Y(18), 'g d'))
  out.push(tx(X(K.logoWidth) + 34, Y(-50) + 6, '100'))
  out.push(tx(x, Y(0) + 70, `Heavy arm 31, hairline 10, seam 6, stem 26, round overshoot 1.6. Total ${K.logoWidth} x ${(100 + 2 * K.over).toFixed(1)}. O and R: Playfair Display SemiBold (OFL), hairlines raised, serifs cut off.`))
}
fs.writeFileSync(path.join(here, 'construction-grid.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1320">\n  <!-- Construction sheet. Labels are live text in Inter (brand/fonts/inter). Built by sheets.mjs -->\n${FONTS}\n  <path fill="${PAPER}" d="M0 0H1600V1320H0Z"/>\n${out.join('\n')}\n</svg>\n`)

// ---- live text: what the letters were, and what they became ----
const pf = JSON.parse(fs.readFileSync(path.join(here, 'outlines/playfair-vyora.json'), 'utf8')), size = 141.243 * 1.6
const tag = JSON.parse(fs.readFileSync(path.join(here, 'outlines/inter-tagline.json'), 'utf8'))
const s = 1.6, shift = 18 * K.symbolUnit + K.gapV, tagX0 = tag.glyphs[0].bounds[0], tagS = (K.logoWidth - shift) / (tag.glyphs.at(-1).bounds[2] - tagX0), interSize = 100 / 0.72727
const tspans = (glyphs, k, dx) => glyphs.filter((q) => q.char !== ' ').map((q) => `<tspan x="${(dx + q.x * k).toFixed(2)}">${q.char}</tspan>`).join('')
fs.writeFileSync(path.join(here, 'live-text.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 840">
  <!-- Live-text source. Install Playfair Display SemiBold and Inter from brand/fonts to edit in a vector editor. Built by sheets.mjs -->
${FONTS}
  <path fill="${PAPER}" d="M0 0H1200V840H0Z"/>
  <text class="l" x="100" y="70">Start: live text, Playfair Display SemiBold, cap height 160</text>
  <text x="0" y="270" style="font-family:'Playfair Display';font-weight:600;font-size:${size.toFixed(2)}px;fill:${INK}">${tspans(pf.glyphs, 1.6, 100)}</text>
  <text class="l" x="100" y="390">Result: the drawn logotype, with the line as live text (Inter 500, tracked)</text>
  <g id="logotype-outlines" transform="translate(100 590)">
    <g transform="translate(0 ${-100 * s}) scale(${s * K.symbolUnit})"><path fill="${INK}" d="${K.frame}"/><path fill="${DEEP}" d="${K.cut}"/></g>
    <g transform="scale(${s})" fill="${INK}">${Object.values(K.letters).flat().map((d) => `<path d="${d}"/>`).join('')}</g>
  </g>
  <text x="0" y="${(590 + (30 + 100 * tagS) * s).toFixed(2)}" style="font-family:Inter;font-weight:500;font-size:${(interSize * tagS * s).toFixed(2)}px;fill:${INK}">${tspans(tag.glyphs, tagS * s, 100 + (shift - tagX0 * tagS) * s)}</text>
  <text class="l" x="100" y="770">The name is drawn, not typed: never set it in a font. The line may be translated and reset in Inter.</text>
</svg>
`)
console.log('construction-grid.svg, live-text.svg')
