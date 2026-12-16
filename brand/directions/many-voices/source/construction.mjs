// Draws source/construction.svg: the grid, the pen, the dot slope, and the cuts made to Lato. Labels are live text.
//   node brand/directions/many-voices/source/construction.mjs
import fs from 'node:fs'
import * as M from './mark.mjs'
import { circle, rhomb, line, curve } from './pen.mjs'
const { P, move } = M, K = '#C2462B', INK = '#14173F', SOFT = '#14173F'
const T = (x, y, s, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size ?? 20}" font-weight="${o.w ?? 400}" fill="${o.fill ?? INK}" text-anchor="${o.a ?? 'start'}">${s}</text>`
const L = (x1, y1, x2, y2, o = {}) => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${o.c ?? K}" stroke-width="${o.w ?? 1.5}"${o.d ? ` stroke-dasharray="${o.d}"` : ''}/>`
const S = 3.4, X = 150, Y = 190, at = ([x, y]) => [X + x * S, Y + y * S]
const grid = []
for (let i = 0; i <= 20; i++) grid.push(L(X + i * 12 * S, Y, X + i * 12 * S, Y + 240 * S, { c: SOFT + (i % 4 ? '1A' : '40'), w: 1 }), L(X, Y + i * 12 * S, X + 240 * S, Y + i * 12 * S, { c: SOFT + (i % 3 ? '1A' : '40'), w: 1 }))
const at2 = (d) => move(d, X, Y, S)
const nibAt = (p) => { const a = at([p[0] - 24, p[1] + 18]), b = at([p[0] + 24, p[1] - 18]); return L(...a, ...b, { w: 5 }) }
const sweep = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => { const m = 1 - t, c = M.STEM; return [0, 1].map((j) => m ** 3 * c[0][j] + 3 * m * m * t * c[1][j] + 3 * m * t * t * c[2][j] + t ** 3 * c[3][j]) })
const [d1, d2, d3] = M.DOTS.map(at), W = 1.62, WX = 1220, WY = 520
const lato = JSON.parse(fs.readFileSync(new URL('./lato-bold-vyora.json', import.meta.url), 'utf8')).glyphs
const ghost = lato.map((g, i) => `<path d="${move(g.d, WX + (M.XS[i] - g.x) * W, WY, W)}"/>`).join('')
const c68 = 68 * S
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2160 1240" width="2160" height="1240" font-family="Lato, 'Segoe UI', sans-serif">
<rect width="2160" height="1240" fill="#F7F1E3"/>
${T(60, 72, 'Construction', { size: 34, w: 700 })}${T(60, 106, 'One pen, 60 units wide, held on a 3-4-5 slope and never turned. Grid 240 x 240, minor step 12.', { size: 20 })}
${grid.join('\n')}
<path d="${at2(M.stroke)}" fill="${INK}" fill-opacity=".86"/>
${M.dots.map((d) => `<path d="${at2(d)}" fill="#F0B23E"/>`).join('')}
${[M.HEAD[0], M.HEAD[1], ...sweep].map(nibAt).join('\n')}
<path d="M${M.STEM.map((p) => at(p).join(' ')).join(' ').replace(/^(\S+ \S+) /, '$1C')}" fill="none" stroke="#F7F1E3" stroke-width="2" stroke-dasharray="8 6"/>
${L(d1[0] - 25 * S * 0.75, d1[1] + 60 * S * 0.75, d3[0] + 25 * S * 0.8, d3[1] - 60 * S * 0.8, { d: '10 7' })}
${[d1, d2, d3].map(([x, y]) => L(x - 9, y, x + 9, y) + L(x, y - 9, x, y + 9)).join('')}
<circle cx="${d1[0]}" cy="${d1[1]}" r="${24 * S}" fill="none" stroke="${K}" stroke-width="1.500"/>
${T(X, Y - 16, '240 units', { size: 18 })}${T(X + 250 * S, Y + 163 * S + 6, 'round dot, r 24', { size: 18 })}${T(X + 250 * S, Y + 103 * S + 6, 'rhombic dot, 51 x 68', { size: 18 })}${T(X + 250 * S, Y + 22 * S, 'brush dot', { size: 18 })}
${T(X + 250 * S, Y + 133 * S, 'gaps 12 to 13', { size: 18, fill: K })}${T(X + 250 * S, Y + 48 * S, 'slope 5-12-13', { size: 18, fill: K })}
${T(X, Y + 240 * S + 38, 'Headline 36 deep, stem 48 wide where vertical, 60 where the stroke presses: 3 : 4 : 5.', { size: 20 })}
${T(WX, 205, 'Letters: Lato Bold outlines (red line) cut by the same pen (solid)', { size: 24, w: 700 })}
<path d="${move(M.WORD, WX, WY, W)}" fill="${INK}" fill-opacity=".9"/><path d="${move(M.WORD_DOT, WX, WY, W)}" fill="#F0B23E"/>
<g fill="none" stroke="${K}" stroke-width="1.600">${ghost}</g>
${L(WX - 30, WY, WX + 535 * W, WY, { c: SOFT + '66', w: 1 })}${L(WX - 30, WY - 100 * W, WX + 535 * W, WY - 100 * W, { c: SOFT + '66', w: 1 })}
${['V: rising arm thinned to 10.5, headline added, top and foot cut on the pen slope.', 'V and Y: the rising arm of V runs into the headline of Y. Two letters, one movement.', 'O: Lato outside, new counter leaning 22 degrees, as a held pen would leave it.', "R: Lato stem and bowl; the leg is the symbol's pressed stroke.", 'A: the V turned through 180 degrees. The rhombic dot replaces the crossbar.'].map((s, i) => T(WX, 590 + i * 34, s, { size: 20 })).join('\n')}
${T(WX, 810, 'The pen', { size: 24, w: 700 })}
<path d="M${WX} 980h192v-144z" fill="none" stroke="${INK}" stroke-width="2"/>${L(WX, 980, WX + 192, 836, { w: 12 })}${T(WX + 96, 1006, '4', { a: 'middle' })}${T(WX + 206, 914, '3')}${T(WX + 74, 896, '5', { a: 'end' })}
${T(WX + 300, 810, 'Clear space: one rhombic dot height, 68', { size: 24, w: 700 })}
<rect x="${WX + 300}" y="836" width="${(238.58 + 136) * 0.9}" height="${(240 + 136) * 0.9}" fill="none" stroke="${K}" stroke-width="1.500" stroke-dasharray="8 6"/>
<path d="${move(M.stroke, WX + 300 + 66 * 0.9, 836 + 68 * 0.9, 0.9)}" fill="${INK}"/>${M.dots.map((d) => `<path d="${move(d, WX + 300 + 66 * 0.9, 836 + 68 * 0.9, 0.9)}" fill="#BA630A"/>`).join('')}
<path d="${move(rhomb([0, 0], 25.5, 34), WX + 300 + 187 * 0.9, 836 + 34 * 0.9, 0.9)}" fill="${K}" fill-opacity=".35"/><path d="${move(rhomb([0, 0], 25.5, 34), WX + 300 + 34 * 0.9, 836 + 188 * 0.9, 0.9)}" fill="${K}" fill-opacity=".35"/>
</svg>
`
fs.writeFileSync(new URL('./construction.svg', import.meta.url), svg)
