// Round 1: twelve different symbol ideas, all built on the 9:16 frame (unit u; a frame is 9u x 16u).
// node brand/directions/vertical-cut/source/sketches/round-1.mjs   (from the repository root)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'round-1')
fs.mkdirSync(out, { recursive: true })
const poly = (...p) => 'M' + p.map(([x, y]) => `${+x.toFixed(3)} ${+y.toFixed(3)}`).join('L') + 'Z'
const rect = (x, y, w, h) => poly([x, y], [x + w, y], [x + w, y + h], [x, y + h])
const mirror = (w) => ([x, y]) => [w - x, y]
const pair = (w, pts) => poly(...pts) + poly(...pts.map(mirror(w)).reverse())
const save = (name, w, h, d) => fs.writeFileSync(path.join(out, name + '.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-0.5} ${-0.5} ${w + 1} ${h + 1}">\n  <path fill="#0A0C10" fill-rule="evenodd" d="${d}"/>\n</svg>\n`)

// 01 two frames, one cut: each arm is a 9x16 frame sheared along its own diagonal; the whole is 9:16 again
save('01-shot-reverse', 19.2, 32, pair(19.2, [[0, 0], [9, 16], [9, 32], [0, 16]]))
// 02 the same, flatter shear, and the right frame slipped down by a quarter (a jump cut)
save('02-jump-cut', 19.4, 27, poly([0, 0], [9, 7], [9, 23], [0, 16]) + poly([10.4, 11], [19.4, 4], [19.4, 20], [10.4, 27]))
// 03 one frame opened by a V: three shards
save('03-three-shards', 18, 32, poly([0, 0], [1.2, 0], [8.5, 32], [0, 32]) + poly([3.6, 0], [14.4, 0], [9, 23.7]) + poly([16.8, 0], [18, 0], [18, 32], [9.5, 32]))
// 04 the vertical and the cut: an upright 9:16 frame and one diagonal
save('04-upright-and-cut', 26, 24, poly([0, 0], [9, 0], [17.3, 24], [10.5, 24]) + poly([12.5, 0], [26, 0], [26, 24], [19.7, 24], [12.5, 3]))
// 05 a tall V standing in a 9:16 frame, split by the seam
save('05-tall-v', 18, 32, pair(18, [[0, 0], [5.6, 0], [8.35, 17.5], [8.35, 32], [7.2, 32]]))
// 06 curtains: the triangle parted by a 9:16 opening
save('06-curtain', 27, 24, pair(27, [[0, 0], [9, 0], [9, 16], [13.5, 16], [13.5, 24]]))
// 07 thick and thin: a frame leaning on a blade
save('07-blade', 24, 28, poly([0, 0], [11, 0], [16.6, 21.5], [14.9, 28], [7.6, 28]) + poly([22, 0], [24, 0], [17.7, 24.3], [16.7, 20.4]))
// 08 one frame, one wedge of light that goes right through it
save('08-light-wedge', 18, 32, pair(18, [[0, 0], [2.2, 0], [8.5, 32], [0, 32]]))
// 09 splice: a frame cut on its diagonal, the halves slipped along the cut
save('09-splice', 18, 36, poly([0, 0], [17, 0], [0, 30]) + poly([18, 6], [18, 36], [1, 36]))
// 10 half frames: a frame cut on the diagonal, its halves turned to face each other, inner edge upright
save('10-half-frames', 22, 24, poly([0, 0], [10.2, 0], [10.2, 24], [9, 21.2]) + poly([11.8, 0], [22, 0], [11.8, 24]) + '')
// 11 the V falls through the frame: a frame whose wedge has dropped one step
save('11-falling-wedge', 18, 36, poly([0, 0], [1, 0], [9, 26], [17, 0], [18, 0], [18, 32], [11.7, 32], [9, 36], [6.3, 32], [0, 32]))
// 12 two frames leaning on each other like cards
{
  const a = 0.36, c = Math.cos(a), s = Math.sin(a), R = ([x, y]) => [x * c + y * s, -x * s + y * c]
  const q = [[0, 0], [11, 0], [11, 26], [0, 26]].map(R), dx = -Math.min(...q.map((p) => p[0])), dy = -Math.min(...q.map((p) => p[1]))
  const L = q.map(([x, y]) => [x + dx, y + dy]), w = 2 * Math.max(...L.map((p) => p[0])) - 11
  const cut = w / 2 - 0.7 // clip on the axis
  const lerpX = (p, r) => { const t = (cut - p[0]) / (r[0] - p[0]); return [cut, p[1] + t * (r[1] - p[1])] }
  const clipped = []
  L.forEach((p, i) => { const r = L[(i + 1) % 4]; if (p[0] <= cut) clipped.push(p); if ((p[0] <= cut) !== (r[0] <= cut)) clipped.push(lerpX(p, r)) })
  save('12-leaning-frames', w, Math.max(...L.map((p) => p[1])), pair(w, clipped))
}
