// Draws source/construction.svg: the grid behind the mark and the letters. Labels are live text. Run from the repo root.
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { letters, word, GAPS, RING, STROKE } from './letters.mjs'
import { FOCUS, FULL, M, OPENING, OPENING_HEIGHT, START, frame, lens, light, num, place } from './mark.mjs'
const INK = '#0A0C10', T = '#FFBF7A', B = '#2370CC', out = []
const line = (a, b, w = 1, dash = '') => out.push(`<path d="M${a.map(num).join(' ')}L${b.map(num).join(' ')}" fill="none" stroke="${B}" stroke-width="${w}"${dash && ` stroke-dasharray="${dash}"`}/>`)
const text = (x, y, s, size = 15, anchor = 'start', fill = INK) => out.push(`<text x="${num(x)}" y="${num(y)}" font-size="${size}" text-anchor="${anchor}" fill="${fill}">${s}</text>`)
const shape = (d, fill, o = 1) => out.push(`<path d="${d}" fill="${fill}" opacity="${o}"/>`)
// --- the lens
const cx = 400, cy = 500, R = 270, { F, rim, at } = frame(cx, cy, R)
text(70, 70, 'The lens', 30); text(70, 98, 'Angular grid: 1 module m = ' + M.toFixed(3) + '°, one eighth of the opening. All rays leave the focus F.')
shape(lens(cx, cy, R), INK); shape(light(cx, cy, R), T)
for (let k = -4; k <= 14; k++) { const p = at(k * M, 520); line(F, p, FULL.some((c) => c.includes(k)) ? 1.2 : 0.35) }
out.push(`<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${B}"/>`, `<circle cx="${F[0]}" cy="${F[1]}" r="${START * R}" fill="none" stroke="${B}" stroke-dasharray="5 5"/>`, `<circle cx="${F[0]}" cy="${F[1]}" r="5" fill="${B}"/>`)
{ const [a, b] = [rim(-4 * M), rim(4 * M)], y = a[1]; line([100, y], [b[0] + 20, y], 0.8, '4 4'); line([100, F[1]], F, 0.8, '4 4')
  line([118, y], [118, F[1]], 1.2); text(108, (y + F[1]) / 2, '16', 17, 'end', B); line([a[0], y - 50], [b[0], y - 50], 1.2); text(cx - 22, y - 58, '9', 17, 'middle', B) }
const lab = (k, s) => { const p = at(k * M, 530); text(p[0] + 4, p[1], s, 15, 'start', B) }
lab(4, '4m'); lab(8, '8m'); lab(10, '10m'); lab(13, '13m'); lab(14, '14m')
;[`Opening: 8m = ${OPENING.toFixed(2)}°, exactly 9 wide for 16 high`, 'First ray: 2m, a quarter of the opening', 'Second ray: 1m, an eighth of the opening', `F stands ${FOCUS} R above the foot of the disc`, `Rays start ${START} R from F, so the lens stays in one piece`].forEach((s, i) => text(70, 832 + i * 24, s))
// --- the letters
const s = 1.5, x0 = 960, y0 = 420, W = word(5.6), P = (x, y) => [x0 + x * s, y0 + y * s]
text(x0, 70, 'The letters', 30); text(x0, 98, 'Inter 560 (OFL), outlined, then cut like a gobo: one bridge per letter, 5.6 units. O redrawn as a true ring.')
for (const p of W.parts) shape(place(p.d, x0 + p.x * s, y0, s), INK)
const slope = letters(5.6).slope
for (const y of [0, -100]) line(P(-20, y), P(W.width + 20, y), 0.8)
for (const b of [18.445, W.parts[2].x + RING + slope * -50, W.parts[4].x + 39.473]) line(P(b - 30 * slope, -130), P(b + 128 * slope, 28), 1.2)
line(P(W.centreO, -165), P(W.centreO, 30), 1, '6 5'); text(...P(W.centreO + 6, -158), 'centre of O = centre of the name', 15, 'start', B)
text(...P(62, 50), `V, O and A are cut on one slope: ${(Math.atan(slope) * 180 / Math.PI).toFixed(1)}° from upright`, 15, 'start', B)
GAPS.forEach((g, i) => { const p = W.parts[i]; text(...P(p.x + p.w + g / 2, 18), String(Math.round(g)), 13, 'middle', B) })
text(...P(W.width + 12, -46), '100', 14, 'start', B)
text(x0, 530, `Cap height 100. Ring: radius ${RING}, stroke ${STROKE}. Gaps in units below the letters.`)
// --- lockup and clear space
const y1 = 780, k = 1.02, r1 = 100 / OPENING_HEIGHT * k
text(x0, 612, 'Main lockup', 30)
shape(light(x0 + 50 + r1, y1 - (1 - FOCUS) * r1, r1), T); shape(lens(x0 + 50 + r1, y1 - (1 - FOCUS) * r1, r1), INK)
const wx = x0 + 50 + 2 * r1 + 44 * k
for (const p of W.parts) shape(place(p.d, wx + p.x * k, y1, k), INK)
line([x0 + 30, y1], [wx + W.width * k + 20, y1], 0.8, '4 4'); line([x0 + 30, y1 - 100 * k], [wx + W.width * k + 20, y1 - 100 * k], 0.8, '4 4')
out.push(`<rect x="${num(x0)}" y="${num(y1 - (2 - FOCUS) * r1 - 50 * k)}" width="${num(wx + W.width * k - x0 + 50 * k)}" height="${num(2 * r1 + 100 * k)}" fill="none" stroke="${B}" stroke-dasharray="8 6"/>`)
text(x0, 878, 'The focus stands on the baseline and the opening ends at the cap line: the light is as tall as the letters.')
text(x0, 902, 'Dashed frame: clear space, half the cap height on every side.')
fs.writeFileSync(fileURLToPath(new URL('./construction.svg', import.meta.url)), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1920 980" width="1920" height="980" font-family="Inter">
<style>@font-face { font-family: "Inter"; src: url("../../../fonts/inter/Inter.ttf"); font-weight: 1 1000 }</style>
<path fill="#FFFFFF" d="M0 0H1920V980H0Z"/>
${out.join('\n')}
</svg>
`)
