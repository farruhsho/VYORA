// Writes motion/logo.html, motion/intro.html and motion/outro.html from the same shapes as the logos.
//   node brand/directions/many-voices/source/motion-build.mjs
import fs from 'node:fs'
import * as M from './mark.mjs'
import { LOGOS, C } from './build.mjs'
import { circle, rhomb, poly, pt } from './pen.mjs'

/* each dot shape as radii around its centre, so that one shape can turn into another */
const flat = (d) => { const t = d.match(/[MLCZ]|-?[\d.]+(?:e-?\d+)?/g); let i = 0, c, cur, st; const o = [], n = () => [+t[i++], +t[i++]]; while (i < t.length) { if (/[A-Z]/.test(t[i])) c = t[i++]; if (c === 'M') { cur = st = n(); o.push(cur); c = 'L' } else if (c === 'L') { cur = n(); o.push(cur) } else if (c === 'C') { const a = cur, b = n(), e = n(), f = n(); for (let k = 1; k <= 40; k++) { const s = k / 40, m = 1 - s; o.push([0, 1].map((j) => m ** 3 * a[j] + 3 * m * m * s * b[j] + 3 * m * s * s * e[j] + s ** 3 * f[j])) } cur = f } else if (c === 'Z') o.push(st) } return o }
const SHAPES = { round: circle([0, 0], 24), rhomb: rhomb([0, 0], 25.5, 34), brush: M.brush([0, 0]), square: poly([-21, -21], [21, -21], [21, 21], [-21, 21]), tick: poly([-25, -14], [-1, -32], [25, 14], [1, 32]) }
const corners = [0, 90, 180, 270, 45, 135, 225, 315, (Math.atan2(-40, 20) * 180) / Math.PI + 360, ...[[-25, -14], [-1, -32], [25, 14], [1, 32]].map(([x, y]) => ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360)]
const ANG = [...new Set([...Array.from({ length: 72 }, (_, i) => i * 5), ...corners])].sort((a, b) => a - b).map((d) => (d * Math.PI) / 180)
const radii = (d) => { const p = flat(d); return ANG.map((a) => { const u = [Math.cos(a), Math.sin(a)]; let best = 0; for (let i = 0; i < p.length; i++) { const A = p[i], B = p[(i + 1) % p.length], e = [B[0] - A[0], B[1] - A[1]], den = u[0] * e[1] - u[1] * e[0]; if (Math.abs(den) < 1e-9) continue; const r = (A[0] * e[1] - A[1] * e[0]) / den, s = (A[0] * u[1] - A[1] * u[0]) / den; if (r > 0 && s > -1e-6 && s < 1 + 1e-6) best = Math.max(best, r) } return Math.round(best * 100) / 100 }) }
const R = Object.fromEntries(Object.entries(SHAPES).map(([k, d]) => [k, radii(d)]))
/* a quiet field of voices for the intro: fixed positions, no randomness at play time */
const names = Object.keys(SHAPES), FIELD = []
for (let i = 0; i < 46; i++) { const h = (n) => { const v = Math.sin((i + 1) * n) * 43758.5453; return v - Math.floor(v) }; FIELD.push([Math.round((h(12.9898) - 0.5) * 1160), Math.round((((i + h(3.71)) / 46) - 0.5) * 2000), Math.round((0.24 + 0.95 * h(78.233) ** 2.4) * 100) / 100, names[Math.floor(h(45.164) * 5)], Math.round(h(94.673) * 45) / 100, i % 3]) }

