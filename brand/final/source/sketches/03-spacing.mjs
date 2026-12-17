// The same measurement on the three variants, to compare.
import { report } from '../check.mjs'
import * as G from '../geometry.mjs'
import * as L from '../../../directions/dastovia-lens/source/geometry.mjs'
import * as Pg from '../../../directions/dastovia-page/source/geometry.mjs'
import * as B from '../../../directions/dastovia-blade/source/geometry.mjs'
console.log(report('lens', L.WORD)); console.log(report('lens small', L.WORD_S))
const c = Pg.compose(Pg.SET, Pg.GAPS); console.log(report('page', { width: c.width, letters: c.parts.map((p) => ({ ...p, d: L.P.simplify(p.d) })) }))
console.log(report('blade, uncut', { width: B.W, letters: B.wordWhole.map(([id, d]) => ({ id, d })) }))
console.log(report('final', G.WORD)); if (G.WORD_S) console.log(report('final small', G.WORD_S))
