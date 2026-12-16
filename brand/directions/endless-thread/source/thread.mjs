// The Endless Thread geometry: a centre line made only of straight runs and tangent circular arcs,
// and its exact outline (every offset of a line is a line, every offset of an arc is an arc).
const r3 = (n) => Math.round(n * 1000) / 1000 || 0
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]], len = (v) => Math.hypot(...v)
const unit = (v) => { const l = len(v); return [v[0] / l, v[1] / l] }

/** points: [x, y, r] with r the fillet radius at that corner. Returns segments {t:'L'|'A', a, b, r, sweep}. closed joins the last to the first. */
export function fillet(points, closed = false) {
  const n = points.length, corner = points.map((p, i) => {
    if (!closed && (i === 0 || i === n - 1)) return { in: p, out: p }
    const prev = points[(i - 1 + n) % n], next = points[(i + 1) % n], r = p[2] ?? 0
    if (!r) return { in: p, out: p }
    const u = unit(sub(prev, p)), v = unit(sub(next, p))
    const ang = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))), d = r / Math.tan(ang / 2)
    const cross = (p[0] - prev[0]) * (next[1] - p[1]) - (p[1] - prev[1]) * (next[0] - p[0])
    return { in: [p[0] + u[0] * d, p[1] + u[1] * d], out: [p[0] + v[0] * d, p[1] + v[1] * d], r, sweep: cross > 0 ? 1 : 0, d }
  })
  const segs = []
  for (let i = 0; i < n; i++) {
    const c = corner[i]
    if (c.r) segs.push({ t: 'A', a: c.in, b: c.out, r: c.r, sweep: c.sweep })
    if (i < n - 1 || closed) {
      const e = corner[(i + 1) % n]
      if (len(sub(c.out, e.in)) > 1e-6) segs.push({ t: 'L', a: c.out, b: e.in })
    }
  }
  return segs
}
const P = (p) => `${r3(p[0])} ${r3(p[1])}`
export const toPath = (segs, closed = false) => `M${P(segs[0].a)}` + segs.map((s) => (s.t === 'L' ? `L${P(s.b)}` : `A${r3(s.r)} ${r3(s.r)} 0 0 ${s.sweep} ${P(s.b)}`)).join('') + (closed ? 'Z' : '')
export const line = (points, closed) => toPath(fillet(points, closed), closed)

// ---------------------------------------------------------------- exact outline of a thread
/** One offset side of the centre line. d > 0 is the right-hand side of travel (SVG y points down). */
function side(segs, d) {
  return segs.map((s) => {
    if (s.t === 'L') { const u = unit(sub(s.b, s.a)), n = [-u[1] * d, u[0] * d]; return { ...s, a: [s.a[0] + n[0], s.a[1] + n[1]], b: [s.b[0] + n[0], s.b[1] + n[1]] } }
    const r = s.sweep ? s.r - d : s.r + d // sweep 1 turns right, so the right side is the inside
    if (r < -1e-6) throw new Error(`stroke too wide for the turn: radius ${s.r}, offset ${d}`)
    const c = centre(s), k = r / s.r
    return { ...s, r, a: [c[0] + (s.a[0] - c[0]) * k, c[1] + (s.a[1] - c[1]) * k], b: [c[0] + (s.b[0] - c[0]) * k, c[1] + (s.b[1] - c[1]) * k] }
  })
}
export function centre({ a, b, r, sweep }) {
  const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], v = sub(b, a), h = Math.sqrt(Math.max(0, r * r - (len(v) / 2) ** 2)), u = unit(v)
  return sweep ? [m[0] - u[1] * h, m[1] + u[0] * h] : [m[0] + u[1] * h, m[1] - u[0] * h]
}
const atY = (s, y) => [s.a[0] + ((y - s.a[1]) / (s.b[1] - s.a[1])) * (s.b[0] - s.a[0]), y]
const seg = (s) => (s.t === 'L' ? `L${P(s.b)}` : s.r < 1e-6 ? '' : `A${r3(s.r)} ${r3(s.r)} 0 0 ${s.sweep} ${P(s.b)}`)
const back = (s) => ({ ...s, a: s.b, b: s.a, sweep: s.sweep ? 0 : 1 })
/** Closed outline of the thread. start/end: {y} cuts that end along a horizontal line; {pts:[right,left]} ends on two given points; nothing = square cut. */
export function outline(segs, t, { start, end } = {}) {
  const R = side(segs, t / 2), L = side(segs, -t / 2), last = segs.length - 1
  const fix = (S, i) => {
    if (start?.y != null) S[0] = { ...S[0], a: atY(S[0], start.y) }
    if (end?.y != null) S[last] = { ...S[last], b: atY(S[last], end.y) }
    if (start?.pts) S[0] = { ...S[0], a: start.pts[i] }
    if (end?.pts) S[last] = { ...S[last], b: end.pts[i] }
  }
  fix(R, 0); fix(L, 1)
  return `M${P(R[0].a)}` + R.map(seg).join('') + `L${P(L[last].b)}` + L.slice().reverse().map(back).map(seg).join('') + 'Z'
}
