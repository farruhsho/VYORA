// Writes the three self-contained films in ../motion from the same construction as the logo. Run from the repo root:
//   node brand/directions/open-aperture/source/motion.mjs
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { word } from './letters.mjs'
import { lamp } from './temperature.mjs'
import { OPENING_HEIGHT, num, place } from './mark.mjs'
const here = (p) => fileURLToPath(new URL(p, import.meta.url))
const geometry = fs.readFileSync(here('./mark.mjs'), 'utf8').replace(/^export /gm, '')
const W = word(5.6)
// every letter is two parts, left of its cut and right of it
const parts = W.parts.map((p) => { const z = place(p.d, p.x, 0).split('Z').filter(Boolean).map((d) => d + 'Z'); return p.char === 'R' ? [z[0] + z[1], z[2]] : z })
const glyphs = JSON.parse(fs.readFileSync(here('./line.json'), 'utf8')).glyphs, b = glyphs.map((g) => g.bounds).filter(Boolean)
const abs = (d) => { let x = 0, y = 0; return d.replace(/([A-Z])([^A-Z]*)/g, (_, c, a) => { const n = (a.match(/-?[\d.]+/g) ?? []).map(Number); if (c === 'H') { x = n[0]; return `L${x} ${y}` } if (c === 'V') { y = n[0]; return `L${x} ${y}` } if (n.length) [x, y] = n.slice(-2); return c + a }) }
const ls = 0.2, mid = (b[0][0] + b.at(-1)[2]) / 2, line = glyphs.filter((g) => g.d).map((g) => place(abs(g.d), -mid * ls, 0, ls)).join('')
const heat = Object.fromEntries(Array.from({ length: 23 }, (_, i) => 1000 + i * 100).map((T) => [T, lamp(T)]))

