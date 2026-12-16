// Round 6 (refinement 1 of the chosen idea): openings, focus, joints. Run from the repo root.
import fs from 'node:fs'
import { markPath, NINE_SIXTEEN as V } from './mark-draft.mjs'
const out = 'brand/directions/open-aperture/tmp/sketches'
fs.mkdirSync(out, { recursive: true })
const save = (n, o, dark) => fs.writeFileSync(`${out}/${n}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-66 -66 132 132">\n${dark ? '  <path fill="#0A0C10" d="M-66 -66H66V66H-66Z"/>\n' : ''}  <path fill="${dark ? '#F59E1F' : '#0A0C10'}" d="${markPath({ R: 50, ...o })}"/>\n</svg>\n`)
const h = V / 2
// cuts on the right: start after band b1, then slit, band b2, slit
const seq = (v, ...bs) => { const c = [[-v / 2, v / 2, 0]]; let a = v / 2; for (const [b, s, d] of bs) { a += b; c.push([a, a + s, d]); a += s } return c }
save('a1-stops-16-8', { f: 10, cuts: seq(V, [15, V / 4, 0], [13, V / 8, 0]) }, 1)
save('a2-joined', { f: 10, cuts: seq(V, [15, V / 4, 14], [13, V / 8, 14]) }, 1)
save('a3-joined-deeper', { f: 12, cuts: seq(V, [16, V / 4, 20], [13, V / 8, 20]) }, 1)
save('a4-three-slits', { f: 10, cuts: seq(V, [14, V / 4, 12], [11, V / 8, 12], [9, V / 16, 12]) }, 1)
save('a5-half-stops', { f: 10, cuts: seq(V, [13, V / 2, 10], [12, V / 4, 14]) }, 1)
save('a6-wide-v', { f: 8, cuts: seq(38, [14, 9.5, 12], [11, 4.75, 12]) }, 1)
save('a7-high-focus', { f: 24, cuts: seq(V, [20, V / 4, 16], [18, V / 8, 16]) }, 1)
save('a8-on-the-rim', { f: 4, cuts: seq(V, [13, V / 4, 16], [11, V / 8, 16]) }, 1)
save('a9-thin-bands', { f: 10, cuts: seq(V, [12, 10, 14], [7, 9, 14], [4, 8, 14]) }, 1)
save('b1-mono-a2', { f: 10, cuts: seq(V, [15, V / 4, 14], [13, V / 8, 14]) })
save('b2-v-only', { f: 10, cuts: seq(V) })
save('b3-mono-a5', { f: 10, cuts: seq(V, [13, V / 2, 10], [12, V / 4, 14]) })
