// Writes the three self-contained animation sources in motion/ from geometry.mjs.
// Principle: "stone, then cut". Letters arrive as solid blocks; light opens them. The O is the door: its lens has the shape of the phone screen.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from './geometry.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(here, '../motion')
const tag = fs.readFileSync(path.join(here, '../svg/main-transparent-on-dark.svg'), 'utf8').match(/id="tagline" d="([^"]+)"/)[1]
const { nero, ivory } = G.INK

// The drawing functions are copied into the page as they are, so a film can never drift from the logo.
const lib = `
  const r3 = (v) => Math.round(v * 1000) / 1000 || 0, CAP = ${G.CAP}, V_W = ${G.V_W}, Y_W = ${G.Y_W}, R_W = ${G.R_W}, O_R = ${G.O_R}, LENS = ${JSON.stringify(G.LENS)}, AT = ${JSON.stringify(G.AT)}, MONO_SHIFT = ${G.MONO_SHIFT}
  ${G.drawV}
  const drawY = ${G.drawY}
  const circle = ${G.circle}
  ${G.lens}
  const drawO = ${G.drawO}
  const drawR = ${G.drawR}
  const $ = (id) => document.getElementById(id), set = (id, o) => { for (const k in o) $(id).setAttribute(k, o[k]) }
  const part = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)))
  const out = (x) => 1 - (1 - x) ** 4, inOut = (x) => (x < 0.5 ? 8 * x ** 4 : 1 - (-2 * x + 2) ** 4 / 2), mix = (a, b, x) => a + (b - a) * x
  const TURN = 'matrix(-1 0 0 -1 ' + V_W + ' ' + CAP + ')' // A = V after a half-turn
  // opened in a normal browser the film loops; motion.mjs draws its own frames
  const play = () => { if (!navigator.webdriver) requestAnimationFrame(function loop(ms) { renderFrame((ms / 1000) % (duration + 0.6)); requestAnimationFrame(loop) }) }`
const page = (title, body, script) => `<!doctype html>
<meta charset="utf-8">
<title>${title}</title>
<!-- Written by source/motion.mjs. renderFrame(t) alone decides what is visible at second t. -->
<style>html,body{height:100%;margin:0}#bg{position:fixed;inset:0;background:${nero}}svg{position:fixed;inset:0;width:100%;height:100%}</style>
<div id="bg" data-bg></div>
<svg viewBox="-540 -960 1080 1920" fill="${ivory}">
${body}
</svg>
<script>${lib}
${script}
  play()
</script>
`
const K = 1.135 // 900 px wide name in a 1080 px frame
const bar = `<path id="bar" d="${G.BAR}"/>`

/* 1. Logo, 2.5 s: one block, one cut, then the name. */
fs.writeFileSync(path.join(OUT, 'logo.html'), page('VYORA animated logo', `  <defs>
    <clipPath id="drop"><rect id="dropr" x="-10" y="-10" width="190" height="180"/></clipPath>
    ${['Y', 'O', 'R', 'A'].map((c) => `<clipPath id="c${c}"><rect x="${G.AT[c] - 12}" y="-4" width="${c === 'O' ? 190 : 182}" height="168"/></clipPath>`).join('\n    ')}
    <clipPath id="ca"><path d="${G.halfTurn(G.drawV({ open: 0 }), G.V_W)}"/></clipPath>
  </defs>
  <g id="name">
    <g id="v"><g clip-path="url(#drop)"><path id="V"/></g></g>
    ${['Y', 'O', 'R', 'A'].map((c) => `<g clip-path="url(#c${c})"><g id="g${c}">${c === 'A' ? `<path id="A"/><g clip-path="url(#ca)">${bar}</g>` : `<path id="${c}"/>`}</g></g>`).join('\n    ')}
    <path id="tag" d="${tag}"/>
  </g>`, `
  window.duration = 2.5
  const K = ${K}, X0 = -AT.width / 2, Y0 = -112
  window.renderFrame = (t) => {
    set('name', { transform: 'scale(' + K + ') translate(' + X0 + ' ' + Y0 + ')' })
    // the block is driven down like a chisel, then cut open, then takes its place
    set('dropr', { height: r3(180 * out(part(t, 0.08, 0.6))) })
    set('V', { d: drawV({ open: inOut(part(t, 0.48, 1.0)) }) })
    const go = inOut(part(t, 0.92, 1.5)), k = mix(3.3, 1, go)
    set('v', { transform: 'translate(' + r3(mix(AT.width / 2 - 85 * 3.3, 0, go)) + ' ' + r3(mix(80 - 80 * 3.3, 0, go)) + ') scale(' + r3(k) + ')' })
    ;['Y', 'O', 'R', 'A'].forEach((c, i) => {
      const a = 1.16 + i * 0.07, up = out(part(t, a, a + 0.5)), cut = inOut(part(t, a + 0.2, a + 0.72))
      const from = c === 'Y' || c === 'R' ? -1 : 1 // neighbours come from opposite sides: down, up, down, up
      set('g' + c, { transform: 'translate(' + AT[c] + ' ' + r3(172 * from * (1 - up)) + ')' })
      set(c, { d: c === 'Y' ? drawY(cut) : c === 'O' ? drawO(cut) : c === 'R' ? drawR(cut) : drawV({ open: cut }) })
    })
    set('A', { transform: TURN })
    set('bar', { transform: 'translate(' + r3(70 * (1 - out(part(t, 1.85, 2.1)))) + ' 0)' })
    set('tag', { opacity: r3(inOut(part(t, 1.8, 2.2))) })
  }`))

