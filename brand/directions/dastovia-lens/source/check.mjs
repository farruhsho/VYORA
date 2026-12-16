// Letters must never touch or fuse. clearance(a, b) is the smallest distance between two outlines.
// node brand/directions/dastovia-lens/source/check.mjs prints it for every pair; build.mjs stops if a pair is too close.
import { pathToFileURL } from 'node:url'
const points = (d) => {
  const out = []; let c = [0, 0]
  for (const [, k, a] of d.matchAll(/([MLCQZ])([^MLCQZ]*)/g)) {
    if (k === 'Z') continue
    const n = a.trim().split(/[\s,]+/).map(Number), p = [c]
    for (let i = 0; i < n.length; i += 2) p.push([n[i], n[i + 1]])
    if (k !== 'M') for (let i = 0; i <= 120; i++) { let q = p; const t = i / 120; while (q.length > 1) q = q.slice(1).map((v, j) => [q[j][0] + (v[0] - q[j][0]) * t, q[j][1] + (v[1] - q[j][1]) * t]); out.push(q[0]) }
    c = p.at(-1)
  }
  return out
}
export function clearance(a, b) { let m = Infinity; const B = points(b); for (const p of points(a)) for (const q of B) m = Math.min(m, Math.hypot(p[0] - q[0], p[1] - q[1])); return m }
export const pairs = (w) => w.letters.slice(1).map((l, i) => [`${w.letters[i].id}-${l.id}`, clearance(w.letters[i].d, l.d)])

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const G = await import('./geometry.mjs')
  for (const [n, w] of [['main', G.WORD], ['small', G.WORD_S]]) console.log(n, `${w.width}u, ${(w.width / 160).toFixed(2)}:1 `, pairs(w).map(([p, c]) => `${p} ${c.toFixed(1)}`).join('  '))
}
