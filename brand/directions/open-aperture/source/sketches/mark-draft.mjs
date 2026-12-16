// First version of the mark geometry, kept so that the sketches of rounds 6 and 7 can be redrawn. The final one is ../mark.mjs.
const rad = (d) => (d * Math.PI) / 180
export const num = (n) => String(Math.round(n * 1000) / 1000 || 0)
export const NINE_SIXTEEN = (2 * Math.atan(4.5 / 16) * 180) / Math.PI
export function markPath({ cx = 0, cy = 0, R, f, cuts }) {
  const F = [cx, cy + R - f], p = (q) => q.map(num).join(' ')
  const onRim = (a) => { const dx = Math.sin(rad(a)), dy = -Math.cos(rad(a)), oy = F[1] - cy, b = dy * oy, t = -b + Math.sqrt(b * b - (oy * oy - R * R)); return [F[0] + dx * t, F[1] + dy * t] }
  const at = (a, d) => [F[0] + Math.sin(rad(a)) * d, F[1] - Math.cos(rad(a)) * d], cs = [...cuts].sort((a, b) => a[0] - b[0])
  return cs.map(([a0, a1, d = 0], i) => (i ? `A${num(R)} ${num(R)} 0 0 1 ` : 'M') + p(onRim(a0)) + (d > 0 ? `L${p(at(a0, d))}A${num(d)} ${num(d)} 0 0 1 ${p(at(a1, d))}L` : `L${p(F)}L`) + p(onRim(a1))).join('') + `A${num(R)} ${num(R)} 0 1 1 ${p(onRim(cs[0][0]))}Z`
}
