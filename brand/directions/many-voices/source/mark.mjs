// The VYORA "many voices" sign and letters. One construction: every logo file is built from the shapes exported here.
import fs from 'node:fs'
import { pathops } from '../../../tools/pathops.mjs'
import { line, curve, rhomb, circle, poly } from './pen.mjs'
export const P = await pathops()

/* ---------- symbol, 240 unit grid, y down ---------- */
export const NIB = [48, -36] // the pen: 60 wide, held on the 3-4-5 slope, never turned
export const HEAD = [[26, 18], [98, 18]] // headline
export const STEM = [[64, 18], [68, 112], [90, 202], [134, 222]] // the pressed stroke
export const DOTS = [[164, 163], [189, 103], [215, 40.5]] // 5-12-13 slope, 65 and 67 apart, so all gaps measure 12 to 13
export const RO = 24 // round dot
export const A = [25.5, 34] // rhombic dot, half diagonals 3 : 4
const q = ([x, y], a, b) => `${x + a} ${y + b}`
export const brush = (c) => `M${q(c, 20, -40)}C${q(c, 28, -14)} ${q(c, 28, 8)} ${q(c, 16, 19)}C${q(c, 5, 29)} ${q(c, -11, 29)} ${q(c, -19, 18)}C${q(c, -28, 5)} ${q(c, -18, -12)} ${q(c, 20, -40)}Z`
export const stroke = P.union(line(HEAD[0], HEAD[1], NIB), ...curve(STEM, NIB))
export const dots = [circle(DOTS[0], RO), rhomb(DOTS[1], ...A), brush(DOTS[2])]

/* ---------- letters, cap height 100, baseline y = 0: Lato Bold outlines, then cut by the same pen ---------- */
const lato = Object.fromEntries(JSON.parse(fs.readFileSync(new URL('./lato-bold-vyora.json', import.meta.url), 'utf8')).glyphs.map((g) => [g.id.slice(-1), P.transform(g.d, [1, 0, 0, 1, -g.x, 0])]))
export const move = (d, x, y = 0, k = 1) => P.transform(d, [k, 0, 0, k, x, y])
const turn = (d, w) => P.transform(d, [-1, 0, 0, -1, w, -100])
const beak = (x, right, h = 11) => poly([x, -100 + h], [x + (h * 4) / 3, -100], [right, -100], [right - (h * 4) / 3, -100 + h]) // the headline, on a letter
const above = ([x, y]) => poly([x, y], [x - 40, y + 30], [x - 40, y - 40], [x, y - 40]) // pen cut on a rising arm: what falls away
const below = ([x, y]) => poly([x, y], [x + 40, y - 30], [x + 40, y + 20], [x, y + 20]) // pen cut on a foot
// V: rising arm thinned to 10.5, top and foot cut by the pen, headline on the pressed arm
const counter = (d, apex, l, r) => P.subtract(P.union(d, poly([l + 2.5, -97], [r - 2.5, -97], [apex[0], apex[1] + 6])), poly(apex, [l, -104], [r, -104])) // fill the old counter, cut the new one
export const V = P.union(P.subtract(counter(lato.V, [52.4, -15.5], 18.3, 88.17), above([6.67, -100]), above([97.856, -100]), below([40.664, 0])), beak(-8, 27))
// A: the same V turned through 180 degrees; the rhombic dot replaces the crossbar
export const LAMBDA = turn(V, 97.856)
export const ADOT = rhomb([45, -23], 10.5, 14) // centred between the legs
export const Y = P.union(P.subtract(counter(lato.Y, [48.1, -48.5], 17.66, 81.1), above([8.17, -100]), above([90.94, -100])), beak(-6.5, 28))
// O: outer contour from Lato; counter redrawn as an ellipse leaning 22 degrees, the stress a held pen gives
const ell = (cx, cy, rx, ry, deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return P.transform(circle([0, 0], 1), [rx * c, rx * s, -ry * s, ry * c, cx, cy]) }
export const O = P.subtract(P.union(lato.O, ell(55.32, -50, 40, 40, 0)), ell(55.32, -50, 29.5, 40, -22))
// R: Lato stem and bowl; the leg is the symbol's pressed stroke
const pen = [16, -12]
export const R_ = P.union(P.subtract(lato.R, poly([29.323, -39.073], [53, -39.073], [58.4, -42.9], [120, -42.9], [120, 20], [29.323, 20]), above([12.67, -100])), ...curve([[47, -49], [53, -33], [64, -13], [88, -6]], pen), beak(-2, 30))
// VYORA: the rising arm of V runs into the headline of Y (both lie on one pen line), so the two letters are tied
export const XS = [0, 89.69, 187, 307, 412]
export const WORD = P.union(...[V, Y, O, R_, LAMBDA].map((d, i) => move(d, XS[i])))
export const WORD_DOT = move(ADOT, XS[4])
export const WORD_BOX = [-8, -101.107, 517.9, 102.214] // x, y, width, height
export const VY = P.union(V, move(Y, XS[1]))
