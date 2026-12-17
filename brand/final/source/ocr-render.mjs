// Reading test, part 1: renders the name at several sizes, sharp and blurred, on dark and light. Part 2 is ocr.ps1 (Windows OCR).
// A machine proxy for first-sight reading, not a test with people. node brand/final/source/ocr-render.mjs DIR
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import * as G from './geometry.mjs'
import * as L from '../../directions/dastovia-lens/source/geometry.mjs'
import * as B from '../../directions/dastovia-blade/source/geometry.mjs'
import * as Pg from '../../directions/dastovia-page/source/geometry.mjs'
const out = process.argv[2]; fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true })
const j = (w) => w.letters.map((l) => l.d).join(''), c = Pg.compose(Pg.SET, Pg.GAPS), cs = Pg.compose(Pg.SET_SMALL, Pg.GAPS_SMALL)
const main = { final: [j(G.WORD), G.WORD.width], lens: [j(L.WORD), L.WORD.width], page: [c.parts.map((p) => p.d).join(''), c.width], blade: [B.wordCut.map((q) => q[1]).join(''), B.W] }
const small = { 'final-small': [j(G.WORD_S), G.WORD_S.width], 'lens-small': [j(L.WORD_S), L.WORD_S.width], 'page-small': [cs.parts.map((p) => p.d).join(''), cs.width], 'blade-small': [B.wordSmall.map((q) => q[1]).join(''), B.W_S] }
const draw = async (name, [d, w], s, blur, dark, up = 1) => {
  const pad = Math.round(s * .12), h = Math.ceil(166 * s / w), [bg, fg] = dark ? ['#100E0C', '#F3ECDF'] : ['#F3ECDF', '#100E0C']
  let img = sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${s + pad * 2}" height="${h + pad * 2}"><rect width="100%" height="100%" fill="${bg}"/><path transform="translate(${pad} ${pad}) scale(${s / w}) translate(0 3)" d="${d}" fill="${fg}"/></svg>`))
  let b = await img.png().toBuffer(); if (blur) b = await sharp(b).blur(blur * s / 400 + .3).png().toBuffer()
  if (up > 1) b = await sharp(b).resize((s + pad * 2) * up, null, { kernel: 'cubic' }).png().toBuffer()
  fs.writeFileSync(path.join(out, `${name}_${s}_b${blur}_${dark ? 'dark' : 'light'}.png`), b)
}
for (const [n, v] of Object.entries(main)) for (const s of [240, 400, 800, 1400]) for (const blur of [0, 2, 4]) for (const dark of [true, false]) await draw(n, v, s, blur, dark)
for (const [n, v] of Object.entries(small)) for (const s of [72, 96, 160]) for (const blur of [0, 1]) for (const dark of [true, false]) await draw(n, v, s, blur, dark, 3)
