// Wordmark treatments, round 1: three ways to set eight letters in the Monument manner.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pathops } from '../../../../tools/pathops.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), P = await pathops()
const n = (v) => Math.round(v * 1000) / 1000 || 0
const T = (d, a, b, c, e, x, y) => P.transform(d, [a, b, c, e, x, y])
const mv = (d, x, y = 0) => T(d, 1, 0, 0, 1, x, y)
const half = (d, w) => T(d, -1, 0, 0, -1, w, 160)
const lens = (cx, cy, h, w = h * 9 / 16) => { const s = w / 2, R = n((h * h / 4 + s * s) / (2 * s)); return `M${n(cx)} ${n(cy - h / 2)}A${R} ${R} 0 0 1 ${n(cx)} ${n(cy + h / 2)}A${R} ${R} 0 0 1 ${n(cx)} ${n(cy - h / 2)}Z` }
const oval = (w, o = 3) => { const r = w / 2; return `M${r} ${-o}A${r} ${80 + o} 0 0 1 ${r} ${160 + o}A${r} ${80 + o} 0 0 1 ${r} ${-o}Z` }
const dblock = (cx, rx, w) => `M0 0L${cx} 0A${rx} 80 0 0 1 ${cx} 160L0 160L0 157.5C${w * .7} 148 ${w} 120 ${w} 80C${w} 40 ${w * .7} 12 0 2.5Z`
const word = (name, title, L, gaps, scale = {}) => {
  let x = 0; const out = []
  ;[...'DASTOVIA'].forEach((c, i) => { out.push([c, mv(L[c].d, x)]); x += L[c].w + (gaps[i] ?? 0) })
  fs.writeFileSync(path.join(here, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -3 ${n(x)} 166">\n  <title>${title}</title>\n${out.map(([c, d]) => `  <path fill="#F3ECDF" d="${d}"/>`).join('\n')}\n</svg>\n`)
  console.log(name, n(x), 'ratio', n(x / 160), 'cap at 72 px wide:', n(72 / x * 160))
}
const S = (w, k = 1) => ({ w, d: T(`M88 2C78 -1 66 -3 53 -3C22 -3 3 15 3 44C3 90 64 92 64 124C64 140 58 149 46 149C30 149 17 137 7 114L12 158C22 161 34 163 47 163C78 163 97 145 97 116C97 70 36 68 36 36C36 20 42 11 54 11C70 11 83 23 93 46Z`, w / 100, 0, 0, 1, 0, 0) })

// ---- A: BROAD, the letters of the first Monument drawing
{
  const V = 'M0 0L78 0C83 45 87 97 87.5 147C95 91 111.5 40 147 0L170 0L170 2.5C133 17.5 102 87 88 160L82 160C68 87 37 17.5 0 2.5Z'
  const BAR = 'M95 107L95 130C80 121 56 119 30 122L36 111C60 115 80 114 95 107Z'
  const solid = half('M0 0L170 0L170 2.5C133 17.5 102 87 88 160L82 160C68 87 37 17.5 0 2.5Z', 170)
  const L = {
    D: { w: 176, d: P.subtract(dblock(93, 83, 12), lens(93, 80, 141.9)) },
    A: { w: 170, d: P.union(half(V, 170), P.intersect(BAR, solid)) }, V: { w: 170, d: V },
    S: S(118), O: { w: 166, d: P.subtract(oval(166), lens(83, 80, 141.9)) },
    T: { w: 150, d: 'M0 0L150 0L146 42C134 24 120 14 97 13L95 13C94 34 94 56 94 80C94 124 98 148 110 157.5L110 160L40 160L40 157.5C52 148 56 124 56 80C56 56 56 34 55 13L53 13C30 14 16 24 4 42Z' },
    I: { w: 72, d: 'M0 0L72 0L72 2.5C60 14 54 40 54 80C54 120 60 146 72 157.5L72 160L0 160L0 157.5C12 146 18 120 18 80C18 40 12 14 0 2.5Z' },
  }
  word('w1-broad', 'Broad: first Monument widths', L, [-14, 10, 6, -14, -16, 10, 10])
}
// ---- B: TALL, condensed film title
const Vt = 'M0 0L65 0C69 45 73 97 74 147C80 93 89 42 110 0L136 0L136 2.5C110 18 90 87 75 160L69 160C55 87 30 17.5 0 2.5Z'
const solidT = half('M0 0L136 0L136 2.5C110 18 90 87 75 160L69 160C55 87 30 17.5 0 2.5Z', 136)
const barT = 'M80 104L80 128C66 120 44 118 20 121L26 108C46 112 66 111 80 104Z'
const tall = {
  D: { w: 152, d: P.subtract(dblock(80, 72, 10), lens(80, 80, 128)) },
  A: { w: 136, d: P.union(half(Vt, 136), P.intersect(barT, solidT)) }, V: { w: 136, d: Vt },
  S: S(98), O: { w: 144, d: P.subtract(oval(144), lens(72, 80, 128)) },
  T: { w: 116, d: 'M0 0L116 0L113 38C104 22 92 14 77 13C76 36 76 56 76 80C76 122 79 148 88 157.5L88 160L28 160L28 157.5C37 148 40 122 40 80C40 56 40 36 39 13C24 14 12 22 3 38Z' },
  I: { w: 58, d: 'M0 0L58 0L58 2.5C50 12 47 40 47 80C47 120 50 148 58 157.5L58 160L0 160L0 157.5C8 148 11 120 11 80C11 40 8 12 0 2.5Z' },
}
word('w2-tall', 'Tall: condensed, closed lenses', tall, [-12, 8, 6, -12, -14, 9, 9])
// ---- C: CUT-THROUGH, the light runs through D and O as in the symbol
const cut = (cx) => `M${cx} 0`.replace(/.*/, `M${cx - 5} -8L${cx - 5} 0A100 100 0 0 0 ${cx - 5} 160L${cx - 5} 168L${cx + 5} 168L${cx + 5} 160A100 100 0 0 0 ${cx + 5} 0L${cx + 5} -8Z`)
word('w3-cut-through', 'Cut-through: D and O are two stones each', { ...tall,
  D: { w: 172, d: P.subtract(dblock(90, 82, 10), cut(88)) }, O: { w: 164, d: P.subtract(oval(164), cut(82)) } }, [-14, 8, 6, -14, -16, 9, 9])
