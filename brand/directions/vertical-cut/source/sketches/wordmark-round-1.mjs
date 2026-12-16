// Wordmark, round 1: three ways to carry the cut into the letters.
// First: brand/tools/.venv/Scripts/python.exe brand/tools/outline.py --font inter/Inter.ttf --axes wght=600 --text VYORA --cap 100 --track 10 --out brand/directions/vertical-cut/tmp/w-inter600.svg
// Run from the repository root.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pathops } from '../../../../tools/pathops.mjs'
const P = await pathops(), here = path.dirname(fileURLToPath(import.meta.url)), out = path.join(here, 'wordmark-round-1')
fs.mkdirSync(out, { recursive: true })
const read = (f) => JSON.parse(fs.readFileSync(path.join(here, '../../tmp', f), 'utf8')).glyphs
const poly = (...p) => 'M' + p.map(([x, y]) => `${+x.toFixed(3)} ${+y.toFixed(3)}`).join('L') + 'Z'
const move = (d, x) => P.transform(d, [1, 0, 0, 1, x, 0])
const line = (parts, gaps) => { let x = 0; return parts.map((d, i) => { const [a, , c] = P.bounds(d), r = move(d, x - a); x += c - a + (gaps[i] ?? 0); return r }) }
const save = (name, parts) => {
  const b = parts.map((d) => P.bounds(d)), x0 = Math.min(...b.map((q) => q[0])), x1 = Math.max(...b.map((q) => q[2])), y0 = Math.min(...b.map((q) => q[1])), y1 = Math.max(...b.map((q) => q[3]))
  fs.writeFileSync(path.join(out, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${(x1 - x0).toFixed(3)} ${(y1 - y0).toFixed(3)}">\n${parts.map((d) => `  <path fill="#0A0C10" d="${d}"/>`).join('\n')}\n</svg>\n`)
}
const spin = (d) => P.transform(d, [-1, 0, 0, -1, 0, -100]) // half turn about the middle of the cap height

// --- A, B: Inter 600, the seam runs along the inner edge of the right arm, down through the foot
{
  const [V, Y, O, R] = read('w-inter600.json').map((g) => g.d)
  const k = (76.289 - 50.273) / (100 - 21.289), s = 5.5
  const seam = (x, y) => poly([x - s + k * 60, y - 60], [x + k * 60, y - 60], [x - k * 60, y + 60], [x - s - k * 60, y + 60])
  const v = P.subtract(V, seam(50.273, -21.289)), a = spin(v)
  save('A-grotesque-two-cuts', line([v, Y, O, R, a], [12, 14, 20, 8]))
  const k2 = (182.93 - 158.477) / (100 - 55.742), y = P.subtract(Y, poly([158.477 - s + k2 * 30, -85.742], [158.477 + k2 * 30, -85.742], [158.477 - k2 * 30, -25.742], [158.477 - s - k2 * 30, -25.742]))
  save('B-grotesque-three-cuts', line([v, y, O, R, a], [12, 14, 20, 8]))
}
// --- C, D: Playfair Display SemiBold, serifs cut off, hairlines raised, arms straightened
{
  const [, , O0, R0] = read('../source/outlines/playfair-vyora.json').map((g) => g.d), grow = 3.1
  const fat = (d, w = grow) => P.union(d, P.stroke(d, { width: 2 * w, join: 'miter' }))
  const o = fat(O0), k = 0.4, T = 27, t = 9, s = 5.5, H = 100
  const D = (x) => (y) => x + k * (y + H), C = (x) => (y) => x - k * (y + H), W = 2 * k * H
  const meet = (p, q) => { const g = (f) => f(1) - f(0), y = (p(0) - q(0)) / (g(q) - g(p)); return [p(y), y] }
  const e = C(W - t - s)
  const v = poly([0, -H], [T, -H], meet(D(T), e), meet(D(0), e)) + poly([W - t, -H], [W, -H], [W / 2, 0], meet(D(0), C(W - t)))
  // Y: thick arm and stem are one piece, the thin arm is the cut
  const yW = 78, yk = 0.56, st = 26, j = -44, mid = 40
  const yD = (x) => (y) => x + yk * (y + H), yC = (x) => (y) => x - yk * (y + H)
  const cut = yC(yW - t - s)
  const yy = P.subtract(P.union(poly([0, -H], [T + 3, -H], [yD(T + 3)(-30), -30], [yD(0)(-30), -30]), poly([mid - st / 2, yDy(mid - st / 2)], [mid + st / 2, yDy(mid - st / 2)], [mid + st / 2, 0], [mid - st / 2, 0])),
    poly([cut(-H), -H - 1], [200, -H - 1], [200, 5], [mid + st / 2, 5], [mid + st / 2, -20], [cut(-20), -20]))
  function yDy(x) { return x / yk - H }
  const yb = P.intersect(poly([yW - t, -H], [yW, -H], [yC(yW)(-20), -20], [yC(yW - t)(-20), -20]), poly([mid - 40, -H], [mid + 60, -H], [mid + 60, -20], [mid + st / 2, -20], [mid + st / 2, -90], [mid - 40, -90]))
  // R: stem clipped straight, the leg replaced by the same falling stroke as V
  const r0 = fat(R0), [rx] = P.bounds(R0)
  const stemL = 304.379 - grow, body = P.intersect(r0, poly([stemL, -H], [420, -H], [420, -44], [323.729 + grow, -44], [323.729 + grow, 0], [stemL, 0]))
  const leg = poly([338, -42], [338 + T, -42], [338 + T + 42 * 0.5, 0], [338 + 42 * 0.5, 0])
  save('C-cut-serif', line([v, P.union(yy, yb), o, body + leg, spin(v)], [8, 8, 18, 6]))
  save('D-cut-serif-solid', line([v, P.union(yy, yb), o, P.union(body, leg), spin(v)], [8, 8, 18, 6]))
}
