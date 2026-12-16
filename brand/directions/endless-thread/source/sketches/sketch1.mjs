import fs from 'node:fs'
import { line } from '../thread.mjs'
const out = new URL('.', import.meta.url).pathname.replace(/^\/(\w:)/, '$1') + 'r1/'
const ink = '#0A0C10'
const save = (name, vb, body) => fs.writeFileSync(`${out}${name}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${body}</svg>\n`)
const st = (d, w, extra = '') => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linejoin="round" ${extra}/>`
const cut = (d, w) => `<path d="${d}" fill="none" stroke="#FFFFFF" stroke-width="${w}"/>`

// 1 folded infinity: two identical Vs one step apart, joined at both tops, one closed line, one crossing
{ const s = 0.5, w = 26, H = 92, r = 6
  const V = [[-s * H - w / 2, 0, r], [-w / 2 + 0, H, r], [s * H - w / 2, 0, r], [s * H + w / 2, 0, r], [w / 2, H, r], [-s * H + w / 2, 0, r]]
  save('01-folded-infinity', '-72 -12 144 118', st(line(V, true), 10)) }
// 2 spiral / meander V: the line returns inside itself
{ const s = 0.5, H = 100, w = 25
  const y2 = H - w / s * 1
  save('02-meander-v', '-66 -12 132 122', st(line([[-s * H, -4], [0, H, 8], [s * H, 0, 6], [s * H - w, 0, 6], [0, H - w / s, 4], [-(s * H - w) - 2, -4]]), 11)) }
// 3 relay: V, over the top, and the next V has begun
{ save('03-relay', '-58 -14 150 124', st(line([[-46, -4], [0, 100, 14], [46, -4, 14], [70, 50]]), 19)) }
// 4 knit column: every V hangs through the next one
{ const v = (y) => line([[-40, y], [0, y + 62, 10], [40, y]])
  const b = [0, 34, 68].map((y, i) => (i ? cut(v(y), 26) : '') + st(v(y), 16)).reverse().join('')
  save('04-stitch-column', '-56 -12 112 152', b) }
// 5 folded strip on the 60 degree grid
{ const k = Math.sqrt(3), a = 26
  // strips as parallelograms
  const H = 100, sl = 1 / k, t = 34
  const L = `M${-H * sl - t / 2 + t / 2} 0h${t}L${t / 2 + t / 2} ${H}h${-t}Z`
  const A = `M${-H*sl-t/2} 0h${t}l${H*sl} ${H}h${-t}Z`, B = `M${H*sl-t/2} 0h${t}l${-H*sl} ${H}h${-t}Z`
  const C = `M${H*sl-t/2} 0h${t}l${50*sl} 50h${-t}Z`
  save('05-strip-fold', '-82 -8 190 118', `<path d="${A}" fill="${ink}"/><path d="${B}" fill="${ink}" stroke="#fff" stroke-width="5"/><path d="${C}" fill="${ink}" stroke="#fff" stroke-width="5"/>`) }
// 6 loop: V, Y and O from one crossing line
{ save('06-loop', '-60 -10 120 134', st('M-46 -2 L14 78 A21 21 0 1 1 -14 78 L46 -2', 13)) }
// 7 frame on an endless line: enters left, dips into V, leaves right
{ const d = line([[-66, 8], [-41, 8, 12], [0, 92, 12], [41, 8, 12], [66, 8]])
  save('07-dip', '-66 -8 132 116', st(d, 18)) }
// 8 three passes of one line
{ const s = 0.5, w = 17, H = 104, t = 8.5
  const V = (k) => [[-s * H + w * k, 0], [0, H - (w * k) / s], [s * H - w * k, 0]]
  const a = V(0), b = V(1), c = V(2)
  save('08-three-passes', '-64 -14 128 126', st(line([[a[0][0], a[0][1] - 5], [...a[1], 8], [...a[2], 5], [...b[2], 5], [...b[1], 5], [...b[0], 5], [...c[0], 5], [...c[1], 3], [c[2][0] + 2.5, -5]]), t)) }
// 9 tile with the endless wave cut out (9:16)
{ const d = line([[-60, -92, 0], [-36, 20, 0]]) 
  const w = line([[-90, 58], [-60, -22, 14], [0, 60, 14], [60, -22, 14], [90, 58]])
  save('09-frame-window', '-46 -82 92 164', `<defs><clipPath id="c"><rect x="-45" y="-80" width="90" height="160" rx="16"/></clipPath></defs><rect x="-45" y="-80" width="90" height="160" rx="16" fill="${ink}"/><g clip-path="url(#c)"><path d="${line([[-105, 110], [-60, -44, 12], [0, 50, 12], [60, -44, 12], [105, 110]])}" fill="none" stroke="#fff" stroke-width="19"/></g>`) }
// 10 bold V whose right arm turns over and comes back: hairpin
{ save('10-hairpin', '-62 -14 136 126', st(line([[-46, -5], [0, 98, 12], [46, 0, 12], [64, 0, 12], [32, 70]]), 15)) }
// 11 two threads, one V: over-under at the vertex, arms keep going
{ const a = line([[-46, -6], [0, 88, 10], [46, -6]])
  save('11-woven-x', '-60 -10 120 128', st(line([[-48, 0], [10, 110]]), 17) + cut(line([[48, 0], [-10, 110]]), 27) + st(line([[48, 0], [-10, 110]]), 17)) }
// 12 crochet chain link: thread leaves through its own loop
{ save('12-chain', '-60 -16 120 150', st('M-9 124 L-9 96 L-40 28 A22 22 0 0 1 -20 -4 L20 -4 A22 22 0 0 1 40 28 L9 96 L9 124', 12)) }
