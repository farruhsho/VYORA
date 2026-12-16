// Round 3: the open-floor D, tuned in the company of A and S. Left: the letter alone. Same small previews as the wordmarks.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as G from '../geometry.mjs'
import { wordSheet } from './lib.mjs'
const here = path.dirname(fileURLToPath(import.meta.url))
// page edge given freely: from the springing point of the bowl down to the floor
const custom = (o, edge) => { const c = o.inner, y = (x, s) => c.y + s * Math.sqrt(c.r ** 2 - (x - c.x) ** 2), top = y(o.apex, -1), ty = Math.min(160, y(o.tip, 1))
  return `M0 0L81 0A80 80 0 0 1 161 80A80 80 0 0 1 81 160L${o.tip} 160L${o.tip} ${G.r3(ty)}A${c.r} ${c.r} 0 0 0 ${o.apex} ${G.r3(top)}${edge}L0 160L0 157.5C10 148 14 120 14 80C14 40 10 12 0 2.5Z` }
const base = { apex: 98, tip: 80, inner: { x: 54, y: 79, r: 83 } }
const v = {
  'a: first drawing': G.drawD(),
  'b: lighter, foot 34, flatter leaf': custom({ ...base, apex: 92, inner: { x: 53, y: 79.5, r: 81 } }, 'C90 60 72 112 36 160'),
  'c: straight fall': custom({ ...base, apex: 92, inner: { x: 55, y: 79.5, r: 80 } }, 'C80 62 62 112 42 160'),
  'd: drawn aside, concave': custom({ ...base, apex: 96, inner: { x: 55, y: 80, r: 80 } }, 'C70 40 54 92 50 160'),
  'e: the V cut, turned': custom({ ...base, apex: 88, inner: { x: 56, y: 80, r: 79 } }, 'C86 62 76 108 52 160'),
  'f: lifting, S-curve': custom({ ...base, apex: 94, inner: { x: 54, y: 79.5, r: 81 } }, 'C92 62 50 84 46 160'),
}
const items = Object.entries(v).map(([name, d]) => { const set = { ...G.SET, D: [d, 161] }, c = G.compose(set, [0, 10, 10, 0, 0, 0, 0], 'DAST'); return { name, d: c.parts.map((p) => p.d).join(''), box: [0, -3, c.width, 166] } })
await wordSheet(items, path.join(here, 'contact-sheet-4-d-in-context.png'), { W: 900 })
