import fs from 'node:fs'
import { fillet, outline } from '../thread.mjs'
import { pathops } from '../../../../tools/pathops.mjs'
import { mark } from './sketch5.mjs'
const P = await pathops(), dir = new URL('r7/', import.meta.url); fs.mkdirSync(dir, { recursive: true })
const G = Object.fromEntries(JSON.parse(fs.readFileSync(new URL('../inter-560-vyora.json', import.meta.url))).glyphs.map((g) => [g.char, g]))
const at = (d, x) => { const [x0] = P.bounds(d); return P.transform(d, [1, 0, 0, 1, x - x0, 0]) }
const cos = (s) => 1 / Math.hypot(s, 1)
const V = (s, t, r, H = 100) => { const c = t / cos(s) / 2 / s, drop = (r + t / 2) * (1 / Math.sin(Math.atan(s)) - 1), y = -c + drop + 0.8
  return outline(fillet([[-s * (H + y + 20), -H - 20], [0, y, r], [s * (H + y + 20), -H - 20]]), t, { start: { y: -H }, end: { y: -H } }) }
const flip = (d) => P.transform(d, [1, 0, 0, -1, 0, -100])
const Y = (s, t, jy) => { const h = t / cos(s), jx = -jy * s + h / 2
  return P.union(`M0 0H${h}L${h + 100 * s} -100H${100 * s}Z`, `M${jx - h / 2} ${jy}H${jx + h / 2}L${jx + h / 2 - s * (100 + jy)} -100h${-h}Z`) }
const Abar = (s, t, r, b, y) => { const a = flip(V(s, t, r)); const c = 100 * s + 4; return P.union(a, P.intersect(`M-200 ${y - b / 2}H200V${y + b / 2}H-200Z`, `M0 -92L${c * .95} 0H${-c * .95}Z`)) }
const shift = (d, x0, dx) => d.replace(/([A-Z])([^A-Z]*)/g, (_, c, a) => { const v = a.trim().split(/[ ,]+/).filter(Boolean).map(Number); if (c === 'H') return c + (v[0] > x0 ? v[0] + dx : v[0]); if (c === 'V') return c + v[0]; return c + v.map((n, i) => (i % 2 === 0 && n > x0 ? n + dx : n)).join(' ') })
const rx = G.R.bounds[0]
const word = (parts, gaps) => { let x = 0, ds = []; parts.forEach((d, i) => { const g = at(d, x); ds.push(g); x = P.bounds(g)[2] + (gaps[i] ?? 0) }); return ds.join('') }
const t = 16.4, s = 9 / 16, si = 0.366
const O = (w, t) => { const r = w / 2, e = 1.2, ry = 50 + e, k = (rx, ry) => `M${r - rx} -50A${rx} ${ry} 0 1 1 ${r + rx} -50A${rx} ${ry} 0 1 1 ${r - rx} -50Z`; return P.subtract(k(r, ry), k(r - t, ry - t + 1)) }
const W = {
  a: word([V(si, t, 12), Y(s, t, -44), G.O.d, G.R.d, G.A.d], [8, 6, 18, 10]),
  b: word([V(si, t, 12), Y(s, t, -44), G.O.d, G.R.d, Abar(si, t, 12, 14, -28)], [8, 6, 18, 12]),
  c: word([V(s, t, 12), Y(s, t, -44), O(104, t), shift(G.R.d, rx + 40, 10), Abar(s, t, 12, 14, -24)], [10, 10, 20, 8]),
  d: word([V(0.46, t, 12), Y(s, t, -44), O(98, t), shift(G.R.d, rx + 40, 5), Abar(0.46, t, 12, 14, -26)], [10, 8, 19, 10]),
}
const IV = '#F7EFE4', RED = '#FF5A3C', bg = '#0F0A0D'
let rows = ''
Object.entries(W).forEach(([k, d], i) => { const b = P.bounds(d), y = 60 + i * 190, sc = 1.35
  const m = mark({ k: 135 / (64 / 3) })
  rows += `<g transform="translate(95 ${y})"><path fill="${IV}" d="${m.v}"/><path fill="${RED}" d="${m.tail}"/></g><g transform="translate(250 ${y + 100 * 1})"><path fill="${IV}" d="${P.transform(d, [1, 0, 0, 1, 0, 0])}"/></g><g transform="translate(900 ${y + 100}) scale(.36)"><path fill="${IV}" d="${d}"/></g>` })
fs.writeFileSync(new URL('compare.svg', dir), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1150 820" width="1150" height="820"><rect width="1150" height="820" fill="${bg}"/>${rows}</svg>`)
