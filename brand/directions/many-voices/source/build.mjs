// Builds every logo file in svg/ and the construction drawing from the one sign in mark.mjs.
//   node brand/directions/many-voices/source/build.mjs
import fs from 'node:fs'
import * as M from './mark.mjs'
import { rhomb, circle, poly } from './pen.mjs'
const { P, move } = M
const root = new URL('../', import.meta.url)
export const C = { night: '#0E102B', indigo: '#1A1E52', ivory: '#F7F1E3', gold: '#F0B23E', ochre: '#BA630A', ink: '#14173F' }
const r2 = (n) => Math.round(n * 100) / 100 || 0

/* ---------- artwork: each logo is { a: main-colour paths, b: dot-colour paths } in its own units ---------- */
const sign = (x = 0, y = 0, k = 1) => ({ a: [['stroke', move(M.stroke, x, y, k)]], b: [['dot-round', move(M.dots[0], x, y, k)], ['dot-rhombic', move(M.dots[1], x, y, k)], ['dot-brush', move(M.dots[2], x, y, k)]] })
const word = (x = 0, y = 0, k = 1) => ({ a: [['vy', M.VY], ['o', move(M.O, M.XS[2])], ['r', move(M.R_, M.XS[3])], ['a', move(M.LAMBDA, M.XS[4])]].map(([id, d]) => [id, move(d, x, y, k)]), b: [['a-dot', move(M.WORD_DOT, x, y, k)]] })
const join = (...l) => ({ a: l.flatMap((v) => v.a), b: l.flatMap((v) => v.b) })
const tag = JSON.parse(fs.readFileSync(new URL('./tagline.json', import.meta.url), 'utf8')).glyphs
/** tagline letterspaced to run from x0 to x1, baseline y, scale k */
const tagline = (x0, x1, y, k) => { const l = tag[0].bounds[0], r = tag.at(-1).bounds[2], t = ((x1 - x0) / k - (r - l)) / (tag.length - 1); return { a: [['tagline', tag.map((g, i) => move(g.d, x0 + (i * t - l) * k, y, k)).join('')]], b: [] } }

const K = 0.625 // the initial is 1.5 capitals high: it hangs from the same headline and drops below the line
const yoraX = r2(239 * K + 15 - 83) // Y's headline starts 15 units after the brush dot
const main = (x = 0, y = 0) => ({ a: [...sign(x, y - 100, K).a, ...[['y', M.Y, 1], ['o', M.O, 2], ['r', M.R_, 3], ['a', M.LAMBDA, 4]].map(([id, d, i]) => [id, move(d, x + yoraX + M.XS[i], y)])], b: [...sign(x, y - 100, K).b, ['a-dot', move(M.WORD_DOT, x + yoraX, y)]] })
export const LOGOS = {
  main: main(),
  secondary: join(word(), tagline(0, 509, 44, 0.8)),
  symbol: sign(),
  wordmark: word(),
  monogram: { a: [['vy', M.VY]], b: [['dot', rhomb([52.8, -75], 12, 16)]] },
  horizontal: join(sign(), word(296, 172, 1.04)),
  vertical: join(sign(141, 0), word(8, 412)),
}

