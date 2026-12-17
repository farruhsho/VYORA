// The word after the redraw, next to the two variants it learns from.
import * as G from '../geometry.mjs'
import * as L from '../../../directions/dastovia-lens/source/geometry.mjs'
import * as Pg from '../../../directions/dastovia-page/source/geometry.mjs'
import { sheet } from './lib.mjs'
const j = (w) => w.letters.map((l) => l.d).join(''), c = Pg.compose(Pg.SET, Pg.GAPS)
await sheet('04-word.png', [
  { label: 'final', d: j(G.WORD), box: [0, -3, G.WORD.width, 166] }, { label: 'lens', d: j(L.WORD), box: [0, -3, L.WORD.width, 166] }, { label: 'page', d: c.parts.map((p) => p.d).join(''), box: [0, -3, c.width, 166] },
], { cols: 1, w: 1700, h: 360, pad: 50 })
