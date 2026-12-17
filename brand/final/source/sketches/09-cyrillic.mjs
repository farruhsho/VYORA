import sharp from 'sharp'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import * as C from '../cyrillic.mjs'
import * as G from '../geometry.mjs'
import { report } from '../check.mjs'
import { here, sheet } from './lib.mjs'
const ref = path.join(here, '../../tmp/playfair-cyr.svg')
execFileSync('brand/tools/.venv/Scripts/python.exe', ['brand/tools/outline.py', '--font', 'playfairdisplay/' + fs.readdirSync('brand/fonts/playfairdisplay').find((f) => f.endsWith('.ttf')), '--text', 'ДАСТОВИЯ', '--cap', '160', '--track', '6', '--out', ref], { env: { ...process.env, PYTHONIOENCODING: 'utf-8' } })
const pf = [...fs.readFileSync(ref, 'utf8').matchAll(/ d="([^"]+)"/g)].map((m) => m[1]).join(''), b = G.P.bounds(pf)
console.log(report('cyrillic', C.CYR_WORD))
const j = (w) => w.letters.map((l) => l.d).join('')
await sheet('09-cyrillic.png', [{ label: 'drawn', d: j(C.CYR_WORD), box: [0, -3, C.CYR_WORD.width, 194] }, { label: 'latin', d: j(G.WORD), box: [0, -3, G.WORD.width, 194] }, { label: 'model: Playfair Display SemiBold', d: pf, box: [b[0], b[1], b[2] - b[0], b[3] - b[1]] }], { cols: 1, w: 1700, h: 370, pad: 46 })
