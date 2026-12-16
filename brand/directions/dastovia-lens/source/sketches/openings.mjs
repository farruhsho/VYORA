// Round 2 of the name: how wide should D and O open? node openings.mjs OUTDIR writes five wordmarks; view them with word-sheet.mjs.
import fs from 'node:fs'
import * as G from '../geometry.mjs'
const { P, r3 = (v) => Math.round(v * 1000) / 1000 } = G
const cut = (cx, gap, w = 90, top = true, bot = true) => { const b = (w - gap) / 2, R = r3((6400 + b * b) / (2 * b)), a = cx - gap / 2, c = cx + gap / 2
  return `M${a} ${-8}L${a} 0A${R} ${R} 0 0 0 ${a} 160L${a} 168L${c} 168L${c} 160A${R} ${R} 0 0 0 ${c} 0L${c} -8Z` }
const save = (n, D, O, gaps) => { const g = { ...G.GLYPH, D: [D, 176], O: [O, 166] }, w = G.setWord(g, gaps); fs.writeFileSync(`${process.argv[2]}/${n}.svg`, `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -3 ${w.width} 166">${w.letters.map((l) => `<path fill="#F3ECDF" d="${l.d}"/>`).join('')}</svg>`) }
const air = [-18, 5, 11, -2, -21, 12, 12]
for (const g of [10, 6]) save(`o${g}`, P.subtract(G.blockD(), cut(89, g)), P.subtract(G.disc(83, 80, 83), cut(83, g)), air)
const L = (h) => G.lens(0, 80, h)
save('closed-142', P.subtract(G.blockD(), G.lens(89, 80, 141.9)), P.subtract(G.disc(83, 80, 83), G.lens(83, 80, 141.9)), air)
// light from above only: lens top breaks the cap line, closed at the foot
const above = (cx) => { const h = 168; return G.lens(cx, 68, h) }
save('above', P.subtract(G.blockD(), above(89)), P.subtract(G.disc(83, 80, 83), above(83)), air)
save('D10-Oclosed', P.subtract(G.blockD(), cut(89, 8)), P.subtract(G.disc(83, 80, 83), G.lens(83, 80, 148, 86)), air)
