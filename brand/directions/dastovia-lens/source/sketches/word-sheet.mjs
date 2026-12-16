// Contact sheet for wordmarks: large, then at true pixel widths 240, 120, 96, 72. node word-sheet.mjs OUT.png a.svg b.svg ...
import fs from 'node:fs'
import { withPage } from '../../../../tools/lib.mjs'
const [out, ...files] = process.argv.slice(2)
const row = (f) => { const s = fs.readFileSync(f, 'utf8'), [, , w, h] = s.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number), u = 'data:image/svg+xml;base64,' + Buffer.from(s).toString('base64')
  return `<div style="padding:26px 40px;border-bottom:1px solid #444"><div style="font:14px sans-serif;color:#999;margin-bottom:14px">${f.split(/[\\/]/).pop()} &nbsp; ${(w / 160).toFixed(2)}:1</div><img src="${u}" style="width:1320px"><div style="display:flex;gap:40px;align-items:center;margin-top:18px">${[240, 120, 96, 72].map((p) => `<img src="${u}" style="width:${p}px">`).join('')}<span style="background:#F3ECDF;padding:14px 24px;display:flex;gap:24px;align-items:center">${[120, 96, 72].map((p) => `<img src="${u}" style="width:${p}px;filter:brightness(0)">`).join('')}</span></div></div>` }
await withPage(async (page) => { await page.setViewportSize({ width: 1400, height: 800 }); await page.setContent(`<body style="margin:0;background:#100E0C">${files.map(row).join('')}</body>`); await page.waitForTimeout(200); await page.screenshot({ path: out, fullPage: true }) })
console.log(out)
