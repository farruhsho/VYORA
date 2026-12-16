// Broad-pen geometry: a stroke is the area swept by a straight nib that never turns.
// Straight runs give parallelograms, curves give two parallel copies of the same curve, so every outline stays exact.
export const n2 = (v) => Math.round(v * 1000) / 1000 || 0
export const pt = (p) => `${n2(p[0])} ${n2(p[1])}`
export const add = (p, q, k = 1) => [p[0] + q[0] * k, p[1] + q[1] * k]
export const sub = (p, q) => [p[0] - q[0], p[1] - q[1]]
export const cross = (p, q) => p[0] * q[1] - p[1] * q[0]
export const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
export const poly = (...pts) => 'M' + pts.map(pt).join('L') + 'Z'
/** nib vector: width w held at angle deg above the horizontal (screen y points down) */
export const nib = (w, deg) => [w * Math.cos((deg * Math.PI) / 180), -w * Math.sin((deg * Math.PI) / 180)]
/** sweep the nib along a straight run p to q */
export const line = (p, q, n) => poly(add(p, n, -0.5), add(q, n, -0.5), add(q, n, 0.5), add(p, n, 0.5))
const split = ([a, b, c, d], t) => { const ab = lerp(a, b, t), bc = lerp(b, c, t), cd = lerp(c, d, t), x = lerp(ab, bc, t), y = lerp(bc, cd, t), m = lerp(x, y, t); return [[a, ab, x, m], [m, y, cd, d]] }
/** sweep the nib along one cubic; cut where the curve runs parallel to the nib. Returns an array of paths to union. */
export const curve = (c, n) => {
  const d = [sub(c[1], c[0]), sub(c[2], c[1]), sub(c[3], c[2])].map((v) => cross(v, n))
  const A = d[0] - 2 * d[1] + d[2], B = 2 * (d[1] - d[0]), C = d[0], ts = []
  if (Math.abs(A) < 1e-9) { if (Math.abs(B) > 1e-9) ts.push(-C / B) } else { const D = B * B - 4 * A * C; if (D > 0) for (const s of [1, -1]) ts.push((-B + s * Math.sqrt(D)) / (2 * A)) }
  let pieces = [], rest = c, last = 0
  for (const t of ts.filter((t) => t > 0.001 && t < 0.999).sort((a, b) => a - b)) { const [l, r] = split(rest, (t - last) / (1 - last)); pieces.push(l); rest = r; last = t }
  pieces.push(rest)
  return pieces.map(([a, b, e, f]) => { const m = (p) => pt(add(p, n, -0.5)), q = (p) => pt(add(p, n, 0.5)); return `M${m(a)}C${m(b)} ${m(e)} ${m(f)}L${q(f)}C${q(e)} ${q(b)} ${q(a)}Z` })
}
/** rhombic dot: half diagonals a (across) and b (down) */
export const rhomb = ([x, y], a, b) => poly([x, y - b], [x + a, y], [x, y + b], [x - a, y])
export const circle = ([x, y], r) => { const k = r * 0.5522847; return `M${n2(x + r)} ${n2(y)}C${n2(x + r)} ${n2(y + k)} ${n2(x + k)} ${n2(y + r)} ${n2(x)} ${n2(y + r)}C${n2(x - k)} ${n2(y + r)} ${n2(x - r)} ${n2(y + k)} ${n2(x - r)} ${n2(y)}C${n2(x - r)} ${n2(y - k)} ${n2(x - k)} ${n2(y - r)} ${n2(x)} ${n2(y - r)}C${n2(x + k)} ${n2(y - r)} ${n2(x + r)} ${n2(y - k)} ${n2(x + r)} ${n2(y)}Z` }
