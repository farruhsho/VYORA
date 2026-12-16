// Round 5: the lens returns. The O is the lens, the V is what opens in it. Run from the repo root.
import fs from 'node:fs'
import { pathops } from '../../../../tools/pathops.mjs'
const P = await pathops()
const out = 'brand/directions/open-aperture/tmp/sketches'
fs.mkdirSync(out, { recursive: true })
const INK = '#0A0C10', A = '#F59E1F'
const r = (n) => Math.round(n * 1000) / 1000, rad = (d) => (d * Math.PI) / 180
const circle = (cx, cy, R) => `M${cx - R} ${cy}A${R} ${R} 0 1 1 ${cx + R} ${cy}A${R} ${R} 0 1 1 ${cx - R} ${cy}Z`
const wedge = (p, a0, a1, L = 260) => 'M' + [p, [p[0] + L * Math.sin(rad(a0)), p[1] - L * Math.cos(rad(a0))], [p[0] + L * Math.sin(rad(a1)), p[1] - L * Math.cos(rad(a1))]].map((q) => q.map(r).join(' ')).join('L') + 'Z'
const save = (n, d, dark = true) => fs.writeFileSync(`${out}/${n}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-80 -80 160 160">\n${dark ? `  <path fill="${INK}" d="M-80 -80H80V80H-80Z"/>\n` : ''}${[].concat(d).map((x) => `  <path fill="${dark ? A : INK}" d="${x}"/>`).join('\n')}\n</svg>\n`)
const R = 56, disc = circle(0, 0, R)
const cut = (p, list) => P.subtract(disc, ...list.map(([a, b]) => wedge(p, a, b)))
// slits around a centre opening, each half the one before
const slits = (p, c, gap, n, q = 0.5) => { const l = [[-c / 2, c / 2]]; let w = c, x = c / 2; for (let i = 0; i < n; i++) { w *= q; x += gap; l.push([x, x + w], [-x - w, -x]); x += w } return l }
save('80-blade-and-bands', cut([0, 56], [[-14, 8], [27, 32], [42, 46.5], [52, 80]]))
save('81-open-lens', cut([0, 50], slits([0, 50], 32, 12, 2)))
save('82-open-lens-right', cut([0, 50], [[-16, 16], [28, 35], [46, 49.5]]))
save('83-wide-slits', cut([0, 56], slits([0, 56], 28, 9, 3)))
save('84-focal-point', cut([0, 26], [[-19, 19]]))
save('85-focal-slits', cut([0, 34], slits([0, 34], 38, 15, 2)))
{ // portrait lens
  const e = 'M-42 0A42 60 0 1 1 42 0A42 60 0 1 1 -42 0Z'
  save('86-portrait-lens', P.subtract(e, ...slits([0, 56], 26, 10, 2).map(([a, b]) => wedge([0, 56], a, b))))
}
{ // the V is the light and it leaves the lens: wedge continues above the rim
  const clear = wedge([0, 44], -24, 24)
  save('87-light-leaves', [P.subtract(disc, clear), P.intersect(wedge([0, 32], -15.7, 15.7), 'M-80 -66H80V80H-80Z')])
}
{ // eclipse: lens body with an off-centre disc in front, opened by the V
  const ring = P.subtract(disc, circle(0, 10, 40))
  save('88-eclipse-v', [P.subtract(ring, wedge([0, 46], -24, 24)), P.intersect(circle(0, 10, 36), wedge([0, 46], -16, 16))])
}
{ // symmetric fan on dark
  const ay = 60, ty = -56, W = 104, u = W / 14; let x = -W / 2
  save('89-fan-dark', [1, 2, 4, 2, 1].map((w) => { const d = `M0 ${ay}L${r(x)} ${ty}H${r(x + w * u)}Z`; x += (w + 1) * u; return d }))
}
{ // lens that opens: the two halves hinge at the foot, inner edges straight, one slit each side
  const c = circle(0, 0, 54), th = 13
  const rot = (d, a, p) => { const k = Math.cos(rad(a)), s = Math.sin(rad(a)); return P.transform(d, [k, s, -s, k, p[0] - k * p[0] + s * p[1], p[1] - s * p[0] - k * p[1]]) }
  const L = rot(P.subtract(c, 'M0 -100H100V100H0Z'), -th, [0, 40]), Q = rot(P.subtract(c, 'M0 -100H-100V100H0Z'), th, [0, 40])
  save('90-hinged-inside', [P.subtract(L, wedge([0, 40], -th, th)), P.subtract(Q, wedge([0, 40], -th, th))])
}
{ // V of light only, clipped by the lens circle
  const p = [0, 56]
  save('91-light-in-lens', [[-46, -42], [-34, -26], [-14, 14], [26, 34], [42, 46]].map(([a, b]) => P.intersect(disc, wedge(p, a, b))))
}
