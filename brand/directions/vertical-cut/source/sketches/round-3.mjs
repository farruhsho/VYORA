// Round 3: "frame + cut" on one strict grid: two upright 9x16 frames side by side (18 x 16).
// The only slanted direction allowed is the frame's own diagonal (9 across, 16 down) and its mirror image.
// node brand/directions/vertical-cut/source/sketches/round-3.mjs   (from the repository root)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'round-3')
fs.mkdirSync(out, { recursive: true })
const poly = (...p) => 'M' + p.map(([x, y]) => `${+x.toFixed(3)} ${+y.toFixed(3)}`).join('L') + 'Z'
const save = (name, d) => {
  const n = [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map((m) => [+m[1], +m[2]])
  const x0 = Math.min(...n.map((p) => p[0])), x1 = Math.max(...n.map((p) => p[0])), y0 = Math.min(...n.map((p) => p[1])), y1 = Math.max(...n.map((p) => p[1]))
  fs.writeFileSync(path.join(out, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x0} ${y0} ${+(x1 - x0).toFixed(3)} ${+(y1 - y0).toFixed(3)}">\n  <path fill="#F59E1F" d="${d}"/>\n</svg>\n`)
}
const k = 9 / 16
const D = (a) => (y) => a + k * y // falls to the right
const C = (a) => (y) => a - k * y // the cut: falls to the left
const V = (x) => () => x
const meet = (p, q) => { const y = (p(0) - q(0)) / ((q(1) - q(0)) - (p(1) - p(0))); return [p(y), y] }
const at = (p, y) => [p(y), y]
const blade = (b, left = D(0)) => poly(at(C(18 - b), 0), at(C(18), 0), meet(left, C(18)), meet(left, C(18 - b)))

// G1 half of the first frame (inner edge upright), and only the cut of the second
{ const b = 2, g = 1.3, e = C(18 - b - g); save('G1-half-frame', poly([0, 0], [9, 0], meet(V(9), e), meet(D(0), e)) + blade(b)) }
// G2 a whole frame's width leaning along its own diagonal, sliced by the cut
{ const b = 2, g = 1.3, e = C(18 - b - g); save('G2-leaning-frame', poly([0, 0], [9, 0], meet(D(9), e), meet(D(0), e)) + blade(b)) }
// G3 as G2, the arm narrower: a wider counter
{ const b = 2, g = 1.3, e = C(18 - b - g); save('G3-narrower', poly([0, 0], [7, 0], meet(D(7), e), meet(D(0), e)) + blade(b)) }
// G4 as G1 with a flat foot: the cut stands next to the frame on the same ground line
{ const b = 2, g = 1.2; save('G4-flat-foot', poly([0, 0], [9, 0], [9, C(18.2 + 0.9)(16) + 6.3 - 6.3 > 0 ? 16 : 16], [8.1, 16 - 1.6 + 1.6], [8.1, 14.4]) + poly(at(C(19.2 + b), 0), at(C(19.2), 0), at(C(19.2), 16), at(C(19.2 + b), 16)).replace(/^/, '')) }
// G5 the cut leaves the frame: the blade is taller than the arm
{ const b = 2, g = 1.3, e = C(18 - b - g), t = -3.2; save('G5-no-limits', poly([0, 0], [9, 0], meet(V(9), e), meet(D(0), e)) + poly(at(C(18 - b), t), at(C(18), t), meet(D(0), C(18)), meet(D(0), C(18 - b)))) }
// G6 the blade ends in a vertical cut
{ const b = 2.6, g = 1.4, e = C(18 - b - g); save('G6-vertical-terminal', poly([0, 0], [9, 0], meet(V(9), e), meet(D(0), e)) + poly(at(C(18 - b), 0), [C(18 - b)(0), 0], [18 - b, -((b) / k)], meet(D(0), C(18)), meet(D(0), C(18 - b)))) }
// G7 heavy: the seam is the only opening, the counter is small
{ const b = 2.6, g = 1.4, e = C(18 - b - g); save('G7-heavy', poly([0, 0], [10.6, 0], meet(D(10.6), e), meet(D(0), e)) + blade(b)) }
// G8 the frame stays upright and whole; the V is cut into its foot
{ const b = 2, g = 1.3, e = C(18 - b - g), l = D(-4.5); save('G8-upright-inner', poly([0, 0], [9, 0], meet(V(9), e), meet(D(0), e)) + poly(at(C(18 - b), 0), at(C(18), 0), [9 + 0, 16], [9 + 0, 16 - b / k])) }
