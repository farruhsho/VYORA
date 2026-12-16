// Round 2: the returning line (02) on a 9:16 slope. Every arm is the diagonal of a 9:16 frame.
import fs from 'node:fs'
import { line } from '../thread.mjs'
fs.mkdirSync(new URL('r2/', import.meta.url), { recursive: true })
const ink = '#0A0C10', red = '#E8452A'
let n = 0
const save = (name, body, vb = '-80 -20 160 150') => fs.writeFileSync(new URL(`r2/${name}.svg`, import.meta.url), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${body.replaceAll('CLIP', `c${n}`)}</svg>\n`)
const s = 9 / 16
/** H: height of the outer centre line, w: horizontal pitch between passes, t: stroke, R/q: radii */
function meander({ H = 108, w = 28, t = 14, R = 10, ri = null, q = 8, outTop = 0, inTop = 0, twoTone = false, cap = 'flat' }) {
  n++
  const hi = (y) => [s * (H - y), y]            // right arm, outer centre line
  const T = t / 2                                // top of cap centre line
  const xo = (y) => s * (H - y), Hi = H - w / s, xi = (y) => s * (Hi - y), ex = 30
  const rin = ri ?? R
  const outer = [[-xo(-ex), -ex], [0, H, R], [xo(T), T, q]], inner = [[xi(T), T, q], [0, Hi, rin], [-xi(-ex), -ex]]
  const full = [...outer, ...inner]
  const clip = `<defs><clipPath id="CLIP"><path d="M-200 ${outTop}H${-(xo(0) + xi(0)) / 2 + 2}V${inTop}H0V-60H200V200H-200Z"/></clipPath></defs>`
  const st = (d, c) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${t}"/>`
  if (!twoTone) return clip + `<g clip-path="url(#CLIP)">${st(line(full), ink)}</g>`
  const mx = (xo(T) + xi(T)) / 2
  return clip + `<g clip-path="url(#CLIP)">${st(line([...outer, [mx, T]]), ink)}${st(line([[mx, T], ...inner]), red)}</g>`
}
save('a-base', meander({}))
save('b-bold-thin-gap', meander({ t: 18, w: 26, R: 14, ri: 10, q: 10 }))
save('c-concentric', meander({ t: 14, w: 25, R: 30, ri: 9, q: 9 }))
save('d-cliffhanger', meander({ t: 16, w: 27, R: 14, ri: 10, q: 10, inTop: 34 }))
save('e-comes-from-above', meander({ t: 16, w: 27, R: 14, ri: 10, q: 10, outTop: -18 }))
save('f-two-tone', meander({ t: 17, w: 27, R: 14, ri: 10, q: 10, twoTone: true }))
save('g-sharp', meander({ t: 16, w: 26, R: 0, ri: 0, q: 0 }))
save('h-light', meander({ t: 9, w: 24, R: 10, ri: 8, q: 8 }))
// i: triangular spiral, the line turns along the top and goes inside
{ const t = 13, H = 112; save('i-triangle-spiral', `<path d="${line([[-60, 7], [0, H, 10], [58, 7, 10], [-30, 7, 8], [0, 62, 6], [14, 36]])}" fill="none" stroke="${ink}" stroke-width="${t}"/>`) }
// j: monogram, the same line draws a Y outside and a V inside
{ const t = 13, w = 26, H = 80, g = 13, Hy = 66
  // outer strands run to the stem, stem is closed below
  const st = 13
  const pts = [[-st - s * (Hy + 20), -20], [-st, Hy, 6], [-st, 126, 13], [st, 126, 13], [st, Hy, 6], [st + s * (Hy - 6.5), 6.5, 9], [st + s * (Hy - 6.5) - w, 6.5, 9], [0, 6.5 + (st + s * (Hy - 6.5) - w) / s, 8], [-(st + s * (Hy + 20) - w), -20]]
  n++
  save('j-monogram', `<defs><clipPath id="CLIP"><path d="M-200 0H200V200H-200Z"/></clipPath></defs><g clip-path="url(#CLIP)"><path d="${line(pts)}" fill="none" stroke="${ink}" stroke-width="${t}"/></g>`, '-80 -12 160 158') }
// k: hairpin caps perpendicular to the arm
{ const t = 15, w = 27, H = 108; n++
  const Hi = H - w / s, xo = (y) => s * (H - y), xi = (y) => s * (Hi - y), L = Math.hypot(s, 1), r = (w / L) / 2 - 0.001
  // half circle tangent to both strands
  const y0 = 12, p1 = [xo(y0), y0], nrm = [-1 / L, -s / L], p2 = [p1[0] + nrm[0] * 2 * r, p1[1] + nrm[1] * 2 * r]
  const d = `${line([[-xo(-20), -20], [0, H, 12], p1])}A${r} ${r} 0 0 0 ${p2.join(' ')}${line([p2, [0, Hi, 9], [-xi(-20), -20]]).replace('M', 'L')}`
  save('k-hairpin', `<defs><clipPath id="CLIP"><path d="M-200 0H0V-40H200V200H-200Z"/></clipPath></defs><g clip-path="url(#CLIP)"><path d="${d}" fill="none" stroke="${ink}" stroke-width="${t}"/></g>`) }
// l: tile with the line coming in from above
{ const inner = meander({ t: 16, w: 27, R: 14, ri: 10, q: 10, outTop: -60, inTop: 0 }).replaceAll(ink, '#fff')
  save('l-icon-bleed', `<rect x="-115" y="-60" width="230" height="230" rx="52" fill="#4A0D1E"/><g>${inner}</g>`, '-115 -60 230 230') }
