// Wordmark round 2: spacing of the separate row. Prints the phone-size check too.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from '../geometry.mjs'
import { wordSheet, phoneSheet } from './lib.mjs'
const here = path.dirname(fileURLToPath(import.meta.url))
console.log(G.door())
const one = (name, gaps, set = G.SET) => { const c = G.compose(set, gaps); console.log(name, c.width, (c.width / 166).toFixed(2)); return { name, d: c.parts.map((p) => p.d).join(''), box: [0, -3, c.width, 166] } }
//                  DA  AS  ST  TO  OV   VI  IA
const items = [
  one('S1 tight',  [-16, 4, 8, -2, -14, 4, 4]),
  one('S2 even',   [-14, 8, 12, 3, -10, 10, 10]),
  one('S3 open',   [-6, 16, 20, 12, 0, 18, 18]),
  one('S4 VIA joined on the lines', [-14, 8, 12, 3, -10, -12, -12]),
]
if (!process.argv.includes('--small')) await wordSheet(items, path.join(here, 'contact-sheet-5-spacing.png'))
await phoneSheet(items, path.join(here, '../../tmp/phone.png'))
await phoneSheet(items, path.join(here, '../../tmp/blur.png'), { css: 300, dpr: 2, zoom: 1.5, blur: 9 })