const yora = LOGOS.main.a.filter(([id]) => id !== 'stroke').map(([, d]) => d).join(''), adot = LOGOS.main.b.at(-1)[1], tag = LOGOS.secondary.a.at(-1)[1]
const page = (title, duration, extra, script) => `<!doctype html>
<meta charset="utf-8">
<title>${title}</title>
<!-- Built by source/motion-build.mjs. renderFrame(t) alone decides what is visible at second t. Open in a browser to watch it loop. -->
<style>
  html, body { height: 100%; margin: 0; background: ${C.night} }
  #bg, svg { will-change: transform } /* own layers, so the ground is never painted again */
  #bg { position: fixed; inset: 0; background: radial-gradient(120% 70% at 50% 46%, #1B2056 0%, #12153A 46%, ${C.night} 100%) }
  #bg::after { content: ''; position: absolute; inset: 0; opacity: .07; background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='360' height='360'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.8' numOctaves='2' seed='7' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .6 0 0 0 0 .62 0 0 0 0 .8 1.6 0 0 0 -.35'/%3E%3C/filter%3E%3Crect width='360' height='360' filter='url(%23g)'/%3E%3C/svg%3E") } /* still film grain: keeps the dark ground from banding */
  svg { position: fixed; inset: 0; width: 100%; height: 100% }
</style>
<div id="bg" data-bg></div>
<svg viewBox="-540 -960 1080 1920">
  <defs>
    <radialGradient id="warm"><stop offset="0" stop-color="#FFC766" stop-opacity=".5"/><stop offset=".35" stop-color="#F0B23E" stop-opacity=".16"/><stop offset="1" stop-color="#F0B23E" stop-opacity="0"/></radialGradient>
    <clipPath id="wipe"><path id="wipe-edge" d="M0 0"/></clipPath>
    <filter id="soft" x="-60%" y="-60%" width="220%" height="220%"><feGaussianBlur stdDeviation="9"/></filter>
  </defs>
  <g id="glow"></g>
  <g id="field"></g>
  <g id="ink" fill="${C.ivory}"><path id="head"/><path id="stem"/></g>
${extra}
  <g id="dots"></g>
</svg>
<script>
  window.duration = ${duration}
  const NIB = ${JSON.stringify(M.NIB)}, HEAD = ${JSON.stringify(M.HEAD)}, STEM = ${JSON.stringify(M.STEM)}, DOTS = ${JSON.stringify(M.DOTS)}
  const ANG = ${JSON.stringify(ANG.map((a) => Math.round(a * 1e4) / 1e4))}
  const R = ${JSON.stringify(R)}
  const GOLD = '${C.gold}', NS = 'http://www.w3.org/2000/svg', $ = (id) => document.getElementById(id)
  const make = (tag, parent, at = {}) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); parent.appendChild(e); return e }
  const part = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a))), mix = (a, b, k) => a + (b - a) * k
  const outCubic = (x) => 1 - (1 - x) ** 3, outExpo = (x) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x)), inCubic = (x) => x ** 3
  const inOut = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2)
  const press = (x) => (x <= 0 || x >= 1 ? 1 : 1 + 0.16 * Math.sin(Math.PI * x) * (1 - x)) // a touch of the pen: swells, then settles
  const P = ([x, y], s) => (x + (s * NIB[0]) / 2).toFixed(2) + ' ' + (y + (s * NIB[1]) / 2).toFixed(2)
  // the stroke written up to h (headline, 0 to 1) and s (stem, 0 to 1): the same nib, swept only part of the way
  const write = (h, s) => {
    const e = [mix(HEAD[0][0], HEAD[1][0], h), HEAD[0][1]]
    $('head').setAttribute('d', h > 0 ? 'M' + P(HEAD[0], -1) + 'L' + P(e, -1) + 'L' + P(e, 1) + 'L' + P(HEAD[0], 1) + 'Z' : 'M0 0')
    const l = (a, b) => [mix(a[0], b[0], s), mix(a[1], b[1], s)], [a, b, c, d] = STEM, ab = l(a, b), bc = l(b, c), cd = l(c, d), x = l(ab, bc), y = l(bc, cd), m = l(x, y)
    $('stem').setAttribute('d', s > 0 ? 'M' + P(a, -1) + 'C' + P(ab, -1) + ' ' + P(x, -1) + ' ' + P(m, -1) + 'L' + P(m, 1) + 'C' + P(x, 1) + ' ' + P(ab, 1) + ' ' + P(a, 1) + 'Z' : 'M0 0')
  }
  const shape = (a, b, k, x, y, s) => 'M' + ANG.map((g, i) => { const r = mix(R[a][i], R[b][i], k) * s; return (x + Math.cos(g) * r).toFixed(2) + ' ' + (y + Math.sin(g) * r).toFixed(2) }).join('L') + 'Z'
  const dot = [0, 1, 2].map(() => ({ glow: make('circle', $('glow'), { fill: 'url(#warm)' }), ink: make('path', $('dots'), { fill: GOLD }) }))
  const putDot = (i, a, b, k, x, y, s, op = 1, glow = 1) => { dot[i].ink.setAttribute('d', shape(a, b, k, x, y, s)); dot[i].ink.setAttribute('opacity', op); dot[i].glow.setAttribute('cx', Math.round(x)); dot[i].glow.setAttribute('cy', Math.round(y)); dot[i].glow.setAttribute('r', Math.max(0, Math.round(105 * s))); dot[i].glow.setAttribute('opacity', (op * glow).toFixed(2)) }
  const NATIVE = ['round', 'rhomb', 'brush']
  // a sign of scale k whose centre sits at cx, cy: returns the position of a point of the 240 grid
  const place = (cx, cy, k) => { $('ink').setAttribute('transform', 'translate(' + (cx - 121.3 * k) + ' ' + (cy - 120 * k) + ') scale(' + k + ')'); return ([x, y]) => [cx + (x - 121.3) * k, cy + (y - 120) * k] }
${script}
  if (!navigator.webdriver) requestAnimationFrame(function loop(ms) { renderFrame((ms / 1000) % (duration + 0.6)); requestAnimationFrame(loop) })
</script>
`
/* main logo placement for intro and outro: 598 units wide, scale 1.45 */
const LK = 1.45, LX = -(1.25 + 598 / 2) * LK, LY = 25 * LK
const lockup = `  <g id="lock" transform="translate(${LX.toFixed(2)} ${LY.toFixed(2)}) scale(${LK})">
    <g clip-path="url(#wipe)"><path id="yora" fill="${C.ivory}" d="${yora}"/></g>
    <path id="adot" fill="${C.gold}" d="${adot}"/>
  </g>
  <path id="tag" fill="${C.ivory}" d="${tag}"/>`
