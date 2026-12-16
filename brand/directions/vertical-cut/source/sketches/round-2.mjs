// Round 2: the two survivors of round 1 pushed further.
// F* = "frame + cut": the thick arm of the V is a 9:16 frame, the thin arm is the cut.  L* = one upright frame opened by a wedge of light.
// node brand/directions/vertical-cut/source/sketches/round-2.mjs   (from the repository root)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'round-2')
fs.mkdirSync(out, { recursive: true })
const poly = (...p) => 'M' + p.map(([x, y]) => `${+x.toFixed(3)} ${+y.toFixed(3)}`).join('L') + 'Z'
const save = (name, d) => {
  const n = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1], +m[2]])
  const x0 = Math.min(...n.map((p) => p[0])), x1 = Math.max(...n.map((p) => p[0])), y0 = Math.min(...n.map((p) => p[1])), y1 = Math.max(...n.map((p) => p[1]))
  fs.writeFileSync(path.join(out, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${+(x1 - x0).toFixed(3)} ${+(y1 - y0).toFixed(3)}">\n  <path fill="#F59E1F" d="${d}"/>\n</svg>\n`)
}
// a leaning line: x at height y, for a top position a and a lean k (horizontal units per unit of height)
const L = (a, k) => (y) => a + k * y
const meet = (p, q) => { const y = (p(0) - q(0)) / ((q(1) - q(0)) - (p(1) - p(0))); return [p(y), y] }
const at = (p, y) => [p(y), y]

// F1: true 9:16 frame sheared by 1/4, blade 1.6
{ const k = 0.25, a = L(0, k), b = L(9, k), c = L(14.6, -k), c2 = L(16.2, -k), g = L(13.4, -k)
  save('F1-frame-and-blade', poly(at(a, 0), at(b, 0), meet(b, g), at(g, 16), at(a, 16)) + poly(at(c, 0), at(c2, 0), at(c2, 16), at(c, 16))) }
// F2: sharp V: the cut runs the full height, the frame is sliced by it down to the point
{ const k = 9 / 32, a = L(0, k), b = L(9, k), H = 28, c2 = L(2 * k * H, -k), c = L(2 * k * H - 1.9, -k), g = L(2 * k * H - 3.3, -k)
  save('F2-sliced-to-point', poly(at(a, 0), at(b, 0), meet(b, g), meet(a, g)) + poly(at(c, 0), at(c2, 0), meet(a, c2), meet(a, c))) }
// F3: counterchange: one line, solid outside the frame and open inside it
{ const k = 9 / 32, a = L(0, k), b = L(9.5, k), c2 = L(19, -k * 1.25), c = L(17.1, -k * 1.25), H = 26
  save('F3-counterchange', poly(at(a, 0), at(b, 0), meet(b, c), meet(a, c)) + poly(at(c, 0), at(c2, 0), meet(b, c2), meet(b, c)) + poly(meet(b, c2), at(b, H), at(a, H), meet(a, c2))) }
// F4: upright frame, leaning cut
{ const H = 16, c = L(16.2, -0.42), c2 = L(18.1, -0.42), g = L(14.8, -0.42)
  save('F4-upright-frame', poly([0, 0], [9, 0], [9, 13.81], [g(H), H], [0, H]) + poly(at(c, 0), at(c2, 0), at(c2, H), at(c, H))) }
// F5: like F1, blade hangs lower than the frame: the cut passes through
{ const k = 0.27, a = L(0, k), b = L(9.4, k), c = L(16.2, -k), c2 = L(18, -k), g = L(14.9, -k), H = 18.5
  save('F5-blade-passes', poly(at(a, 0), at(b, 0), meet(b, g), at(g, H), at(a, H)) + poly(at(c, -1.6), at(c2, -1.6), at(c2, H + 3.2), at(c, H + 3.2))) }
// F6: frame on the diagonal of 9:16 itself
{ const k = 9 / 16 * 0.62, a = L(0, k), b = L(8.4, k), H = 18, c2 = L(a(H) * 2 + 3.6, -k), c = L(a(H) * 2 + 1.9, -k), g = L(a(H) * 2 + 0.6, -k)
  save('F6-wide', poly(at(a, 0), at(b, 0), meet(b, g), at(g, H), at(a, H)) + poly(at(c, 0), at(c2, 0), at(c2, H), at(c, H))) }
// L1: one frame, one wedge, off-centre: thick and thin
save('L1-off-centre', poly([0, 0], [3.4, 0], [10.6, 32], [0, 32]) + poly([16.6, 0], [18, 0], [18, 32], [11.6, 32]))
// L2: wider frame (two 9:16 frames side by side), wedge on the frame diagonal
save('L2-double-frame', poly([0, 0], [1.6, 0], [10.6, 19.2], [0, 19.2]) + poly([20, 0], [21.6, 0], [21.6, 19.2], [11, 19.2]).replace('L11 19.2', 'L11.8 19.2'))
// L3: the wedge has one upright side: half a play triangle of light
save('L3-upright-wedge', poly([0, 0], [4, 0], [12.2, 32], [0, 32]) + poly([13.6, 0], [18, 0], [18, 32], [13.6, 32]))
// L4: wedge of light inside, frame around it, wedge drawn as a solid beam
save('L4-beam', poly([0, 0], [2, 0], [8, 32], [0, 32]) + poly([16, 0], [18, 0], [18, 32], [10, 32]) + poly([4.1, 0], [13.9, 0], [9.35, 24], [8.65, 24]))
