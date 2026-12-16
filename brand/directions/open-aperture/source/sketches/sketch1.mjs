// Round 1: ten quick symbol ideas for "open-aperture". Run from the repo root.
import fs from 'node:fs'
import { pathops } from '../../../../tools/pathops.mjs'
const P = await pathops()
const out = 'brand/directions/open-aperture/tmp/sketches'
fs.mkdirSync(out, { recursive: true })
const F = '#0A0C10', A = '#F59E1F'
const r = (n) => Math.round(n * 1000) / 1000
const rad = (d) => (d * Math.PI) / 180
const circle = (cx, cy, R) => `M${cx - R} ${cy}A${R} ${R} 0 1 1 ${cx + R} ${cy}A${R} ${R} 0 1 1 ${cx - R} ${cy}Z`
const poly = (...p) => 'M' + p.map((q) => q.map(r).join(' ')).join('L') + 'Z'
const save = (n, parts) => fs.writeFileSync(`${out}/${n}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-70 -70 140 140">\n${parts.map(([d, f]) => `  <path fill="${f ?? F}" d="${d}"/>`).join('\n')}\n</svg>\n`)
// wedge from point p, angles a0..a1 measured from straight up (deg, + = right), length L
const wedge = (p, a0, a1, L) => poly(p, [p[0] + L * Math.sin(rad(a0)), p[1] - L * Math.cos(rad(a0))], [p[0] + L * Math.sin(rad(a1)), p[1] - L * Math.cos(rad(a1))])
const half = poly([-200, -56], [200, -56], [200, 56], [-200, 56])

// 01 hinged disc: a lens disc split on its axis, hinged at the base, opened so the light wedge is 9 wide by 16 high
{
  const R = 46, th = Math.atan(4.5 / 16)
  const hinge = [0, 52]
  const c = Math.cos(th), s = Math.sin(th)
  const L = P.subtract(circle(0, hinge[1] - R, R), 'M0 -200H200V200H0Z'), Rr = P.subtract(circle(0, hinge[1] - R, R), 'M0 -200H-200V200H0Z')
  const rot = (d, sg) => { // rotate about the hinge
    const a = c, b = sg * s
    return P.transform(d, [a, b, -b, a, hinge[0] - a * hinge[0] + b * hinge[1], hinge[1] - b * hinge[0] - a * hinge[1]])
  }
  save('01-hinged-disc', [[rot(L, -1)], [rot(Rr, 1)]])
}
// 02 f-stop fan: beams from one point, each twice the light of the last
{
  const p = [0, 60], gap = 3.4, w = [2, 4, 8, 16]; let a = -(w.reduce((x, y) => x + y) + gap * 3) / 2
  const parts = []
  for (const x of w) { parts.push([P.intersect(wedge(p, a, a + x, 300), half)]); a += x + gap }
  save('02-fstop-fan', parts)
}
// 03 two-blade iris: V and Y in one disc
{
  const disc = circle(0, 0, 56), t = 30
  const cut1 = P.stroke(`M${60 * Math.sin(rad(t)) * 1.2 + 4} -80L${-44} 74`, { width: 7 })
  const cut2 = P.stroke('M-44 -74L-2 4', { width: 7 })
  save('03-two-blade-iris', [[P.subtract(disc, cut1, cut2)]])
}
// 04 premiere beams: two searchlights from one lamp, the second wide open
{
  const p = [0, 58]
  save('04-premiere-beams', [[P.intersect(wedge([-3, 58], -33, -20, 300), half)], [P.intersect(wedge([3, 58], 2, 33, 300), half)]])
}
// 05 slit to frame: the same slit, opened stop by stop, until it is a 9:16 frame
{
  const h = 112, w = [3, 6, 12, 24, 48], g = 6; let x = -(w.reduce((a, b) => a + b) + g * 4) / 2
  save('05-slit-to-frame', w.map((k) => { const d = `M${x} -56H${x + k}V56H${x}Z`; x += k + g; return [d] }))
}
// 06 ring with a beam that leaves it
{
  const ring = P.subtract(circle(0, 8, 46), circle(0, 8, 31))
  const b = wedge([0, 8], -27, 27, 300), clear = wedge([0, 25], -27, 27, 300)
  save('06-ring-and-beam', [[P.subtract(ring, clear)], [P.intersect(b, poly([-200, -58], [200, -58], [200, 60], [-200, 60]))]])
}
// 07 light between two discs: the cusp above their touching point
{
  const R = 92
  const field = poly([-46, -56], [46, -56], [46, 58], [-46, 58])
  save('07-light-between', [[P.subtract(field, circle(-R - 2, 30, R), circle(R + 2, 30, R))]])
}
// 08 blade V: two iris blades, the right one tucked over the left
{
  const bl = (sg) => `M${sg * 52} -54L${sg * 22} -54L${sg * -8} 56A190 190 0 0 ${sg > 0 ? 0 : 1} ${sg * 52} -54Z`
  const R1 = bl(1), L1 = bl(-1)
  save('08-blade-v', [[R1], [P.subtract(L1, P.union(R1, P.stroke('M22 -54L-8 56', { width: 10 })))]])
}
// 09 door of light: a 9:16 opening and the light it throws
{
  save('09-open-door', [['M-18 -58H18V6H-18Z'], [poly([-18, 12], [18, 12], [46, 58], [-46, 58])]])
}
// 10 crossed blades over a lens: the opening is a V, the disc goes beyond the 9:16 frame
{
  const frame = 'M-31.5 -56H31.5V56H-31.5Z'
  const light = P.intersect(frame, wedge([0, 50], -27, 27, 300))
  save('10-frame-and-wedge', [[P.subtract(frame, wedge([0, 50], -24, 24, 300))], [P.intersect(P.intersect(frame, wedge([0, 34], -24, 24, 300)), circle(0, -56, 72)), A]])
}
// 11 stacked stops: a V of three lens arcs, light leaving a point in waves of growing thickness
{
  const p = [0, 58], cone = wedge(p, -29, 29, 400)
  const band = (r0, r1) => P.intersect(P.subtract(circle(...p, r1), circle(...p, r0)), cone)
  save('11-growing-waves', [[band(16, 22)], [band(30, 42)], [band(52, 76)], [band(88, 116)]])
}
// 12 split beam: cone with a dark slit leaning through it, as if a blade is still moving
{
  const cone = P.intersect(wedge([0, 60], -31, 31, 300), half)
  save('12-moving-blade', [[P.subtract(cone, wedge([-6, 66], -20, -10, 300))]])
}
