// Presentation board (from a small JSON file) or contact sheet (from a list of SVGs) -> PNG.
import fs from 'node:fs'
import path from 'node:path'
import { FONTS, cli, fit, readSvg, shoot, withPage, write } from './lib.mjs'

const o = cli({
  lists: ['sheet'],
  usage: `node brand/tools/board.mjs BOARD.json --out board.png
node brand/tools/board.mjs --sheet A.svg B.svg ... --out sheet.png [--bg "#FFFFFF"] [--cols 3]
BOARD.json (paths are relative to it; only "title" and "symbol" are required):
  { "title": "The Vertical Cut", "note": "One sentence on the idea.", "dark": "#0A0C10", "light": "#F4F5F8",
    "symbol":  { "dark": "svg/symbol-dark.svg", "light": "svg/symbol-light.svg" },
    "main":    { "dark": "svg/main-dark.svg", "light": "svg/main-light.svg", "mono": "svg/main-mono.svg" },
    "appIcon": "svg/app-icon.svg",
    "favicon": "svg/favicon.svg",
    "lockups": [{ "label": "Vertical", "src": "svg/vertical-dark.svg", "on": "dark" }],
    "palette": [{ "name": "Lumen 500", "hex": "#F59E1F" }] }`,
})
if (!o.out) throw new Error('needs --out FILE.png')

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const inter = fs.readFileSync(path.join(FONTS, 'inter/Inter.ttf')).toString('base64')
const css = `@font-face{font-family:BoardInter;src:url(data:font/ttf;base64,${inter});font-weight:100 900}
body{font-family:BoardInter;-webkit-font-smoothing:antialiased}*{box-sizing:border-box}
.cap{position:absolute;left:32px;top:26px;font-size:20px;font-weight:500;opacity:.72}
.panel{position:relative;display:flex;align-items:center;justify-content:center;overflow:hidden}`
const img = (svg, w, h, style = '') => {
  const k = Math.min(w / svg.width, h / svg.height)
  return `<img src="${svg.uri}" style="width:${svg.width * k}px;height:${svg.height * k}px;${style}">`
}
const px = (svg, n) => { const s = fit(svg, n); return `<img src="${svg.uri}" style="width:${s.width}px;height:${s.height}px">` }
const BLACK = 'filter:brightness(0)', WHITE = 'filter:brightness(0) invert(1)'
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
const on = (hex) => (ratio(hex, '#0A0C10') > ratio(hex, '#F4F5F8') ? '#0A0C10' : '#F4F5F8') // the more readable text colour

