// Round 4 (first refinement of G1): blade and gap tuned so that every corner lands on a whole-number height.
// blade b and gap g are horizontal widths; b = 2.25 is a quarter frame (2.25 across = 4 down), g = 1.125 is an eighth (2 down).
// node brand/directions/vertical-cut/source/sketches/round-4.mjs   (from the repository root)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'round-4')
fs.mkdirSync(out, { recursive: true })
const k = 9 / 16, f = (n) => +n.toFixed(4)
const mark = (b, g, axis = 9, W = 18) => {
  const e = W - b - g // where the cut edge of the frame would meet the top line
  const yIn = (e - axis) / k, yTip = e / (2 * k), yB = (W - b) / (2 * k)
  return [`M0 0H${f(axis)}V${f(yIn)}L${f(k * yTip)} ${f(yTip)}Z`, `M${f(W - b)} 0H${f(W)}L${f(W / 2)} ${f(W / 2 / k)}L${f(k * yB)} ${f(yB)}Z`]
}
const save = (name, [a, b], ca, cb, bg) => fs.writeFileSync(path.join(out, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${bg ? '-6 -6.6 30 30' : '0 0 18 16'}">\n${bg ? `  <path fill="${bg}" d="M-6 -6.6H24V23.4H-6Z"/>\n` : ''}  <path fill="${ca}" d="${a}"/>\n  <path fill="${cb}" d="${b}"/>\n</svg>\n`)
const A = '#F59E1F', W = '#F4F5F8', I = '#0A0C10'
save('a-thin-1.69-gap-1.13', mark(1.6875, 1.125), A, A)
save('b-quarter-2.25-gap-1.13', mark(2.25, 1.125), A, A)
save('c-heavy-2.81-gap-1.13', mark(2.8125, 1.125), A, A)
save('d-quarter-gap-1.69', mark(2.25, 1.6875), A, A)
save('e-inner-edge-at-8', mark(2.25, 1.125, 8), A, A)
save('f-white-frame-amber-cut', mark(2.25, 1.125), W, A)
save('g-amber-frame-white-cut', mark(2.25, 1.125), A, W)
save('h-icon-amber-on-ink', mark(2.25, 1.125), A, A, '#12151B')
save('i-icon-ink-on-amber', mark(2.25, 1.125), I, I, A)
save('j-icon-white-and-amber', mark(2.25, 1.125), W, A, '#12151B')
