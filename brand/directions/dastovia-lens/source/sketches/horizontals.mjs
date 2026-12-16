// How can the symbol stand next to a name that starts with the same letter? Five answers.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from '../geometry.mjs'
import { withPage } from '../../../../tools/lib.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), { P, WORD } = G, D = G.GLYPH.D[0], W = WORD.width
const name = (dx, dy = 0, k = 1, from = 0) => WORD.letters.slice(from).map((l) => G.place(l.d, dx, dy, k)).join('')
const tag = JSON.parse(fs.readFileSync(path.join(here, '../tagline.json'), 'utf8')).glyphs
const tagline = (x0, w, y, k = 1) => { const g = tag.filter((q) => q.d), a = g[0].bounds[0] * k, e = (w - (g.at(-1).bounds[2] - g[0].bounds[0]) * k) / (tag.length - 1); return tag.map((q, i) => q.d && G.place(q.d, x0 - a + i * e, y, k)).filter(Boolean).join('') }
const out = {}
out['h1 square block'] = [[0, -36, 294 + W, 232], P.subtract('M0 -36H232V196H0Z', G.place(D, 116 - 90 * .825, 14, .825)) + name(294)]
out['h2 symbol, rule, name'] = [[0, -40, 264 + 56 + 5 + 60 + W, 240], G.place(D, 0, -40, 1.5) + `M${264 + 56} -40H${264 + 61}V200H${264 + 56}Z` + name(264 + 121)]
{ const k = 1.62, x = 100 * k + 88 * k - 14; out['h3 drop cap'] = [[0, -3, x + W - WORD.letters[1].x, 160 * k + 6], G.place(D, 0, 0, k) + name(x - WORD.letters[1].x, 0, 1, 1) + tagline(x + 22, W - WORD.letters[1].x - 24, 160 * k, 1.05)] }
{ const w = 144, h = 256, k = .64; out['h4 slab 9:16'] = [[0, -48, w + 60 + W, h], P.subtract(`M0 -48H${w}V${h - 48}H0Z`, G.place(D, w / 2 - 89 * k, 80 - 80 * k, k)) + name(w + 60)] }
{ const h = 288, w = 162, k = .6; out['h5 seal: solid lens'] = [[0, 80 - h / 2, w + 54 + W, h], P.subtract(G.lens(w / 2, 80, h), G.place(D, w / 2 - 90 * k, 80 - 80 * k, k)) + name(w + 54)] }
const uri = ([b, d]) => 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${b.join(' ')}"><path fill="#F3ECDF" d="${d}"/></svg>`).toString('base64')
await withPage(async (p) => { await p.setViewportSize({ width: 1100, height: 600 }); await p.setContent(`<body style="margin:0;background:#100E0C;color:#999;font:14px sans-serif">${Object.entries(out).map(([n, v]) => `<div style="padding:24px 40px;display:flex;gap:40px;align-items:center;border-bottom:1px solid #333"><div style="width:130px">${n}</div><img src="${uri(v)}" style="width:620px"><img src="${uri(v)}" style="width:170px"></div>`).join('')}</body>`); await p.screenshot({ path: path.join(here, 'sheet-6-horizontal.png'), fullPage: true }) })