/* ---------- files ---------- */
const boxOf = (art) => { const b = [...art.a, ...art.b].map(([, d]) => P.bounds(d)); return [Math.min(...b.map((v) => v[0])), Math.min(...b.map((v) => v[1])), Math.max(...b.map((v) => v[2])), Math.max(...b.map((v) => v[3]))] }
const TITLE = { main: 'VYORA', secondary: 'VYORA, Stories Without Limits', symbol: 'VYORA symbol', wordmark: 'VYORA', monogram: 'VYORA monogram', horizontal: 'VYORA', vertical: 'VYORA' }
const svg = (name, art, [ca, cb], { bg, pad = 0 } = {}) => {
  const [x0, y0, x1, y1] = boxOf(art), x = r2(x0 - pad), y = r2(y0 - pad), w = r2(x1 - x0 + 2 * pad), h = r2(y1 - y0 + 2 * pad)
  const one = ([id, d], i) => `    <path id="${id}" d="${d}"/>`
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${TITLE[name]}">\n${bg ? `  <rect id="ground" x="${x}" y="${y}" width="${w}" height="${h}" fill="${bg}"/>\n` : ''}  <g id="story" fill="${ca}">\n${art.a.map(one).join('\n')}\n  </g>\n  <g id="voices" fill="${cb}">\n${art.b.map(one).join('\n')}\n  </g>\n</svg>\n`
}
const save = (f, s) => fs.writeFileSync(new URL(f, root), s)
const clear = { main: 50, secondary: 50, symbol: 68, wordmark: 50, monogram: 50, horizontal: 68, vertical: 68 } // clear space, see CONCEPT.md

if (/[\\/]build\.mjs$/.test(process.argv[1] ?? '')) {
  for (const f of fs.readdirSync(new URL('svg/', root))) fs.rmSync(new URL(`svg/${f}`, root))
  for (const [name, art] of Object.entries(LOGOS)) {
    save(`svg/${name}-dark.svg`, svg(name, art, [C.ivory, C.gold])) // transparent, for dark grounds
    save(`svg/${name}-light.svg`, svg(name, art, [C.ink, C.ochre])) // transparent, for light grounds
    save(`svg/${name}-mono-white.svg`, svg(name, art, ['#FFFFFF', '#FFFFFF']))
    save(`svg/${name}-mono-black.svg`, svg(name, art, ['#000000', '#000000']))
    save(`svg/${name}-on-night.svg`, svg(name, art, [C.ivory, C.gold], { bg: C.night, pad: clear[name] })) // opaque, clear space included
    save(`svg/${name}-on-ivory.svg`, svg(name, art, [C.ink, C.ochre], { bg: C.ivory, pad: clear[name] }))
    const b = boxOf(art); console.log(name.padEnd(11), b.map(r2).join(' '), ` ${r2(b[2] - b[0])} x ${r2(b[3] - b[1])}`)
  }
  /* app icon, 1024, full bleed, no baked corners */
  const k = 2.58, b = boxOf(LOGOS.symbol), ix = 512 - ((b[0] + b[2]) / 2) * k, iy = 512 - ((b[1] + b[3]) / 2) * k
  const icon = sign(r2(ix), r2(iy), k), p = ([id, d]) => `  <path id="${id}" d="${d}"`
  save('svg/app-icon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024" role="img" aria-label="VYORA app icon">\n  <rect id="ground" width="1024" height="1024" fill="${C.indigo}"/>\n${icon.a.map((v) => p(v) + ` fill="${C.ivory}"/>`).join('\n')}\n${icon.b.map((v) => p(v) + ` fill="${C.gold}"/>`).join('\n')}\n</svg>\n`)
  /* favicon, drawn again on a 16 pixel grid (2 units = 1 px): the same parts, snapped so that the gaps stay open */
  const fav = { stroke: P.union('M2 8L6.500 4H15L11.500 8Z', 'M6 5H12C12.200 13.500 12.800 20 16.500 24.500L12 29C8 25 6 16 6 5Z'), dots: [circle([19.6, 20.8], 3.1), rhomb([23.2, 12.8], 3.4, 4.1), 'M28.800 2C29.800 4.800 29.700 7.400 27.800 8.200C26.100 8.900 24.200 7.800 24.200 6C24.200 4.600 25.800 3.500 28.800 2Z'] }
  save('svg/favicon.svg', `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32" role="img" aria-label="VYORA">\n  <rect width="32" height="32" rx="6" fill="${C.indigo}"/>\n  <path fill="${C.ivory}" d="${fav.stroke}"/>\n${fav.dots.map((d) => `  <path fill="${C.gold}" d="${d}"/>`).join('\n')}\n</svg>\n`)
}