const lockJs = `
  // where the sign sits inside the main logo
  const LK = ${LK}, SK = ${0.625 * LK}, SX = ${(LX + 121.3 * 0.625 * LK).toFixed(3)}, SY = ${(LY + (120 * 0.625 - 100) * LK).toFixed(3)}
  // reveal YORA from x0 to the pen-cut edge at k (0 to 1)
  const reveal = (k) => { const x = mix(120, 820, k); $('wipe-edge').setAttribute('d', 'M60 -140H' + (x + 60) + 'L' + (x - 150) + ' 60H60Z') }
  const aDot = (k) => { $('adot').setAttribute('transform', 'translate(' + ${(M.XS[4] + 239 * 0.625 + 15 - 83 + 45).toFixed(2)} + ' ' + (-23 - 60 * (1 - k)) + ') scale(' + Math.max(0.001, k) + ') translate(' + -${(M.XS[4] + 239 * 0.625 + 15 - 83 + 45).toFixed(2)} + ' 23)'); $('adot').setAttribute('opacity', Math.min(1, k * 2)) }
  const tagline = (op, dy) => { $('tag').setAttribute('opacity', op); $('tag').setAttribute('transform', 'translate(' + (-254.5 * 1.62) + ' ' + (168 + dy) + ') scale(1.62)') }
`
const out = (f, s) => fs.writeFileSync(new URL(`../motion/${f}`, import.meta.url), s)

out('logo.html', page('VYORA logo, 2.5 s', 2.5, '', `
  // three dots wait as an ellipsis, then climb into place as the pen writes the stroke
  const START = ['square', 'round', 'tick']
  window.renderFrame = (t) => {
    const push = 2.3 * mix(1, 1.035, part(t, 0, 2.5)), at = place(0, 0, push)
    write(inOut(part(t, 0.55, 0.85)), inOut(part(t, 0.72, 1.3)))
    DOTS.forEach((c, i) => {
      const born = outExpo(part(t, 0.06 + i * 0.12, 0.5 + i * 0.12)), late = [0, 0.15, 0.08][i], go = inOut(part(t, 0.6 + late, 1.2 + late)), [x, y] = at(c), hit = part(t, 1.16 + late, 1.5 + late)
      const ex = (i - 1) * 150, ey = 0, arc = Math.sin(Math.PI * go) * [64, -44, -44][i]
      putDot(i, START[i], NATIVE[i], inOut(part(t, 0.5 + late, 1.1 + late)), mix(ex, x, go), mix(ey, y, go) + arc, mix(1.35 * born, push, go) * press(hit), Math.min(1, born * 2), 0.7 + 0.6 * Math.sin(Math.PI * hit))
    })
  }`))

