// Checks the claims made in CONCEPT.md: node brand/directions/dastovia-page/source/check.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import * as G from './geometry.mjs'
const { P } = G, here = path.dirname(fileURLToPath(import.meta.url)), svg = path.join(here, '../svg')
const ok = (what, pass, info = '') => { console.log(pass ? 'ok  ' : 'FAIL', what, info); if (!pass) process.exitCode = 1 }
const [a, b, c, d] = P.bounds(G.drawLight()); ok('door opening is 9:16', Math.abs((c - a) / (d - b) - 9 / 16) < 1e-3, `${c - a} x ${G.r3(d - b)}`)
ok('lens is 9:16', Math.abs(G.LENS.w / G.LENS.h - 9 / 16) < 1e-9, `${G.r3(G.LENS.w)} x ${G.r3(G.LENS.h)}`)
/* Coverage picture of a path: pixels per unit k, box in units. */
const raster = async (paths, w, k) => { const s = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -3 ${w} 166" width="${w * k}" height="${166 * k}">${paths}</svg>`; return sharp(Buffer.from(s)).extractChannel('alpha').raw().toBuffer({ resolveWithObject: true }) }
for (const [label, set, gaps] of [['regular', G.SET, G.GAPS], ['small', G.SET_SMALL, G.GAPS_SMALL]]) {
  const n = G.compose(set, gaps), at = Object.fromEntries(n.parts.map((p) => [p.id, p])), m = 2 * (at.I.x + G.I_W / 2)
  ok(`${label}: VIA is a half-turn around the I`, Math.abs(at.V.x + at.A2.x + 150 - m) < 1e-6)
  const k = 4, w = n.width
  for (let i = 0; i < 7; i++) { // smallest distance between neighbours, measured on a 0.25u grid
    const [p, q] = [n.parts[i], n.parts[i + 1]], pts = []
    for (const e of [p, q]) { const { data, info } = await raster(`<path d="${e.d}"/>`, w, k), L = []; for (let y = 0; y < info.height; y++) for (let x = 1; x < info.width - 1; x++) { const j = y * info.width + x; if (data[j] > 127 && (data[j - 1] <= 127 || data[j + 1] <= 127 || data[j - info.width] <= 127 || data[j + info.width] <= 127)) L.push([x, y]) } pts.push(L) }
    let min = 1e9; const near = (L, lo, hi) => L.filter(([x]) => x >= lo * k && x <= hi * k)
    for (const [x, y] of near(pts[0], q.x - 60, 1e9)) for (const [u, v] of near(pts[1], 0, p.x + p.w + 60)) { const s = (x - u) ** 2 + (y - v) ** 2; if (s < min) min = s }
    ok(`${label}: ${p.id[0]}-${q.id[0]} do not touch`, Math.sqrt(min) / k > 5, `nearest ${(Math.sqrt(min) / k).toFixed(1)}u`)
  }
}
const files = fs.readdirSync(svg), bad = files.filter((f) => /<text|<image|transform=|Gradient|<filter/.test(fs.readFileSync(path.join(svg, f), 'utf8')))
ok(`${files.length} files in svg/ hold plain paths only`, !bad.length, bad.join(' '))
const colours = files.filter((f) => new Set([...fs.readFileSync(path.join(svg, f), 'utf8').matchAll(/fill="(#[0-9A-F]{6})"/gi)].map((m) => m[1])).size > (/transparent|mono|symbol-small|foreground/.test(f) ? 1 : 2))
ok('logos use one ink', !colours.length, colours.join(' '))
