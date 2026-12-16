// Round 3: where does the line go after the V? Down, like the feed.
import fs from 'node:fs'
import { line } from '../thread.mjs'
fs.mkdirSync(new URL('r3/', import.meta.url), { recursive: true })
const ink = '#0A0C10', red = '#E8452A', s = 9 / 16
let n = 0
const save = (name, body, vb) => fs.writeFileSync(new URL(`r3/${name}.svg`, import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${body}</svg>\n`)
const st = (d, t, c = ink) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${t}"/>`
const clip = (d, body) => `<defs><clipPath id="k${++n}"><path d="${d}"/></clipPath></defs><g clip-path="url(#k${n})">${body}</g>`
const box = (x0, y0, x1, y1) => `M${x0} ${y0}H${x1}V${y1}H${x0}Z`
// m: V, over the top, and the line runs on below the vertex
const desc = ({ H = 78, w = 26, t = 16, R = 9, q = 9, D = 120, top = 0 }) => {
  const T = t / 2, xr = (y) => s * (H - y) // inner strand = the V itself
  return [[-s * (H + 30), -30], [0, H, R], [xr(T), T, q], [xr(T) + w, T, q], [xr(D + 40) + w, D + 40]]
}
save('m-descent', clip(box(-200, 0, 200, 116), st(line(desc({})), 16)), '-70 -12 160 140')
save('m2-descent-two-tone', (() => { const p = desc({}), mx = (p[2][0] + p[3][0]) / 2; return clip(box(-200, 0, 200, 116), st(line([...p.slice(0, 3), [mx, 8]]), 16) + st(line([[mx, 8], ...p.slice(3)]), 16, red)) })(), '-70 -12 160 140')
save('n-descent-stem', (() => { const H = 70, w = 26, t = 16, T = 8, xr = (y) => s * (H - y)
  const x0 = 0, yb = H + (w - x0) / s; return clip(box(-200, 0, 200, 132), st(line([[-s * (H + 30), -30], [0, H, 9], [xr(T), T, 9], [xr(T) + w, T, 9], [0, yb, 12], [0, 170]]), t)) })(), '-70 -12 150 156')
// o: the endless vertical pattern
save('o-feed-pattern', (() => { const H = 70, w = 26, t = 13, per = 112, pts = [[-s * (H + 30), -30]]
  for (let k = 0; k < 3; k++) { const y = k * per, yt = y + 6.5; pts.push([0, y + H, 9], [s * (H - 6.5), yt, 9], [s * (H - 6.5) + w, yt, 9])
    // go down to where the next V starts: turn on its left arm
    const c = w + s * H - 0 // line x = w + s*(y+H - Y)
    // next left arm: x = -s*(y+per+H - Y); intersect
    const Y = (w + s * (y + H) + s * (y + per + H)) / (2 * s); pts.push([-s * (y + per + H - Y), Y, 10]) }
  pts.pop(); return st(line(pts), t) })(), '-110 -30 220 330')
// p: returning V, bold, first strand taller
const ret = ({ H = 112, w = 26, t = 17, R = 17, ri = 8.6, q = 10, up = 20 }) => { const T = t / 2, Hi = H - w / s
  const body = st(line([[-s * (H + 60), -60], [0, H, R], [s * (H - T), T, q], [s * (Hi - T), T, q], [0, Hi, ri], [-s * (Hi + 60), -60]]), t)
  const mid = -(s * H + s * Hi) / 2 // line between strands, parallel to them
  return clip(`M-300 ${-up}H${mid - s * up}L${mid} 0H300V300H-300Z`, body) }
save('p-return-tall', ret({}), '-92 -32 180 170')
save('p2-return-flush', ret({ up: 0 }), '-80 -14 160 142')
// q: triangle spiral, the V closes into a play triangle pointing down
{ const t = 14, H = 112, T = 7, w = 27, ex = s * (H - T)
  const top = (x) => T
  const Hi = H - 2 * w / s * 0.98
  save('q-spiral-play', clip(box(-200, 0, 200, 200), st(line([[-s * (H + 30), -30], [0, H, 12], [ex, T, 9], [-ex + w * 1.02, T, 9], [0, H - w / s, 8], [ex - w * 2 + 2, 34]]), t)), '-80 -14 160 142') }
{ const t = 14, H = 112, T = 7, w = 27, ex = s * (H - T)
  save('q2-spiral-solid', clip(box(-200, 0, 200, 200), st(line([[-s * (H + 30), -30], [0, H, 12], [ex, T, 9], [-18, T]]), t) + `<path fill="${red}" d="M-17 24H17L0 56Z"/>`), '-80 -14 160 142') }
// r: folded infinity with one foot: strands cross at the base, over and under
{ const t = 14, H = 108, w = 26, T = 7, Hi = H - w / s
  const a = line([[-s * (H - T) + w, T], [0, Hi, 0], [10, Hi + 10 / s]]), L = (p) => line(p)
  // left outer passes under, right outer passes over, small loop closes below
  save('r-ribbon-foot', st(L([[0, 60], [-s * (60 - T), T, 9], [-s * (60 - T) - w, T, 9], [10, 60 + (w + 10) / s * 1, 8], [0, 130, 8], [-10, 60 + (w + 10) / s, 8], [s * (60 - T) + w, T, 9], [s * (60 - T), T, 9]], true), t), '-80 -14 160 160') }
// s: descent with sharp film-cut corners
save('s-descent-sharp', clip(box(-200, 0, 200, 116), st(line(desc({ R: 0, q: 0, w: 25 })), 16)), '-70 -12 160 140')
// t: descent, inner V dominant: the descending strand is shorter
save('t-descent-short', clip(box(-200, 0, 200, 96), st(line(desc({ H: 84, R: 10, q: 10, t: 18, w: 27 })), 18)), '-70 -12 160 120')
