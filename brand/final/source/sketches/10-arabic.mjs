// داستوفيا: a STUDY, not a finished companion logo. Skeleton checked against Noto Naskh Arabic; the weight, joins and dots need an Arabic type designer.
// Read right to left: د | ا | س ت و | ف ي ا. Baseline bar 124..160, alef 160 high, teeth cut out of a block.
import sharp from 'sharp'
import fs from 'node:fs'
import path from 'node:path'
import * as G from '../geometry.mjs'
import { here } from './lib.mjs'
const { P, lens, disc, place } = G, U = (...a) => a.reduce((x, y) => P.union(x, y))
const rect = (x0, y0, x1, y1) => `M${x0} ${y0}H${x1}V${y1}H${x0}Z`
const dot = (x, y, s = 17) => `M${x} ${y - s}C${x + s * .45} ${y - s * .45} ${x + s * .45} ${y - s * .45} ${x + s} ${y}C${x + s * .45} ${y + s * .45} ${x + s * .45} ${y + s * .45} ${x} ${y + s}C${x - s * .45} ${y + s * .45} ${x - s * .45} ${y + s * .45} ${x - s} ${y}C${x - s * .45} ${y - s * .45} ${x - s * .45} ${y - s * .45} ${x} ${y - s}Z`
const rhomb = (x, y, s = 18) => `M${x} ${y - s}L${x + s} ${y}L${x} ${y + s}L${x - s} ${y}Z`
const valley = (x0, x1, top, bottom) => { const m = x0 + (x1 - x0) * .38; return `M${x0} ${top - 4}L${x0} ${top}C${x0 + 2} ${(top + bottom) / 2} ${m - 4} ${bottom - 6} ${m} ${bottom}C${m + 12} ${bottom - 10} ${x1 - 4} ${(top + bottom) / 2} ${x1} ${top}L${x1} ${top - 4}Z` }
const alef = 'M0 0L46 0L46 2.5C41 14 41 40 41 80C41 120 42 146 48 157.5L48 160L-2 160L-2 157.5C4 146 5 120 5 80C5 40 5 14 0 2.5Z'
// ف ي ا, joined: alef at the left end, tooth of ي, head of ف at the right end
const fya = (() => {
  const stem = 'M4 0L50 0L50 2.5C45 14 45 40 45 80C45 104 46 118 52 124L52 160L30 160C12 160 9 120 9 80C9 40 9 14 4 2.5Z'
  const tooth = P.subtract(rect(45, 70, 116, 130), P.union(valley(45, 88, 70, 124), 'M116 60C113 96 118 112 134 124L140 124L140 60Z'))
  const head = P.union(disc(166, 90, 46), 'M166 60L212 90C212 134 192 160 160 160L120 160L120 124L140 124Z')
  return U(stem, rect(30, 124, 160, 160), tooth, P.subtract(head, lens(166, 90, 60, 34)), rhomb(166, 14), rhomb(84, 190), rhomb(122, 190))
})()
// س ت و, joined: و at the left end, tooth of ت, three teeth of س at the right end
const sto = (() => {
  const head = P.union(disc(76, 108, 48), 'M76 108L124 108C124 172 78 214 0 222L0 215C46 203 70 180 76 150Z')
  let body = rect(150, 66, 356, 160)
  for (const [a, b] of [[164, 206], [220, 262], [276, 318]]) body = P.subtract(body, valley(a, b, 60, 124))
  body = P.subtract(body, 'M150 60C150 100 140 112 120 124L150 124Z')
  body = P.subtract(body, 'M332 50L362 50L362 72C350 72 340 70 332 60Z')
  return U(P.subtract(head, lens(76, 108, 62, 36)), rect(100, 124, 160, 160), body, rhomb(138, 22), rhomb(176, 22))
})()
// د: a bowl like the D, open to the left
const dal = P.subtract('M34 34L62 34C112 34 132 66 132 98C132 136 112 160 72 160L0 160L0 157.5C10 150 14 140 14 124L62 124C40 92 34 60 34 34Z', 'M36 30C40 70 60 104 92 124L10 124L10 30Z')
let x = 0; const parts = []
for (const [id, d, w, gap] of [['fya', fya, 214, 16], ['sto', sto, 358, 16], ['alef', alef, 50, 18], ['dal', dal, 132, 0]]) { parts.push([id, place(d, x + (id === 'alef' ? 2 : 0))]); x += w + gap }
export const AR = parts, AR_W = x
const font = fs.readdirSync('brand/fonts/notonaskharabic').find((f) => f.endsWith('.ttf'))
console.log(font, x)
const body = parts.map(([id, d]) => `<path id="${id}" d="${d}"/>`).join('')
fs.writeFileSync(path.join(here, '10-arabic-study.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -6 ${x} 234" fill="#100E0C"><title>DASTOVIA in Arabic: study for a type designer, not a logo</title>${body}</svg>\n`)
await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="430"><rect width="1500" height="430" fill="#F3ECDF"/><g transform="translate(60 60) scale(1.3)" fill="#100E0C">${body}</g></svg>`)).png().toFile(path.join(here, '10-arabic.png'))
