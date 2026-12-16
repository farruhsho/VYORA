// App icon ideas, seen under an iOS-like rounded mask, an Android circle and at 60, 40, 29 px. node source/sketches/icons.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from '../geometry.mjs'
import { withPage } from '../../../../tools/lib.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), { P, INK } = G, S = 1024
const at = (k, dx, dy) => G.place(G.GLYPH.D[0], dx, dy, k)
const mid = (h, cx = G.D_W / 2) => { const k = h / 160; return at(k, 512 - cx * k, 512 - 80 * k) }
const icons = {
  'i1 inset': [INK.nero, INK.ivory, mid(620, 91)],
  // the tile is the stone: back, cap line and baseline run off the edges
  'i2 full bleed': [INK.nero, INK.ivory, P.intersect(P.subtract(P.union(`M0 0H470V1024H0Z`, G.place(G.disc(0, 0, 512), 512, 512)), G.place(G.light(0, 20), 500, -0.0, 6.4)), 'M0 0H1024V1024H0Z')],
  'i3 tall crop': [INK.nero, INK.ivory, P.intersect(mid(1024, 89), 'M0 0H1024V1024H0Z')],
  'i4 lamp behind': [INK.lamp, INK.nero, mid(620, 91)],
  'i5 stone tile, light only': [INK.ivory, INK.nero, G.place(G.lens(0, 0, 780), 512, 512)],
  'i6 velvet': [INK.velvet, INK.ivory, mid(700, 91)],
  'i7 full height, hangs': [INK.nero, INK.ivory, P.intersect(mid(860, 90), 'M0 0H1024V1024H0Z')],
}
const uri = {}
for (const [n, [bg, fg, d]] of Object.entries(icons)) { const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><rect width="1024" height="1024" fill="${bg}"/><path fill="${fg}" d="${d}"/></svg>`; fs.writeFileSync(path.join(here, n.split(' ')[0] + '.svg'), s + '\n'); uri[n] = 'data:image/svg+xml;base64,' + Buffer.from(s).toString('base64') }
const cell = (n) => `<div style="width:340px;padding:16px;box-sizing:border-box"><div style="font:14px sans-serif;margin-bottom:8px">${n}</div><div style="display:flex;gap:14px;align-items:end"><img src="${uri[n]}" style="width:150px;border-radius:34px"><img src="${uri[n]}" style="width:96px;border-radius:50%"></div><div style="display:flex;gap:12px;align-items:center;margin-top:12px">${[60, 40, 29].map((s) => `<img src="${uri[n]}" style="width:${s}px;border-radius:${s * .225}px">`).join('')}</div></div>`
const half = (bg, c) => `<div style="background:${bg};color:${c};display:flex;flex-wrap:wrap;width:1360px">${Object.keys(icons).map(cell).join('')}</div>`
await withPage(async (p) => { await p.setViewportSize({ width: 1360, height: 600 }); await p.setContent(`<body style="margin:0">${half('linear-gradient(#1c2b4a,#0b1120)', '#fff')}${half('linear-gradient(#dfe9f5,#f2e6dc)', '#000')}</body>`); await p.screenshot({ path: path.join(here, 'sheet-5-app-icons.png'), fullPage: true }) })
