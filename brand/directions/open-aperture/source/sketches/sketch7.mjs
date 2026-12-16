// Round 7 (refinement 2 of the chosen idea): which part is light? Lens and openings are two exact, complementary shapes. Run from the repo root.
import fs from 'node:fs'
import { markPath, NINE_SIXTEEN as V } from './mark-draft.mjs'
const out = 'brand/directions/open-aperture/tmp/sketches'
const m = V / 8
fs.mkdirSync(out, { recursive: true })
const K = '#0A0C10', A = '#F59E1F', W = '#F4F5F8'
const go = (n, bg, lens, light, o = {}) => { const R = o.R ?? 50, cy = o.cy ?? 0
  const s1 = o.s ?? [[8, 10], [13, 14]], d = 0.28 * R
  const cuts = [[-4 * m, 4 * m, 0], ...s1.map(([a, b]) => [a * m, b * m, d])]
  fs.writeFileSync(`${out}/${n}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-66 -66 132 132">\n  <path fill="${bg}" d="M-66 -66H66V66H-66Z"/>\n${light ? `  <circle cy="${cy}" r="${R - 0.25}" fill="${light}"/>\n` : ''}  <path fill="${lens}" d="${markPath({ cy, R, f: 0.2 * R, cuts })}"/>\n</svg>\n`) }
go('c1-dark-lens-700', K, '#2F3542', A)
go('c2-dark-lens-600', K, '#434A59', A)
go('c3-white-lens-amber-light', K, W, A)
go('c4-white-lens', K, W)
go('c5-light-bg', W, K, A)
go('c6-light-bg-mono', W, K)
go('c7-light-only', K, K, A)
go('c8-light-only-wider-rays', K, K, A, { s: [[7.5, 10], [12.5, 14]] })
go('c9-wider-rays', K, '#2F3542', A, { s: [[7.5, 10], [12.5, 14]] })
go('d1-icon-close-up', '#1F242D', K, A, { R: 78, cy: 10 })
go('d2-icon-full-lens', '#2F3542', K, A, { R: 60 })
go('d3-icon-amber-lamp', A, K, '#FFEBC6', { R: 54 })
