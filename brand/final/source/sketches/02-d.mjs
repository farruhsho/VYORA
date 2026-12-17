// Round 2: the straight-backed cut with the weight of the stem brought down to the other letters; its box is exactly 9:16 (84.4 x 150u).
import * as L from '../../../directions/dastovia-lens/source/geometry.mjs'
import { block, knife } from './01-d.mjs'
import { sheet } from './lib.mjs'
const P = L.P
/** bulge of the front arc, found so that the opening is exactly `w` wide */
const fit = (ax, top, lean, gap, w) => { let lo = 10, hi = 90; for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2, b = P.bounds(P.intersect(knife(ax, top, lean, gap, m), 'M-50 0H300V160H-50Z')); const ww = (b.width ?? b[2] - b[0]); if (ww < w) lo = m; else hi = m } return (lo + hi) / 2 }
const mk = (cx, wst, ax, lean, gap, w = 84.375) => { const s = fit(ax, 10, lean, gap, w); return [P.subtract(block(cx, wst), knife(ax, 10, lean, gap, s)), cx + 80, s] }
const arc = (x0, y0, x1, y1, s) => { const h = Math.hypot(x1 - x0, y1 - y0); return (h * h / 4 + s * s) / (2 * s) }
const bow = (ax, top, lean, gap, s, b) => { const xb = ax - lean, xf = xb + gap, R = arc(ax, top, xf, 160, s), Q = arc(ax, top, xb, 160, b); return `M${ax} ${top}A${R} ${R} 0 0 1 ${xf} 160L${xf} 166L${xb} 166L${xb} 160A${Q} ${Q} 0 0 1 ${ax} ${top}Z` }
const D = {
  'a 1:3, apex 86': mk(82, 13, 86, 50, 14),
  'b 1:3.5': mk(82, 13, 84, 43, 14),
  'c 1:4': mk(82, 13, 82, 37.5, 14),
  'd 1:3.5 narrow': mk(80, 13, 84, 43, 14, 80),
  'e bowed back 5': [P.subtract(block(82, 13), bow(86, 10, 42, 14, 50, 5)), 162],
  'f bowed back 9': [P.subtract(block(82, 13), bow(86, 10, 36, 14, 50, 9)), 162],
  'g flat lens (01-c)': [P.subtract(block(92, 11), bow(84, 10, 6, 12, 52, 24)), 172],
  'h 1:3 gap 18': mk(82, 13, 87, 50, 18),
}
for (const [k, v] of Object.entries(D)) console.log(k, v[2])
export { D }
const cells = Object.entries(D).map(([label, [d, w]]) => ({ label, d, box: [0, 0, w, 160] }))
await sheet('02-d.png', cells, { small: [48, 32, 24, 16] })
const words = Object.entries(D).map(([label, [d, w]]) => { const ls = L.WORD.letters, off = w - 176; return { label, d: d + ls.slice(1).map((l) => L.place(l.d, off)).join(''), box: [0, -3, L.WORD.width + off, 166] } })
await sheet('02-d-in-word.png', words, { cols: 2, w: 900, h: 230, pad: 44 })
