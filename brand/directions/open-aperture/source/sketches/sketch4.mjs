// Round 4 (refinement 2): splay of the light, foot, colour. Run from the repo root.
import fs from 'node:fs'
const out = 'brand/directions/open-aperture/tmp/sketches'
fs.mkdirSync(out, { recursive: true })
const r = (n) => Math.round(n * 1000) / 1000
const poly = (p) => 'M' + p.map((q) => q.map(r).join(' ')).join('L') + 'Z'
const clip = (pts, f) => pts.flatMap((p, i) => { const q = pts[(i + 1) % pts.length], a = f(p), b = f(q), t = a / (a - b)
  const hit = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
  return a >= 0 ? (b >= 0 ? [p] : [p, hit]) : b >= 0 ? [hit] : [] })
const INK = '#0A0C10', W = '#F4F5F8', A = '#F59E1F'
// everything in units u = 10. blade (0,0) (bw,0) (f1,H) (f0,H); source S; seam = horizontal gap to the blade's edge; base = where bands end
function mark({ H = 22, bw = 8, f0 = 11, f1 = 12, start = 15, bands = [4, 2, 1], gap = 1, S = [11, 27], seam = 1, base = H }) {
  const edge = (y) => bw + seam + ((f1 - bw) * y) / H
  let x = start
  const b = bands.map((w) => { const t = [S, [x, 0], [x + w, 0]]; x += w + gap
    return clip(clip(t, ([px, py]) => px - edge(py)), ([, py]) => base - py) })
  return { parts: [[[0, 0], [bw, 0], [f1, H], [f0, H]], ...b], W: x - gap, H }
}
const save = (n, o, cols, bg) => { const m = mark(o), s = 24 / Math.max(m.W, m.H), ox = (32 - m.W * s) / 2, oy = (32 - m.H * s) / 2
  fs.writeFileSync(`${out}/${n}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 320">\n${bg ? `  <path fill="${bg}" d="M0 0H320V320H0Z"/>\n` : ''}${m.parts.map((p, i) => `  <path fill="${cols[i] ?? cols.at(-1)}" d="${poly(p.map(([a, b]) => [(a * s + ox) * 10, (b * s + oy) * 10]))}"/>`).join('\n')}\n</svg>\n`) }
const V = {
  a: { S: [11, 26], start: 15 },
  b: { S: [10, 27], start: 15.5, gap: 1.25, H: 22 },
  c: { S: [9, 25], start: 16, gap: 1.5, H: 21, bw: 8 },
  d: { S: [10.5, 25], start: 15, gap: 1.5, bw: 7, f0: 10, f1: 11.5, H: 21, base: 20 },
  e: { S: [10, 30], start: 15, gap: 1.2, bw: 8, f0: 10.5, f1: 12.5, H: 23, seam: 1.2 },
  f: { S: [8, 24], start: 16.5, gap: 2, bw: 8, f0: 10.6, f1: 11.6, H: 20, seam: 1.2 },
}
for (const [k, o] of Object.entries(V)) save(`6${k}-mono`, o, [INK])
save('7a-two-tone', V.b, [W, A], INK)
save('7b-falloff', V.b, [W, '#FFC766', '#F59E1F', '#AD6505'], INK)
save('7c-amber', V.b, [A], INK)
save('7d-on-light', V.b, [INK, '#D98309'], W)
save('7e-on-amber', V.b, [INK], A)
save('7f-splay', V.f, [W, A], INK)
