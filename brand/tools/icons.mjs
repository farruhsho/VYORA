// Symbol SVG -> favicon.ico and every app-icon size for web, Android and iOS.
import path from 'node:path'
import fs from 'node:fs'
import sharp from 'sharp'
import { cli, ico, readSvg, shoot, withPage, write } from './lib.mjs'

const o = cli({
  usage: `node brand/tools/icons.mjs --symbol SYMBOL.svg --bg "#0A0C10" --out DIR [options]
  --symbol    the mark alone, transparent background
  --bg        flat icon background colour
  --master    full-bleed square icon master, used instead of symbol + bg for the finished icons
  --favicon   square SVG drawn for 16-48 px, used instead of the symbol on a rounded tile
  --mono      one-colour symbol for Android themed icons (default: the symbol, filled white)
  --scale     size of the symbol's longest side as a share of the icon (default: as large as the Android safe circle allows)
  --shift     move the symbol, "x,y" as a share of the icon (default: centred on its smallest enclosing circle)`,
})
for (const k of ['symbol', 'bg', 'out']) if (!o[k]) throw new Error(`--${k} is required (see --help)`)
if (!/^#[0-9a-f]{6}$/i.test(o.bg)) throw new Error('--bg must be a six-digit hex colour')
const square = (f) => { const s = f && readSvg(f); if (s && Math.abs(s.width - s.height) > 0.01) throw new Error(`${f}: needs a square viewBox`); return s }
const symbol = readSvg(o.symbol), master = square(o.master), favicon = square(o.favicon)
const mono = o.mono ? readSvg(o.mono) : symbol
const SAFE = 33 / 108 // Android: content inside a 66 dp circle on the 108 dp canvas is never masked

const alpha = async (png) => {
  const { data, info } = await sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true })
  const pts = []
  for (let y = 0; y < info.height; y++) {
    let first = -1, last = -1
    for (let x = 0; x < info.width; x++) if (data[y * info.width + x] > 24) { if (first < 0) first = x; last = x }
    if (first >= 0) pts.push([first, y], [last + 1, y], [first, y + 1], [last + 1, y + 1])
  }
  return pts
}
/** Smallest circle around the ink (Badoiu-Clarkson: step towards the farthest point, ever smaller). */
function enclosing(pts) {
  let [x, y] = pts[0], far
  const farthest = () => pts.reduce((m, p) => { const d = Math.hypot(p[0] - x, p[1] - y); return d > m.d ? { d, p } : m }, { d: -1 })
  for (let i = 1; i < 4000; i++) { far = farthest().p; x += (far[0] - x) / (i + 1); y += (far[1] - y) / (i + 1) }
  return { x, y, r: farthest().d }
}