if (o.sheet) {
  if (!o.sheet.length) throw new Error('--sheet needs SVG files')
  const svgs = o.sheet.map((f) => readSvg(f))
  const bg = o.bg ?? '#FFFFFF', cols = Number(o.cols ?? Math.min(4, Math.ceil(Math.sqrt(svgs.length)))), W = 460, H = 520
  const size = { width: cols * W, height: Math.ceil(svgs.length / cols) * H }
  const cells = svgs.map((s) => `<div style="width:${W}px;height:${H}px;position:relative;border:1px solid ${on(bg)}22;color:${on(bg)}">
    <div class="cap" style="left:24px;top:20px;font-size:18px">${esc(path.basename(s.file, '.svg'))}</div>
    <div class="panel" style="height:400px;padding-top:40px">${img(s, 320, 280)}</div>
    <div style="display:flex;gap:32px;align-items:center;justify-content:center;height:96px">${[96, 48, 32, 24, 16].map((n) => px(s, n)).join('')}</div></div>`)
  await withPage(async (page) => write(o.out, await shoot(page, `<style>${css}</style><div style="display:flex;flex-wrap:wrap;width:${size.width}px;height:${size.height}px;background:${bg}">${cells.join('')}</div>`, size)))
  console.log(`${o.out}  ${size.width}x${size.height}, ${svgs.length} sketches with 96, 48, 32, 24 and 16 px previews`)
} else {
  const file = o._[0]
  if (!file) throw new Error('needs BOARD.json or --sheet')
  const b = JSON.parse(fs.readFileSync(file, 'utf8'))
  const load = (f) => readSvg(path.resolve(path.dirname(file), f))
  if (!b.title || !(b.symbol?.dark ?? b.symbol)) throw new Error(`${file}: "title" and "symbol" are required`)
  const set = (v) => { if (!v) return null; const p = typeof v === 'string' ? { dark: v } : v; const dark = load(p.dark ?? p.light); return { dark, light: p.light ? load(p.light) : dark, mono: p.mono ? load(p.mono) : dark } }
  const dark = b.dark ?? '#0A0C10', light = b.light ?? '#F4F5F8'
  const symbol = set(b.symbol), main = set(b.main) ?? symbol, small = b.favicon ? { dark: load(b.favicon), light: load(b.favicon) } : symbol
  const icon = b.appIcon ? load(b.appIcon) : null
  const W = 2400, gap = 8

  // a neutral home screen: busy, as real ones are, but with invented apps only
  const TILES = ['#2E6BE6', '#F2F2F4', '#28A05A', '#E0483E', '#6A4BD8', '#F0B429', '#15181F', '#1FA7B8', '#E86A9A', '#FFFFFF', '#3A4356', '#EF7B2D', '#8AC53E', '#0F4C81', '#B8BEC9']
  const GLYPHS = ['<circle cx="32" cy="32" r="13"/>', '<rect x="19" y="21" width="26" height="22" rx="5"/>', '<path d="M18 43 28 27l7 9 4-5 8 12z"/>', '<rect x="20" y="19" width="24" height="5" rx="2.5"/><rect x="20" y="29.500" width="24" height="5" rx="2.5"/><rect x="20" y="40" width="15" height="5" rx="2.5"/>', '<path d="M32 18 45 32 32 46 19 32z"/>', '<circle cx="32" cy="32" r="10" fill="none" stroke-width="6"/>']
  const phone = (night) => {
    const ink = night ? '#FFFFFF' : '#101319', tile = (i, mine) => `<div style="width:64px;text-align:center"><div style="width:64px;height:64px;border-radius:22.4%;overflow:hidden;background:${mine ? dark : TILES[i % TILES.length]}">${
      mine ? (icon ? img(icon, 64, 64) : `<div class="panel" style="width:64px;height:64px">${img(symbol.dark, 42, 42)}</div>`)
        : `<svg viewBox="0 0 64 64" width="64" height="64" fill="${on(TILES[i % TILES.length])}" stroke="${on(TILES[i % TILES.length])}" stroke-width="0" opacity=".86">${GLYPHS[(i * 7 + (i >> 2)) % GLYPHS.length]}</svg>`}</div>
      <div style="font-size:11px;font-weight:500;margin-top:6px;height:14px;color:${ink}">${mine ? esc(b.appName ?? 'VYORA') : ''}</div></div>`
    const MINE = 9
    return `<div style="width:388px;height:824px;border-radius:58px;padding:10px;background:#050608;box-shadow:0 0 0 2px #3A404C,0 24px 60px #0006">
      <div style="position:relative;height:100%;border-radius:48px;overflow:hidden;background:${night ? 'linear-gradient(165deg,#1D2A44,#0D1220 55%,#2B1B2E)' : 'linear-gradient(165deg,#DCE6F2,#F3EDE4 55%,#E9D6D2)'}">
        <div style="display:flex;justify-content:space-between;padding:17px 30px 0;font-size:15px;font-weight:600;color:${ink}"><span>21:40</span><span style="width:24px;height:12px;margin-top:3px;border-radius:4px;border:1.5px solid ${ink}"><i style="display:block;margin:1.5px;height:6px;width:14px;border-radius:1.5px;background:${ink}"></i></span></div>
        <div style="display:grid;grid-template-columns:repeat(4,64px);justify-content:space-between;row-gap:16px;padding:34px 26px">${Array.from({ length: 20 }, (_, i) => tile(i + (i > MINE ? 1 : 0), i === MINE)).join('')}</div>
        <div style="position:absolute;left:12px;right:12px;bottom:12px;height:92px;border-radius:34px;background:${night ? '#FFFFFF1F' : '#FFFFFF80'};display:flex;justify-content:space-between;padding:14px 14px">${[4, 12, 6, 1].map((i) => tile(i)).join('')}</div>
      </div></div>`
  }
  const panel = (w, h, bg, cap, body) => `<div class="panel" style="width:${w}px;height:${h}px;background:${bg};color:${on(bg)}"><div class="cap">${esc(cap)}</div>${body}</div>`
  const row = (...cells) => `<div style="display:flex;gap:${gap}px;margin-top:${gap}px">${cells.join('')}</div>`
  const third = (W - 2 * gap) / 3, half = (W - gap) / 2

  const lockups = b.lockups ?? [], rows = []
  rows.push(row(panel(1336, 960, dark, 'Primary, dark', img(main.dark, 820, 460)), panel(W - 1336 - gap, 960, '#8A909C', 'App icon on a home screen', `<div style="display:flex;gap:56px;margin-top:40px">${phone(true)}${phone(false)}</div>`)))
  rows.push(row(panel(third, 460, light, 'Primary, light', img(main.light, 480, 230)), panel(third, 460, '#FFFFFF', 'One colour, black', img(main.mono, 480, 230, BLACK)), panel(third, 460, '#000000', 'One colour, white', img(main.mono, 480, 230, WHITE))))
  for (let i = 0; i < lockups.length; i += 4) {
    const part = lockups.slice(i, i + 4), w = (W - gap * (part.length - 1)) / part.length
    rows.push(row(...part.map((l) => panel(w, 400, l.on === 'light' ? light : l.on === 'dark' || !l.on ? dark : l.on, l.label, img(load(l.src), w * 0.62, 200)))))
  }

  await withPage(async (page) => {
    const zoom = async (svg, bg) => { // the real 16 px rendering, enlarged without smoothing
      const s = fit(svg, 16), png = await shoot(page, `<div style="width:${s.width}px;height:${s.height}px;background:${bg}">${px(svg, 16)}</div>`, s)
      return `<img src="data:image/png;base64,${png.toString('base64')}" style="width:${s.width * 12}px;height:${s.height * 12}px;image-rendering:pixelated">`
    }
    const sizes = async (svg, bg, cap) => panel(half, 320, bg, cap, `<div style="display:flex;align-items:center;gap:44px;padding-top:30px">${[128, 64, 48, 32, 24, 16].map((n) => `<div style="text-align:center">${px(svg, n)}</div>`).join('')}<div style="margin-left:36px">${await zoom(svg, bg)}</div></div>`)
    rows.push(row(await sizes(small.dark, dark, 'Actual pixels: 128, 64, 48, 32, 24, 16. Right: the 16 px version enlarged'), await sizes(small.light, light, 'The same on light')))
    if (b.palette?.length) rows.push(row(...b.palette.map((c) => `<div style="flex:1;height:220px;background:${c.hex};color:${on(c.hex)};padding:26px 28px;font-size:20px;line-height:30px"><b style="font-weight:600">${esc(c.name)}</b><br>${esc(c.hex.toUpperCase())}<div style="margin-top:56px;font-size:17px;opacity:.8">${ratio(c.hex, dark).toFixed(1)}:1 on dark, ${ratio(c.hex, light).toFixed(1)}:1 on light</div></div>`)))

    const html = `<style>${css}</style><div id="board" style="width:${W}px;background:#FFFFFF;color:#0A0C10;padding-bottom:0">
      <div style="padding:56px 32px 48px;display:flex;justify-content:space-between;align-items:flex-end;gap:80px"><h1 style="font-size:64px;line-height:68px;font-weight:650;letter-spacing:-.02em;white-space:nowrap">${esc(b.title)}</h1><p style="font-size:26px;line-height:38px;max-width:1100px;color:#434A59;text-wrap:balance">${esc(b.note ?? '')}</p></div>${rows.join('')}</div>`
    await shoot(page, html, { width: W, height: 100 })
    const height = await page.evaluate(async () => { await document.fonts.ready; return Math.ceil(document.getElementById('board').getBoundingClientRect().height) })
    write(o.out, await shoot(page, html, { width: W, height }))
    console.log(`${o.out}  ${W}x${height}`)
  })
}
