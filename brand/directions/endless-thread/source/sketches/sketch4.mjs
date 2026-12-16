// Round 4 = first refinement of "descent" on the 9:16 grid (u = 1/16 of the V's height).
import fs from 'node:fs'
import { fillet, outline } from '../thread.mjs'
fs.mkdirSync(new URL('r4/', import.meta.url), { recursive: true })
const s = 9 / 16, L = Math.hypot(s, 1), A = '#0A0C10', B = '#E8452A'
export function mark({ w = 5, t = 3, r = 2, rv = 2, tail = null, hair = false, two = false, k = 6 }) {
  const end = tail ?? 16 + w / s, T = t / 2, x = (y) => s * (16 - y)
  let segs
  if (!hair) segs = fillet([[-x(-2), -2], [0, 16, rv], [x(T), T, r], [x(T) + w, T, r], [x(end + 2) + w, end + 2]])
  else { // half circle tangent to both strands, its outer edge touching the top line
    const R = w / L / 2, n = [1 / L, s / L]                 // n: from the V's arm towards the tail
    const cy = R + T, cx = x(cy) + w / 2, p = [cx - n[0] * R, cy - n[1] * R], q = [cx + n[0] * R, cy + n[1] * R]
    segs = [...fillet([[-x(-2), -2], [0, 16, rv], p]), { t: 'A', a: p, b: q, r: R, sweep: 1 }, { t: 'L', a: q, b: [x(end + 2) + w, end + 2] }]
  }
  const K = (S) => S.map((g) => ({ ...g, a: g.a.map((v) => v * k), b: g.b.map((v) => v * k), r: g.r && g.r * k }))
  const body = `<path fill="${A}" d="${outline(K(segs), t * k, { start: { y: 0 }, end: { y: end * k } })}"/>`
  return { body, end }
}
const save = (name, o) => { const { body, end } = mark(o), k = 6; fs.writeFileSync(new URL(`r4/${name}.svg`, import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${[-11.5 * k, -0.5 * k, 28 * k, (end + 1) * k].join(' ')}">${body}</svg>`) }
save('a-w5-t3', {})
save('b-w5-t3-hairpin', { hair: true })
save('c-w4.5-t3-tail24', { w: 4.5, tail: 24 })
save('d-w5-t3.25-tail23', { t: 3.25, tail: 23 })
save('e-hairpin-t3.4-w5.4', { hair: true, t: 3.4, w: 5.4, rv: 2.3 })
save('f-tail21', { t: 3.25, w: 5.2, tail: 21.5 })
save('g-round-vertex', { t: 3.2, w: 5.2, rv: 3.4, r: 2 })
save('h-light', { t: 2.2, w: 4.5, r: 1.7, rv: 1.7 })