const page = (title, duration, about, script) => `<!doctype html>
<meta charset="utf-8">
<title>${title}</title>
<!-- ${about}
     Built by source/motion.mjs. renderFrame(t) alone decides what is visible at t: no CSS animation, timers or randomness. -->
<style>
  html, body { height: 100%; margin: 0; background: #0A0C10 }
  #bg { position: fixed; inset: 0; background: #0A0C10 }
  svg { position: fixed; inset: 0; width: 100%; height: 100% }
</style>
<div id="bg" data-bg></div>
<svg viewBox="0 0 1080 1920">
  <defs>
    <radialGradient id="inside" gradientUnits="userSpaceOnUse"><stop offset="0"/><stop offset=".14"/><stop offset=".5"/><stop offset="1"/></radialGradient>
    <radialGradient id="air" gradientUnits="userSpaceOnUse"><stop offset="0"/><stop offset=".3"/><stop offset=".5"/><stop offset=".72"/><stop offset=".94"/></radialGradient>
    <radialGradient id="spark"><stop offset="0" stop-color="#FFE9D2"/><stop offset=".03" stop-color="#FFDDB4"/><stop offset=".08" stop-color="#FFBF7A" stop-opacity=".7"/><stop offset=".18" stop-color="#FFB260" stop-opacity=".3"/><stop offset=".4" stop-color="#FFA241" stop-opacity=".09"/><stop offset=".7" stop-color="#FFA241" stop-opacity=".02"/><stop offset="1" stop-color="#FFA241" stop-opacity="0"/></radialGradient>
    <filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="16"/></filter>
    <filter id="noise" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".8" numOctaves="2" seed="7"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 .9  0 0 0 0 .8  .5 .5 0 0 -.38"/></filter>
    <clipPath id="band"><rect x="-200" y="-101.4" width="1000" height="102.8"/></clipPath>
  </defs>
  <path id="beam" fill="url(#air)" filter="url(#soft)"/>
  <path id="light" fill="url(#inside)"/>
  <g id="dust" fill="#FFEFE5"></g>
  <path id="lens"/>
  <circle id="point" fill="url(#spark)"/>
  <rect id="grain" data-bg width="1080" height="1920" filter="url(#noise)" opacity="0"/>
  <g id="name" clip-path="url(#band)">
${parts.map((p, i) => p.map((d, k) => `    <path id="p${i}${k}" d="${d}"/>`).join('\n')).join('\n')}
  </g>
  <path id="line" d="${line}" fill="#FFEFE5"/>
</svg>
<script>
${geometry}
  // ---- shared by the three films
  window.duration = ${duration}
  const $ = (id) => document.getElementById(id)
  const part = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)))
  const bezier = (x1, y1, x2, y2) => (x) => { // CSS cubic-bezier
    if (x <= 0 || x >= 1) return Math.min(1, Math.max(0, x))
    const f = (a, b, s) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3
    let lo = 0, hi = 1; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; f(x1, x2, m) < x ? (lo = m) : (hi = m) }
    return f(y1, y2, lo) }
  const cinematic = bezier(0.16, 1, 0.3, 1), glide = bezier(0.65, 0, 0.2, 1), leave = bezier(0.6, 0, 0.9, 0.4)
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const mix = (a, b, k) => { const [x, y] = [rgb(a), rgb(b)]; return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, '0')).join('') }
  // a tungsten filament: colour by temperature, dark when cold
  const HEAT = ${JSON.stringify(heat)}
  const glow = (T) => { const t = Math.min(3200, Math.max(1000, T)), a = Math.floor(t / 100) * 100, b = Math.min(3200, a + 100); return mix('#0A0C10', mix(HEAT[a], HEAT[b], (t - a) / 100), Math.min(1, ((t - 1000) / 1300) ** 0.7)) }
  // final layout: the vertical lockup, name 684 px wide
  const S = 1.2, BASE = 1162, WORD = { x: 540 - ${num(W.centreO)} * S, y: BASE }, R1 = ${num((2.2 * 100) / OPENING_HEIGHT)} * S, LENS = { cx: 540, cy: BASE - 150 * S - R1, R: R1 }
  const STEEL = '#2F3542', INK = '#0A0C10', DAY = '#FFEFE5'
  const SLOPE = [${num(Math.sin(Math.atan(0.33519)))}, ${num(Math.cos(Math.atan(0.33519)))}]
  // the cuts at an opening state: v, r1, r2 from 0 (shut) to 1
  const cuts = (v, r1, r2) => [[-4 * v, 4 * v, 0], [9 - r1, 9 + r1, START], [13.5 - r2 / 2, 13.5 + r2 / 2, START]].filter((c) => c[1] - c[0] > 0.004)
  const set = (el, o) => { for (const k in o) el.setAttribute(k, o[k]) }

  /** draws lens, light and air. o: cx cy R, v r1 r2, T temperature, depth 0 flat..1 shaded light, air 0..1, body lens colour, dust 0..1, t */
  function drawLens({ cx, cy, R, v, r1, r2, T, depth = 0, air = 0, body = STEEL, dust = 0, t = 0, reach = 1 }) {
    const c = cuts(v, r1, r2), F = [cx, cy + R * (1 - FOCUS)], hot = glow(T), deep = mix(hot, HEAT[2400], 0.55 * depth), far = mix(mix(hot, HEAT[1900], 0.6 * depth), INK, 0.62 * depth), near = mix(hot, DAY, 0.75 * depth)
    set($('lens'), { d: c.length ? lens(cx, cy, R, c) : \`M\${cx - R} \${cy}A\${R} \${R} 0 1 1 \${cx + R} \${cy}A\${R} \${R} 0 1 1 \${cx - R} \${cy}Z\`, fill: body })
    set($('light'), { d: c.length ? light(cx, cy, R, c, 0.3) : 'M0 0' })
    set($('inside'), { cx: F[0], cy: F[1], r: 1.82 * R * reach })
    ;[near, hot, mix(deep, INK, 0.16 * depth), far].forEach((col, i) => set($('inside').children[i], { 'stop-color': col }))
    if (reach < 1) set($('inside').children[3], { 'stop-color': INK })
    // light in the air above the lens
    const L = 3.4 * R, wedge = c.map(([a, b, s]) => { const p = (k, d) => [F[0] + Math.sin(rad(k * M)) * d, F[1] - Math.cos(rad(k * M)) * d].join(' '); return \`M\${p(a, s ? R : 0)}L\${p(a, L)}L\${p(b, L)}L\${p(b, s ? R : 0)}Z\` }).join('')
    set($('beam'), { d: wedge || 'M0 0', opacity: air })
    set($('air'), { cx: F[0], cy: F[1], r: L })
    ;[0.85, 0.5, 0.2, 0.06, 0].forEach((o, i) => set($('air').children[i], { 'stop-color': hot, 'stop-opacity': o }))
    // dust in the beam, like a projector
    const g = $('dust'); if (!g.children.length) for (let i = 0; i < 46; i++) g.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'circle'))
    const h = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s) }
    ;[...g.children].forEach((el, i) => { const d = (0.25 + 1.4 * ((h(i) + t * (0.02 + 0.05 * h(i + 99))) % 1)) * R, a = rad(4 * M * v * (1.8 * h(i + 41) - 0.9 + 0.06 * Math.sin(t * 1.3 + i)))
      set(el, { cx: F[0] + Math.sin(a) * d, cy: F[1] - Math.cos(a) * d, r: (0.9 + 2.6 * h(i + 7) ** 2) * R / 1142, opacity: dust * (0.25 + 0.75 * h(i + 13)) * (0.6 + 0.4 * Math.sin(t * 2 + i * 2.4)) }) })
    return F
  }
  /** the name: both parts of each letter slide along the cut into place. k(i) = 0 hidden .. 1 in place, for letter i */
  function drawName(k, colour = DAY) {
    $('name').setAttribute('transform', \`translate(\${WORD.x} \${WORD.y}) scale(\${S})\`)
    for (let i = 0; i < 5; i++) { const q = (1 - k(i)) * 112; [-1, 1].forEach((s, j) => set($(\`p\${i}\${j}\`), { transform: \`translate(\${s * q * SLOPE[0]} \${s * q * SLOPE[1]})\`, fill: colour, visibility: q > 111.9 ? 'hidden' : 'visible' })) }
  }
  const fromO = (i) => Math.abs(i - 2) // 0 for the O, 1 for Y and R, 2 for V and A
  const drawLine = (o) => set($('line'), { transform: \`translate(540 \${BASE + 84})\`, opacity: o })
  const drawPoint = (F, r, o) => set($('point'), { cx: F[0], cy: F[1], r: Math.max(1, r * (0.35 + 0.65 * o)), opacity: o ** 0.7 })
  const drawGrain = (o) => set($('grain'), { opacity: 0.07 * o }) // breaks up banding in the dark glow, like film stock
  // ---- this film
${script}
  // opened in a normal browser the film loops; motion.mjs draws its own frames
  if (!navigator.webdriver) requestAnimationFrame(function loop(ms) { renderFrame((ms / 1000) % (duration + 0.6)); requestAnimationFrame(loop) })
</script>
`
const films = {
  'logo': ['VYORA animated logo', 2.5, 'Animated logo. The lamp warms up, the lens opens to 9:16, the two rays follow, the name slides in from the O outwards.', `
  window.renderFrame = (t) => {
    const warm = 1000 + 2200 * glide(part(t, 0.05, 1.0)), slit = 0.035 * cinematic(part(t, 0.1, 0.45))
    const v = slit + (1 - slit) * cinematic(part(t, 0.42, 1.45))
    const F = drawLens({ ...LENS, v, r1: cinematic(part(t, 0.78, 1.6)), r2: cinematic(part(t, 0.94, 1.75)), T: warm, depth: 1 - glide(part(t, 0.7, 1.6)),
      air: 0.75 * part(t, 0.15, 0.6) * (1 - glide(part(t, 0.95, 1.9))), body: mix(INK, STEEL, glide(part(t, 0.4, 1.2))), reach: 0.15 + 0.85 * cinematic(part(t, 0.1, 0.6)), t })
    drawPoint(F, 260, part(t, 0.02, 0.2) * (1 - part(t, 0.35, 0.8)))
    drawName((i) => cinematic(part(t, 0.95 + 0.09 * fromO(i), 1.75 + 0.09 * fromO(i))))
    drawLine(0)
    drawGrain(part(t, 0.1, 0.3) * (1 - part(t, 1.5, 1.9)))
  }`],
  'intro': ['VYORA intro', 4, 'Intro. Full screen, the opening runs from the bottom centre to the two top corners of the phone: the same 9:16 angle as in the logo. The camera pulls back and the opening turns out to be the mark.', `
  const NEAR = { R: 1920 / ${num(OPENING_HEIGHT)} } // at this size the opening is exactly the screen
  window.renderFrame = (t) => {
    const pull = glide(part(t, 1.45, 2.7)), push = leave(part(t, 3.55, 4)), out = 1 - part(t, 3.62, 3.97)
    const R = Math.exp(Math.log(NEAR.R) + (Math.log(LENS.R) - Math.log(NEAR.R)) * pull)
    const fy = 1920 + (LENS.cy + LENS.R * 0.8 - 1920) * ((NEAR.R - R) / (NEAR.R - LENS.R))
    const slit = 0.014 * cinematic(part(t, 0.15, 0.6)), v = slit + (1 - slit) * glide(part(t, 0.45, 1.5))
    const F = drawLens({ cx: 540, cy: fy - 0.8 * R, R, v, r1: glide(part(t, 0.85, 1.75)), r2: glide(part(t, 1.0, 1.9)), T: 1000 + 2200 * glide(part(t, 0.1, 1.25)),
      depth: 1 - glide(part(t, 1.7, 2.6)), air: 0.55 * part(t, 1.5, 1.9) * (1 - glide(part(t, 1.9, 2.8))), body: mix(INK, STEEL, 0.28 * part(t, 0.5, 1.3) + 0.72 * glide(part(t, 1.4, 2.4))),
      dust: part(t, 0.5, 1.1) * (1 - part(t, 1.9, 2.4)), reach: 0.1 + 0.9 * cinematic(part(t, 0.15, 0.95)), t })
    drawPoint(F, 620, part(t, 0.05, 0.3) * (1 - part(t, 0.7, 1.3)))
    drawName((i) => cinematic(part(t, 2.15 + 0.09 * fromO(i), 2.92 + 0.09 * fromO(i))))
    drawLine(0.92 * glide(part(t, 2.7, 3.15)))
    drawGrain(part(t, 0.1, 0.4) * (1 - part(t, 2.2, 2.8)))
    const z = 1 + 0.16 * push
    document.querySelector('svg').style.cssText = \`transform: scale(\${z}); transform-origin: 50% 48%; opacity: \${out}\`
  }`],
  'outro': ['VYORA outro', 3, 'Outro. The lens closes: the rays, then the opening, then the point of light. The filament cools from 3200 K to nothing.', `
  window.renderFrame = (t) => {
    const enter = glide(part(t, 0, 0.35)), shut = glide(part(t, 1.62, 2.28)), cool = leave(part(t, 1.75, 2.75))
    const v = 1 - 0.965 * shut - 0.035 * part(t, 2.5, 2.62)
    const F = drawLens({ ...LENS, v, r1: 1 - glide(part(t, 1.45, 1.95)), r2: 1 - glide(part(t, 1.35, 1.8)), T: 3200 - 2200 * cool, depth: 0.9 * glide(part(t, 1.5, 2.2)),
      air: 0.5 * glide(part(t, 1.45, 1.9)) * (1 - part(t, 2.0, 2.45)), body: mix(STEEL, INK, glide(part(t, 1.6, 2.4))), reach: 1 - 0.97 * glide(part(t, 2.15, 2.58)), t })
    drawPoint(F, 260, part(t, 1.95, 2.25) * (1 - part(t, 2.55, 2.85)))
    drawName((i) => 1 - leave(part(t, 1.45 + 0.07 * (2 - fromO(i)), 1.9 + 0.07 * (2 - fromO(i)))))
    drawLine(0.92 * (1 - part(t, 1.25, 1.55)))
    drawGrain(part(t, 1.6, 1.9) * (1 - part(t, 2.7, 2.9)))
    document.querySelector('svg').style.opacity = enter
  }`],
}
for (const [file, [title, duration, about, script]] of Object.entries(films)) { fs.writeFileSync(here(`../motion/${file}.html`), page(title, duration, about, script)); console.log(`motion/${file}.html`) }