/* 2. Intro, 4 s: we start inside the lens, pull back until the name stands there, and leave through the same lens. */
fs.writeFileSync(path.join(OUT, 'intro.html'), page('VYORA intro', `  <defs><clipPath id="ca"><path d="${G.halfTurn(G.drawV({ open: 0 }), G.V_W)}"/></clipPath></defs>
  <g id="cam">
    <path id="V"/><path id="Y"/><path id="O"/><path id="R"/><g id="gA"><path id="A"/><g clip-path="url(#ca)">${bar}</g></g>
    <path id="tag" d="${tag}"/>
  </g>`, `
  window.duration = 4
  const K = ${K}, FAR = 21.2 // at this scale the four corners of the frame sit exactly on the lens
  window.renderFrame = (t) => {
    const back = (1 - Math.cos(Math.PI * part(t, 0.12, 2.0) ** 0.72)) / 2, into = part(t, 3.2, 3.95) ** 3
    const p = back * (1 - into), k = FAR * (K / FAR) ** p // equal steps of scale, like a lens zoom
    // the camera looks at the O first and at the whole name at the end
    const w = (k - FAR) / (K - FAR), cx = mix(AT.axis, AT.width / 2, w ** 6), cy = mix(80, 112, w ** 6)
    set('cam', { transform: 'scale(' + r3(k) + ') translate(' + r3(-cx) + ' ' + r3(-cy) + ')' })
    const cut = (a) => inOut(part(t, a, a + 0.7))
    set('O', { d: drawO(1), transform: 'translate(' + AT.O + ' 0)' })
    set('Y', { d: drawY(cut(1.3)), transform: 'translate(' + AT.Y + ' 0)' })
    set('R', { d: drawR(cut(1.3)), transform: 'translate(' + AT.R + ' 0)' })
    set('V', { d: drawV({ open: cut(1.5) }) })
    set('gA', { transform: 'translate(' + AT.A + ' 0)' })
    set('A', { d: drawV({ open: cut(1.5) }), transform: TURN })
    set('bar', { transform: 'translate(' + r3(70 * (1 - out(part(t, 2.0, 2.3)))) + ' 0)' })
    set('tag', { opacity: r3(inOut(part(t, 1.95, 2.45)) * (1 - part(t, 3.1, 3.3))) })
  }`))

/* 3. Outro, 3 s: first and last letter lock into the monogram, hold, turn to stone and part like a curtain for the next episode. */
const small = 0.36
fs.writeFileSync(path.join(OUT, 'outro.html'), page('VYORA outro', `  <defs><clipPath id="ca"><path d="${G.halfTurn(G.drawV({ open: 0 }), G.V_W)}"/></clipPath></defs>
  <g transform="scale(2.5) translate(${-G.MONO_W / 2} -100)"><g id="g1"><path id="V"/></g><g id="g2"><path id="A"/></g></g>
  <g id="sig" transform="translate(${-(G.AT.width * small) / 2} 230) scale(${small})">
    <path d="${G.V}"/><path transform="translate(${G.AT.Y} 0)" d="${G.Y}"/><path transform="translate(${G.AT.O} 0)" d="${G.O}"/><path transform="translate(${G.AT.R} 0)" d="${G.R}"/>
    <g transform="translate(${G.AT.A} 0)"><path transform="matrix(-1 0 0 -1 ${G.V_W} ${G.CAP})" d="${G.V}"/><g clip-path="url(#ca)">${bar.replace(' id="bar"', '')}</g></g>
  </g>`, `
  window.duration = 3
  window.renderFrame = (t) => {
    // V falls, its half-turn rises; they lock, hold, and leave the way they came
    const away = 560 * (1 - out(part(t, 0.05, 0.95))) + 560 * part(t, 2.2, 2.9) ** 3
    const cut = inOut(part(t, 0.45, 1.1)) - inOut(part(t, 1.95, 2.4))
    set('g1', { transform: 'translate(0 ' + r3(-away) + ')' })
    set('g2', { transform: 'translate(' + MONO_SHIFT + ' ' + r3(away) + ')' })
    set('V', { d: drawV({ open: cut }) })
    set('A', { d: drawV({ open: cut }), transform: TURN })
    set('sig', { opacity: r3(inOut(part(t, 1.0, 1.35)) * (1 - inOut(part(t, 1.95, 2.25)))) })
  }`))
console.log('motion/logo.html, intro.html, outro.html')
