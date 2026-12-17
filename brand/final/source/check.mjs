// Measures the spacing. clearance = smallest distance between two letters. white = mean white between two letters from cap line to baseline,
// each row counted up to 60u, because the eye does not see all of a deep bay (the open side of A, V, T). cv = how uneven the whites are.
// node brand/final/source/check.mjs
import { pathToFileURL } from 'node:url'
const segs = (d) => {
  const out = []; let c = [0, 0], s = c
  for (const [, k, a] of d.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
    if (k === 'Z') { out.push([c, s]); c = s; continue }
    const n = a.trim().split(/[\s,]+/).map(Number), p = [c]
    for (let i = 0; i < n.length; i += 2) p.push([n[i], n[i + 1]])
    if (k === 'M') s = p.at(-1); else out.push(p)
    c = p.at(-1)
  }
  return out
}
const points = (d, n = 120) => segs(d).flatMap((p) => Array.from({ length: n + 1 }, (_, i) => { let q = p; const t = i / n; while (q.length > 1) q = q.slice(1).map((v, j) => [q[j][0] + (v[0] - q[j][0]) * t, q[j][1] + (v[1] - q[j][1]) * t]); return q[0] }))
export function clearance(a, b) { let m = Infinity; const B = points(b); for (const p of points(a)) for (const q of B) m = Math.min(m, Math.hypot(p[0] - q[0], p[1] - q[1])); return m }
const profile = (d, side) => { const row = Array(161).fill(null); for (const [x, y] of points(d, 400)) { const i = Math.round(y); if (i < 0 || i > 160) continue; row[i] = row[i] === null ? x : side > 0 ? Math.max(row[i], x) : Math.min(row[i], x) } let last = row.find((v) => v !== null); return row.map((v) => (last = v ?? last)) }
export function white(a, b, deep = 60) { const r = profile(a, 1), l = profile(b, -1); return r.reduce((s, v, i) => s + Math.min(deep, l[i] - v), 0) / 161 }
export const pairs = (w) => w.letters.slice(1).map((l, i) => [`${w.letters[i].id}-${l.id}`, clearance(w.letters[i].d, l.d), white(w.letters[i].d, l.d)])
export const report = (n, w) => { const p = pairs(w), m = p.reduce((s, q) => s + q[2], 0) / p.length, cv = Math.sqrt(p.reduce((s, q) => s + (q[2] - m) ** 2, 0) / p.length) / m; return `${n}: ${w.width}u, ${(w.width / 160).toFixed(2)}:1, mean white ${m.toFixed(1)}u, cv ${cv.toFixed(2)}\n  ` + p.map(([k, c, q]) => `${k} ${c.toFixed(1)}/${q.toFixed(1)}`).join('  ') }
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const G = await import('./geometry.mjs')
  for (const [n, w] of Object.entries({ main: G.WORD, small: G.WORD_S })) if (w) console.log(report(n, w))
}
