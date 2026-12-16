// The VYORA "open aperture" mark. Exact geometry, no path booleans: every point is one we chose.
// A lens disc (the O of VYORA). From a focus F on its axis, openings are cut out to the rim: the V, then two rays.
// Angular module m = 1/8 of the opening. The opening is exactly 9 wide for every 16 high.
const rad = (d) => (d * Math.PI) / 180
export const num = (n) => String(Math.round(n * 1000) / 1000 || 0)
export const OPENING = (2 * Math.atan(4.5 / 16) * 180) / Math.PI // 31.417 degrees
export const M = OPENING / 8 // 3.927 degrees
export const FOCUS = 0.2 // height of F above the lowest point of the disc, in radii
export const START = 0.28 // the rays start this far from F, in radii, so the lens stays one piece of metal
/** openings in modules from straight up, clockwise: [from, to, start]; start 0 = at the focus */
export const FULL = [[-4, 4, 0], [8, 10, START], [13, 14, START]]
export const SMALL = [[-4.8, 4.8, 0], [9.4, 12.4, 0.36]] // 17 to 32 px: one ray, wider openings
const p = (q) => q.map(num).join(' ')

export function frame(cx, cy, R) {
  const F = [cx, cy + R * (1 - FOCUS)]
  const rim = (a) => { // where a ray from F at angle a (degrees) meets the rim
    const dx = Math.sin(rad(a)), dy = -Math.cos(rad(a)), oy = F[1] - cy
    const b = dy * oy, t = -b + Math.sqrt(b * b - (oy * oy - R * R))
    return [F[0] + dx * t, F[1] + dy * t]
  }
  const at = (a, d) => [F[0] + Math.sin(rad(a)) * d, F[1] - Math.cos(rad(a)) * d]
  return { F, rim, at }
}
/** The lens: the disc without its openings, one closed path. */
export function lens(cx, cy, R, cuts = FULL) {
  const { F, rim, at } = frame(cx, cy, R), r = num(R)
  let d = ''
  cuts.forEach(([a0, a1, s], i) => {
    d += (i ? `A${r} ${r} 0 0 1 ` : 'M') + p(rim(a0 * M))
    d += s ? `L${p(at(a0 * M, s * R))}A${num(s * R)} ${num(s * R)} 0 0 1 ${p(at(a1 * M, s * R))}` : `L${p(F)}`
    d += `L${p(rim(a1 * M))}`
  })
  return `${d}A${r} ${r} 0 1 1 ${p(rim(cuts[0][0] * M))}Z`
}
/** The light in the openings. trap (degrees) tucks it under the lens, so no hairline shows between the two colours. */
export function light(cx, cy, R, cuts = FULL, trap = 0) {
  const { F, rim, at } = frame(cx, cy, R), r = num(R)
  return cuts.map(([a0, a1, s]) => {
    const [b0, b1] = [a0 * M - trap, a1 * M + trap], s1 = (s - (trap ? 0.012 : 0)) * R
    const foot = s ? `M${p(at(b1, s1))}A${num(s1)} ${num(s1)} 0 0 0 ${p(at(b0, s1))}` : `M${p(trap ? [F[0], F[1] + 0.02 * R] : F)}`
    return `${foot}L${p(rim(b0))}A${r} ${r} 0 0 1 ${p(rim(b1))}Z`
  }).join('')
}
/** height of the V opening, focus to rim corner, for R = 1 */
export const OPENING_HEIGHT = (() => { const { F, rim } = frame(0, 0, 1); return F[1] - rim(4 * M)[1] })()

/** move and scale path data (absolute commands M L Q C A Z) */
export function place(d, x, y, s = 1) {
  return d.replace(/([MLQCA])([^MLQCAZ]*)/g, (_, c, a) => {
    const n = a.match(/-?[\d.]+(?:e-?\d+)?/g).map(Number)
    if (c === 'A') { let o = ''; for (let i = 0; i < n.length; i += 7) o += `A${num(n[i] * s)} ${num(n[i + 1] * s)} ${n.slice(i + 2, i + 5).join(' ')} ${num(n[i + 5] * s + x)} ${num(n[i + 6] * s + y)}`; return o }
    return c + n.map((v, i) => num(v * s + (i % 2 ? y : x))).join(' ')
  })
}