out('intro.html', page('VYORA intro, 4 s', 4, lockup, `${lockJs}
  // many voices in the dark gather into three, the pen answers them, the name is written
  const FIELD = ${JSON.stringify(FIELD)}
  const far = FIELD.map(([, , s]) => make('path', $('field'), { fill: GOLD, ...(s > 0.62 ? { filter: 'url(#soft)' } : {}) }))
  window.renderFrame = (t) => {
    const toLogo = inOut(part(t, 2.0, 2.65)), k = mix(2.3, SK, toLogo), at = place(mix(0, SX, toLogo), mix(0, SY, toLogo), k)
    write(inOut(part(t, 1.2, 1.5)), inOut(part(t, 1.36, 1.95)))
    FIELD.forEach(([x, y, s, n, late, goal], i) => {
      const on = outCubic(part(t, 0.05 + late, 0.55 + late)), g = inCubic(part(t, 0.75 + late * 0.35, 1.45 + late * 0.35)), [gx, gy] = at(DOTS[goal]), drift = t * (18 + 46 * s)
      far[i].setAttribute('d', shape(n, NATIVE[goal], g, mix(x, gx, g), mix(y - drift, gy, g), Math.max(0.001, mix(s, 0.5, g) * on)))
      far[i].setAttribute('opacity', t >= 1.75 ? 0 : on * mix(s > 0.62 ? 0.4 : 0.35 + s, 1, g) * (1 - part(g, 0.97, 1)))
    })
    DOTS.forEach((c, i) => { const grow = outCubic(part(t, 1.2 + i * 0.1, 1.72 + i * 0.1)), [x, y] = at(c), hit = part(t, 1.6 + i * 0.12, 1.95 + i * 0.12); putDot(i, NATIVE[i], NATIVE[i], 0, x, y, k * Math.max(0.001, grow) * press(hit), Math.min(1, grow * 2), 0.8 + 0.8 * Math.sin(Math.PI * hit)) })
    reveal(inOut(part(t, 2.25, 3.0))); $('yora').setAttribute('opacity', t < 2.2 ? 0 : 1)
    aDot(outCubic(part(t, 2.85, 3.15)))
    tagline(outCubic(part(t, 3.0, 3.45)) * 0.86, 14 * (1 - outCubic(part(t, 3.0, 3.45))))
  }`))

out('outro.html', page('VYORA outro, 3 s', 3, lockup, `${lockJs}
  // the name is taken away, the three voices become an ellipsis: the story continues below
  window.renderFrame = (t) => {
    const on = outCubic(part(t, 0.02, 0.4)), go = inOut(part(t, 1.12, 1.72)), off = inOut(part(t, 0.95, 1.45)), at = place(SX, SY, SK)
    write(1 - inOut(part(t, 1.2, 1.42)), 1 - inOut(part(t, 0.98, 1.34)))
    $('ink').setAttribute('opacity', t >= 1.42 ? 0 : on)
    reveal(1 - off); $('yora').setAttribute('opacity', t >= 1.45 ? 0 : on); aDot(Math.max(0.0001, 1 - inCubic(part(t, 0.95, 1.2)))); $('adot').setAttribute('opacity', t >= 1.2 ? 0 : on)
    tagline(0.86 * on * (1 - part(t, 0.85, 1.1)), 0)
    DOTS.forEach((c, i) => {
      const [x, y] = at(c), beat = part(t, 1.72 + i * 0.14, 2.08 + i * 0.14), fall = inCubic(part(t, 2.3 + i * 0.09, 2.68 + i * 0.09)), ex = (i - 1) * 150
      putDot(i, NATIVE[i], NATIVE[i], 0, mix(x, ex, go), mix(y, 0, go) + Math.sin(Math.PI * go) * (i - 1) * -50 - 34 * Math.sin(Math.PI * beat) + 1120 * fall, mix(SK, 1.35, go), on, 0.7 + 1.1 * Math.sin(Math.PI * beat))
    })
  }`))
