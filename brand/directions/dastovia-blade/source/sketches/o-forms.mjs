// Which opening belongs in the O? Compared inside the whole name, cut and whole.
import * as G from '../geometry.mjs'
import { sheet, here } from './lib.mjs'
const { P } = G, C = G.circle(83, 80, 83)
const arc = (x0, y0, x1, y1, s, sweep) => `A${G.radius(x0, y0, x1, y1, s)} ${G.radius(x0, y0, x1, y1, s)} 0 0 ${sweep} ${x1} ${y1}`
const forms = {
  '1 lens, 1:3': G.lens([107, 8, 59, 152, 37, 33]),
  '2 knife, straight back left': `M100 11${arc(100, 11, 54, 149, 46, 1)}Z`,
  '3 lens, even, narrower': G.lens([106, 11, 60, 149, 31, 31]),
  '4 knife, straight back right': `M112 11${arc(112, 11, 66, 149, 46, 0)}Z`,
  '5 upright lens (Monument)': G.lens([83, 9, 83, 151, 38, 38]),
  '6 hollow back': `M103 10${arc(103, 10, 57, 150, 43, 1)}${arc(57, 150, 103, 10, 12, 1)}Z`,
}
const items = []
for (const [name, f] of Object.entries(forms)) {
  const o = G.move(P.subtract(C, f), G.AT[4])
  for (const k of ['Cut', 'Whole']) items.push({ name: name + (k === 'Cut' ? ', cut' : ''), box: [-4, -4, G.W + 8, 168], d: G['word' + k].map(([id, d]) => (id === 'O' ? (k === 'Cut' ? P.subtract(o, G.LONG_CUT) : o) : d)).join('') })
}
await sheet(here + '/contact-sheet-9-o-forms.png', items, { cols: 2, cell: [1000, 250], big: 900, sizes: [160, 120, 96, 72], by: 'width' })
