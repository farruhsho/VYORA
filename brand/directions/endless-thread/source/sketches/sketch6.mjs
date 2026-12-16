// Wordmark sketches. Letters start as Inter outlines (wght 560); V, Y and A are then re-cut.
import fs from 'node:fs'
import { fillet, outline } from '../thread.mjs'
import { pathops } from '../../../../tools/pathops.mjs'
const P = await pathops(), dir = new URL('r6/', import.meta.url); fs.mkdirSync(dir, { recursive: true })
const G = Object.fromEntries(JSON.parse(fs.readFileSync(new URL('../inter-560-vyora.json', import.meta.url))).glyphs.map((g) => [g.char, g]))
for (const g of Object.values(G)) console.log(g.char, g.bounds, g.d.length < 500 ? g.d : '')
const at = (d, x) => { const [x0] = P.bounds(d); return P.transform(d, [1, 0, 0, 1, x - x0, 0]) }
const cos = (s) => 1 / Math.hypot(s, 1)
const V = (s, t, r, H = 100) => { const h = t / cos(s) / 2, yv = -H + (H - 0) ; // outer faces meet the baseline before rounding
  const c = h / s // centre vertex sits above the outer vertex
  const drop = r ? (r + t / 2) * (1 / Math.sin(Math.atan(s)) - 1) : 0 // rounding lifts the base, lower the vertex to sit on the baseline
  const y = -c + drop + 0.6
  return outline(fillet([[-s * (H + y + 20), -H - 20], [0, y, r], [s * (H + y + 20), -H - 20]]), t, { start: { y: -H }, end: { y: -H } }) }
const flip = (d) => P.transform(d, [1, 0, 0, -1, 0, -100])
const Y = (s, t, jy, r = 0) => { const h = t / cos(s)
  const long = `M0 0H${h}L${h + 100 * s} -100H${100 * s}Z`, jx = (y) => -y * s + h / 2
  const arm = `M${jx(jy) - h / 2} ${jy}H${jx(jy) + h / 2}L${jx(jy) + h / 2 - s * (100 + jy)} -100h${-h}Z`
  return P.union(long, arm) }
const set = (name, parts, gaps) => { let x = 0, ds = []; parts.forEach((d, i) => { const g = at(d, x); ds.push(g); x = P.bounds(g)[2] + (gaps[i] ?? 0) }); const b = P.bounds(ds.join('')); fs.writeFileSync(new URL(`${name}.svg`, dir), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b[0] - 4} ${b[1] - 4} ${b[2] - b[0] + 8} ${b[3] - b[1] + 8}"><path d="${ds.join('')}"/></svg>`) }
const O = G.O.d, R = G.R.d, A = G.A.d, t = 16.4, s = 9 / 16, si = 0.366
const bar = (d, s, t, y) => P.union(d, P.subtract(`M-200 ${y - t / 2}H200V${y + t / 2}H-200Z`, `M0 -100L${s * 100 + 2} 0V${400}H300V-300H0ZM0 -100L${-s * 100 - 2} 0V400H-300V-300H0Z`))
const ring = P.subtract('M0 -50A51 51 0 1 1 102 -50A51 51 0 1 1 0 -50Z', `M${t} -50A${51 - t} ${51 - t} 0 1 1 ${102 - t} -50A${51 - t} ${51 - t} 0 1 1 ${t} -50Z`)
set('w0-inter-plain', [G.V.d, G.Y.d, O, R, A], [12, 10, 18, 10])
set('w1-y-runs', [V(si, t, 12), Y(s, t, -44), O, R, A], [2, 4, 18, 10])
set('w2-y-runs-round-a', [V(si, t, 12), Y(s, t, -44), O, R, bar(flip(V(si, t, 12)), si, 15, -27)], [2, 4, 18, 12])
set('w3-wide-916', [V(s, t, 12), Y(s, t, -44), ring, R, bar(flip(V(s, t, 12)), s, 15, -25)], [-12, -2, 18, 4])
// joined: V goes over the top into the Y
{ const w = 24, sv = si, T = t / 2, r = 11, c = -8 - 14
  const path = fillet([[-sv * 120, -120 + 0], [0, -4, 12], [sv * (100 - 4 - T), -100 + T, r], [sv * (100 - 4 - T) + w, -100 + T, r], [sv * (100 - 4 - T) + w + s * 48, -100 + T + 48]])
  const left = outline(path, t, { start: { y: -100 } })
  const jx = sv * (96 - T) + w + s * 46, stem = `M${jx - T} 0V-46H${jx + T}V0Z`, right = `M${jx - 9.4} -38L${jx + s * 64 - 9.4} -100h18.8L${jx + 9.4} -38Z`
  set('w4-vy-joined', [P.union(left, stem, right), O, R, A], [6, 18, 10]) }
set('w5-y-runs-inter-a', [G.V.d, Y(s, t, -44), O, R, A], [2, 4, 18, 10])