await withPage(async (page) => {
  const long = Math.max(symbol.width, symbol.height), box = 600
  const ink = await alpha(await shoot(page, `<img src="${symbol.uri}" style="width:${(box * symbol.width) / long}px">`, { width: box, height: box }))
  if (!ink.length) throw new Error(`${o.symbol}: nothing visible`)
  const c = enclosing(ink), r = c.r / box
  const xs = ink.map((p) => p[0]), ys = ink.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const scale = o.scale ? Number(o.scale) : (SAFE * 0.97) / r
  const shift = o.shift ? o.shift.split(',').map(Number) : null

  // the symbol on a square canvas of n px
  const place = (svg, n, style = '') => {
    const s = scale * n, w = (s * svg.width) / long, h = (s * svg.height) / long
    const left = shift ? (n - w) / 2 + shift[0] * n : n / 2 - (c.x / box) * s
    const top = shift ? (n - h) / 2 + shift[1] * n : n / 2 - (c.y / box) * s
    return `<img src="${svg.uri}" style="position:absolute;left:${left}px;top:${top}px;width:${w}px;height:${h}px;${style}">`
  }
  const tile = (n, radius = 0) => `<div style="position:relative;width:${n}px;height:${n}px;overflow:hidden;border-radius:${radius * 100}%;background:${o.bg}">${master ? `<img src="${master.uri}" style="width:${n}px;height:${n}px">` : place(symbol, n)}</div>`
  const png = (n, html) => shoot(page, html, { width: n, height: n })
  const save = (f, b) => write(path.join(o.out, f), b)
  const opaque = (b) => sharp(b).flatten({ background: o.bg }).removeAlpha().png({ compressionLevel: 9 }).toBuffer()

  // web
  const fav = (n) => {
    if (favicon) return `<img src="${favicon.uri}" style="width:${n}px;height:${n}px">`
    const k = (0.76 * n) / Math.max(x1 - x0, y1 - y0) // no mask here: the ink fills 76% of the tile, centred on its box
    return `<div style="position:relative;width:${n}px;height:${n}px;overflow:hidden;border-radius:22%;background:${o.bg}"><img src="${symbol.uri}" style="position:absolute;width:${(k * box * symbol.width) / long}px;left:${n / 2 - (k * (x0 + x1)) / 2}px;top:${n / 2 - (k * (y0 + y1)) / 2}px"></div>`
  }
  const favs = []
  for (const size of [16, 32, 48]) favs.push({ size, png: await png(size, fav(size)) })
  save('web/favicon.ico', ico(favs))
  for (const f of favs) save(`web/favicon-${f.size}.png`, f.png)
  if (favicon) save('web/favicon.svg', fs.readFileSync(o.favicon))
  save('web/apple-touch-icon.png', await opaque(await png(180, tile(180))))
  for (const n of [192, 512]) {
    save(`web/icon-${n}.png`, await png(n, tile(n, 0.22)))
    save(`web/icon-maskable-${n}.png`, await opaque(await png(n, tile(n))))
  }

  // Android: legacy icons, adaptive layers (108 dp), themed icon, Play Store
  const res = 'android/res'
  for (const [dpi, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
    const n = 48 * k, layer = 108 * k
    save(`${res}/mipmap-${dpi}/ic_launcher.png`, await png(n, tile(n, 0.18)))
    save(`${res}/mipmap-${dpi}/ic_launcher_round.png`, await png(n, tile(n, 0.5)))
    save(`${res}/mipmap-${dpi}/ic_launcher_foreground.png`, await png(layer, place(symbol, layer)))
    save(`${res}/mipmap-${dpi}/ic_launcher_monochrome.png`, await png(layer, place(mono, layer, 'filter:brightness(0) invert(1)')))
  }
  const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>
</adaptive-icon>
`
  save(`${res}/mipmap-anydpi-v26/ic_launcher.xml`, adaptive)
  save(`${res}/mipmap-anydpi-v26/ic_launcher_round.xml`, adaptive)
  save(`${res}/values/ic_launcher_background.xml`, `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${o.bg.toUpperCase()}</color>\n</resources>\n`)
  save('android/play-store-512.png', await opaque(await png(512, tile(512))))

  // iOS: same file names as the Flutter template; no alpha, no rounded corners (the App Store refuses both)
  const set = 'ios/AppIcon.appiconset', images = []
  const ios = [['iphone', 20, [2, 3]], ['iphone', 29, [1, 2, 3]], ['iphone', 40, [2, 3]], ['iphone', 60, [2, 3]], ['ipad', 20, [1, 2]], ['ipad', 29, [1, 2]], ['ipad', 40, [1, 2]], ['ipad', 76, [1, 2]], ['ipad', 83.5, [2]], ['ios-marketing', 1024, [1]]]
  const done = new Set()
  for (const [idiom, pt, scales] of ios) for (const k of scales) {
    const filename = `Icon-App-${pt}x${pt}@${k}x.png`
    images.push({ size: `${pt}x${pt}`, idiom, filename, scale: `${k}x` })
    if (done.has(filename)) continue
    done.add(filename)
    save(`${set}/${filename}`, await opaque(await png(pt * k, tile(pt * k))))
  }
  save(`${set}/Contents.json`, JSON.stringify({ images, info: { version: 1, author: 'xcode' } }, null, 2) + '\n')

  // proof that Android launchers cannot cut the symbol
  const fg = await alpha(await png(432, place(symbol, 432)))
  const reach = Math.max(...fg.map(([x, y]) => Math.hypot(x - 216, y - 216))) / 432
  console.log(`${o.out}: ${favs.length + 6 + (favicon ? 1 : 0)} web, 24 Android and ${done.size + 1} iOS files. Symbol is ${(scale * 100).toFixed(1)}% of the icon.`)
  console.log(`Android safe circle: symbol reaches ${(reach * 108).toFixed(1)} dp of the allowed 33 dp${reach > SAFE ? '. TOO LARGE: lower --scale or fix --shift' : ', fine'}`)
  if (reach > SAFE) process.exitCode = 2
})
