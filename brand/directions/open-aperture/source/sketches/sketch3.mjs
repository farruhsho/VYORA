// Round 3 (refinement 1): the blade and the bands, 8 . 4 . 2 . 1. Run from the repo root.
import fs from 'node:fs'
const out = 'brand/directions/open-aperture/tmp/sketches'
fs.mkdirSync(out, { recursive: true })
const F = '#0A0C10'
const r = (n) => Math.round(n * 1000) / 1000
const poly = (...p) => 'M' + p.map((q) => q.map(r).join(' ')).join('L') + 'Z'
// exact clip of a convex polygon by the half-plane f(p) >= 0, f linear
const clip = (pts, f) => pts.flatMap((p, i) => { const q = pts[(i + 1) % pts.length], a = f(p), b = f(q), t = a / (a - b)
  const hit = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]
  return a >= 0 ? (b >= 0 ? [p] : [p, hit]) : b >= 0 ? [hit] : [] })
const save = (n, parts, vb = '-40 -40 320 320') => fs.writeFileSync(`${out}/${n}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">\n${parts.map((d) => `  <path fill="${F}" d="${d}"/>`).join('\n')}\n</svg>\n`)
const U = 10
// blade: top [0, bw], foot point; bands: top x ranges; all rays leave source S; seam: gap to the blade's inner edge
function mark({ H = 240, bw = 8, foot = 12, footW = 0, start = 15, bands = [4, 2, 1], gap = 1, S = null, seam = 0, bow = 0, rise = [0, 0, 0] }) {
  const tip = [foot * U, H], tip2 = [(foot + footW) * U, H]
  const blade = bow ? `M0 0L${bw * U} 0L${tip2.join(' ')}L${tip.join(' ')}Q${foot * U / 2 - bow} ${H / 2 + bow * 0.5} 0 0Z` : poly([0, 0], [bw * U, 0], tip2, tip)
  const src = S ? [S[0] * U, S[1]] : tip
  let x = start
  const parts = bands.map((w, i) => {
    const a = x * U, b = (x + w) * U; x += w + gap
    const ty = -rise[i], k = (src[1] - ty) / src[1]
    let d = [src, [src[0] + (a - src[0]) * k, ty], [src[0] + (b - src[0]) * k, ty]]
    if (seam) { // keep only what is right of the blade's inner edge + seam, and above the foot line
      const dx = tip2[0] - bw * U, L = Math.hypot(dx, H), off = seam * L / H
      d = clip(clip(d, ([px, py]) => px - (bw * U + off + (dx * py) / H)), ([, py]) => H - py)
    }
    return poly(...d)
  })
  return [blade, ...parts]
}
save('41-to-a-point', mark({}))
save('42-from-behind', mark({ S: [10.5, 290], seam: 9 }))
save('43-from-behind-low', mark({ S: [9, 340], seam: 9, start: 14.5, footW: 1, foot: 11 }))
save('44-bowed-blade', mark({ S: [10.5, 290], seam: 9, bow: 22 }))
save('45-rising', mark({ S: [10.5, 290], seam: 9, rise: [0, 14, 28] }))
save('46-opening-out', mark({ S: [10.5, 290], seam: 9, bands: [1, 2, 4], start: 14.5 }))
save('47-steeper', mark({ H: 280, S: [10.5, 330], seam: 9 }), '-40 -20 320 320')
save('48-wider', mark({ H: 210, S: [10.5, 250], seam: 9 }), '-40 -55 320 320')
save('49-flat-foot', mark({ S: [11, 300], seam: 8, foot: 10.5, footW: 3, start: 15.5, bands: [4, 2, 1] }))
save('50-two-bands', mark({ S: [10.5, 290], seam: 12, start: 14.5, bands: [4.5, 2.5], gap: 1.6 }))
save('51-four-bands', mark({ S: [10.5, 290], seam: 8, start: 14, bands: [4, 2, 1, 0.5], gap: 0.9 }))
save('52-narrow-counter', mark({ S: [11, 300], seam: 9, start: 13, bands: [4, 2, 1], foot: 11.5 }))
