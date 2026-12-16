// Round 5 = second refinement: 3:4 tail, two-colour split on the slit line, grounds, icons that let the line run through.
import fs from 'node:fs'
import { fillet, outline } from '../thread.mjs'
const dir = new URL('r5/', import.meta.url); fs.mkdirSync(dir, { recursive: true })
const s = 9 / 16, L = Math.hypot(s, 1)
/** returns {v, tail, all} path data; y0/y1 = where the line is cut above and below */
export function mark({ w = 5.2, t = 3.2, rv = 2, y0 = 0, y1 = 64 / 3, k = 6 } = {}) {
  const T = t / 2, x = (y) => s * (16 - y), R = w / L / 2, n = [1 / L, s / L]
  const cy = R + T, cx = x(cy) + w / 2, p = [cx - n[0] * R, cy - n[1] * R], q = [cx + n[0] * R, cy + n[1] * R]
  const a = fillet([[-x(y0 - 2), y0 - 2], [0, 16, rv], p]), z = { t: 'L', a: q, b: [x(y1 + 2) + w, y1 + 2] }
  // the split: the slit's own centre line, carried up through the turn
  const c = [cx, cy], up = [s / L, -1 / L], o = [c[0] + up[0] * (R + T), c[1] + up[1] * (R + T)], i = [c[0] + up[0] * (R - T), c[1] + up[1] * (R - T)], m = [c[0] + up[0] * R, c[1] + up[1] * R]
  const K = (S) => S.map((g) => ({ ...g, a: g.a.map((v) => v * k), b: g.b.map((v) => v * k), r: g.r && g.r * k })), S = (p) => p.map((v) => v * k)
  const A1 = { t: 'A', a: p, b: m, r: R, sweep: 1 }, A2 = { t: 'A', a: m, b: q, r: R, sweep: 1 }
  return {
    all: outline(K([...a, A1, A2, z]), t * k, { start: { y: y0 * k }, end: { y: y1 * k } }),
    v: outline(K([...a, A1]), t * k, { start: { y: y0 * k }, end: { pts: [S(i), S(o)] } }),
    tail: outline(K([A2, z]), t * k, { start: { pts: [S(i), S(o)] }, end: { y: y1 * k } }),
  }
}
const save = (name, body, vb = '-70 -6 174 142') => fs.writeFileSync(new URL(`${name}.svg`, dir), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${body}</svg>`)
const pair = (m, a, b) => `<path fill="${a}" d="${m.v}"/><path fill="${b}" d="${m.tail}"/>`
const bg = (c) => `<rect x="-70" y="-6" width="174" height="142" fill="${c}"/>`
const IV = '#F7EFE4', RED = '#FF5A3C'
save('a-mono', `<path d="${mark().all}"/>`)
save('b-mono-t3', `<path d="${mark({ t: 3, w: 5 }).all}"/>`)
save('c-two-tone-light', bg('#F7EFE4') + pair(mark(), '#1A0A10', '#D13A1E'))
save('d-two-tone-night', bg('#0F0A0D') + pair(mark(), IV, RED))
save('e-two-tone-velvet', bg('#3D0A1A') + pair(mark(), IV, RED))
const icon = (name, c, m, sc, dx, dy, r = 46) => save(name, `<defs><clipPath id="i"><rect width="200" height="200" rx="${r}"/></clipPath></defs><g clip-path="url(#i)"><rect width="200" height="200" fill="${c}"/><g transform="translate(${dx} ${dy}) scale(${sc})">${m}</g></g>`, '0 0 200 200')
icon('f-icon-centred', '#3D0A1A', pair(mark(), IV, RED), 0.98, 88, 38)
icon('g-icon-tail-runs', '#3D0A1A', pair(mark({ y1: 40 }), IV, RED), 1.02, 88, 50)
icon('h-icon-line-through', '#3D0A1A', pair(mark({ y0: -12, y1: 40 }), IV, RED), 1.02, 88, 50)
icon('i-icon-night-through', '#0F0A0D', pair(mark({ y0: -12, y1: 40 }), IV, RED), 1.02, 88, 50)
icon('j-icon-red-ground', '#E8432A', pair(mark({ y0: -12, y1: 40 }), '#FFF8EE', '#2A0710'), 1.02, 88, 50)
icon('k-icon-bold', '#3D0A1A', pair(mark({ t: 3.7, w: 6, rv: 2.2, y0: -12, y1: 40 }), IV, RED), 1.0, 84, 50)
icon('l-favicon-wide-gap', '#3D0A1A', pair(mark({ t: 3.6, w: 6.8, rv: 2.2, y1: 40 }), IV, RED), 1.22, 82, 34)
