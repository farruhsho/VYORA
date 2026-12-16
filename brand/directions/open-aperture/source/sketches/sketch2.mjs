// Round 2: the light that leaves a slit. One broad band, then bands one stop (half) narrower each. Run from the repo root.
import fs from 'node:fs'
import { pathops } from '../../../../tools/pathops.mjs'
const P = await pathops()
const out = 'brand/directions/open-aperture/tmp/sketches'
fs.mkdirSync(out, { recursive: true })
const F = '#0A0C10'
const r = (n) => Math.round(n * 1000) / 1000
const circle = (cx, cy, R) => `M${cx - R} ${cy}A${R} ${R} 0 1 1 ${cx + R} ${cy}A${R} ${R} 0 1 1 ${cx - R} ${cy}Z`
const poly = (...p) => 'M' + p.map((q) => q.map(r).join(' ')).join('L') + 'Z'
const save = (n, parts) => fs.writeFileSync(`${out}/${n}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-70 -70 140 140">\n${parts.map((d) => `  <path fill="${F}" d="${d}"/>`).join('\n')}\n</svg>\n`)
// beams on a flat top line: widths and gaps in units of u, apex at (0, ay), top at ty; ext lengthens the rays past the top line
const beams = (ws, g, { W = 104, ay = 58, ty = -56, ext = 1, apexGap = 0 } = {}) => {
  const total = ws.reduce((a, b) => a + b) + g * (ws.length - 1), u = W / total
  let x = -W / 2
  return ws.map((w) => {
    const a = x, b = x + w * u; x = b + g * u
    const at = (tx) => [tx * ext, ay - (ay - ty) * ext]
    return poly([0, ay], at(a), at(b))
  })
}
const S = [1, 2, 4, 2, 1]
save('21-flat', beams(S, 1))
save('22-arc', beams(S, 1, { ext: 2, W: 100 }).map((d) => P.intersect(d, circle(0, 58, 116))))
save('23-screen', beams(S, 1, { ext: 2, W: 100 }).map((d) => P.subtract(P.intersect(d, 'M-300 -62H300V300H-300Z'), circle(0, -62 - 118, 140))))
{ // each band also one step shorter than its neighbour, longest in the middle
  const b = beams(S, 1, { ext: 2, W: 92 }), L = [84, 101, 120, 101, 84]
  save('24-falloff', b.map((d, i) => P.intersect(d, circle(0, 60, L[i]))))
}
save('25-three-stops', beams([1, 2, 4], 0.7, { W: 104 }))
{ // fan leaves the rim of a lens ring; beams converge on the centre of the ring
  const R = 24, cy = 40
  const fan = beams(S, 1, { ay: cy, ty: -60, W: 100 }).map((d) => P.subtract(d, circle(0, cy, R + 7)))
  save('26-from-the-o', [P.subtract(circle(0, cy, R), circle(0, cy, R - 10)), ...fan])
}
{ // gaps of constant width: no mush at the point
  const W = 108, ay = 60, ty = -56, gap = 5
  const cone = poly([0, ay], [-W / 2, ty], [W / 2, ty])
  const u = W / 14, rays = [-W / 2 + 1.5 * u, -W / 2 + 4.5 * u, W / 2 - 4.5 * u, W / 2 - 1.5 * u].map((x) => P.stroke(`M0 ${ay}L${x * 1.3} ${ay - (ay - ty) * 1.3}`, { width: gap }))
  save('27-even-gaps', [P.subtract(cone, ...rays)])
}
{ // bands inside a lens: apex on the rim
  const R = 56
  save('28-in-the-lens', beams(S, 1, { ext: 3, W: 150, ay: 56, ty: -56 }).map((d) => P.intersect(d, circle(0, 0, R))))
}
{ // a real V: solid left stroke, right stroke breaks into bands
  const ay = 58, ty = -56, t = (a, b) => poly([0, ay], [a, ty], [b, ty])
  save('29-v-with-falloff', [t(-58, -22), t(10, 28), t(34, 43), t(49, 53.5)])
}
{ // V strokes only: the middle band is left dark, light on both sides
  const ay = 58, ty = -56, t = (a, b) => poly([0, ay], [a, ty], [b, ty])
  save('30-v-of-light', [t(-56, -50), t(-43, -18), t(18, 43), t(50, 56)])
}
{ // asymmetric opening: narrow angle, one blade still closing (4 stops), arc top
  const b = beams([0.5, 1, 2, 4], 0.6, { ext: 2, W: 88 })
  save('31-opening', b.map((d) => P.intersect(d, 'M-300 -58H300V300H-300Z')))
}
{ // crossed light: V above, its spill below, pinched at the slit
  const up = beams(S, 1, { ay: 20, ty: -58, W: 100 })
  save('32-slit-and-spill', [...up.map((d) => P.subtract(d, 'M-300 10H300V300H-300Z')), 'M-30 16H30V24H-30Z'])
}
