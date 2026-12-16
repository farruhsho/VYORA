// Wordmark round 3: final spacing, and the small cut next to the regular one at 72 css px on 1x, 2x and 3x screens.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from '../geometry.mjs'
import { phoneSheet } from './lib.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), T = path.join(here, '../../tmp')
const one = (name, gaps, set) => { const c = G.compose(set, gaps); console.log(name, c.width); return { name, d: c.parts.map((p) => p.d).join(''), box: [0, -3, c.width, 166] } }
const items = [one('regular', G.GAPS, G.SET), one('small cut', G.GAPS_SMALL, G.SET_SMALL)]
await phoneSheet(items, path.join(T, 'big.png'), { css: 900, dpr: 1, zoom: 1 })
await phoneSheet(items, path.join(T, 'blur.png'), { css: 900, dpr: 1, zoom: 1, blur: 12 })
for (const dpr of [1, 2, 3]) await phoneSheet(items, path.join(T, `p${dpr}.png`), { dpr, zoom: 12 / dpr })
