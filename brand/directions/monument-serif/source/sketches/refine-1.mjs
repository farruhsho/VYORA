// First refinement of sketch 10 (blade). Cap 160, top edge y=0.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pathops } from '../../../../tools/pathops.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), P = await pathops()
const save = (name, ...ds) => fs.writeFileSync(path.join(here, name + '.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-20 -20 208 200">\n${ds.map((d) => `  <path fill="#14110F" d="${d}"/>`).join('\n')}\n</svg>\n`)
// a: cleaned up, arcs share one curvature
const outer = (W, tl, tr) => `M0 0L${W} 0C${W - 36} 22 ${tr + 18} 92 ${tr} 160L${tl} 160C${tl - 18} 92 36 22 0 0Z`
save('r1-a-clean', P.subtract(outer(168, 85, 91), 'M78 -4C84 40 88 84 89 132C97 84 112 36 134 -4Z'))
// b: counter runs through the tip: two separate blades
save('r1-b-split', P.subtract(outer(168, 85, 91), 'M78 -4C84 46 88 100 88 170L91 170C95 100 108 44 136 -4Z'))
// c: straight inner edge, only the outside is concave
save('r1-c-straight', P.subtract(outer(168, 85, 91), 'M74 -4L90 130L136 -4Z'))
// d: narrow, 9:16 overall
save('r1-d-tall', P.transform(P.subtract(outer(168, 85, 91), 'M78 -4C84 40 88 84 89 132C97 84 112 36 134 -4Z'), [0.62, 0, 0, 1, 30, 0]))
// e: the right blade is a true hairline
save('r1-e-hairline', P.subtract(outer(168, 85, 91), 'M78 -4C84 40 88 84 89.5 146C96 90 112 40 148 -4Z'))
// f: spur on the inside of the thick stroke, like a bracketed serif
save('r1-f-serif', P.subtract(outer(168, 85, 91), 'M92 -4L92 0C82 8 79 20 81 38C84 70 88 100 89 136C96 100 106 64 120 34C126 20 128 8 124 0L124 -4Z'))
// g: wider flare with sharper beaks, deeper concavity
save('r1-g-deep', P.subtract('M0 0L168 0C120 12 98 90 90 160L86 160C78 90 48 12 0 0Z', 'M72 -4C82 40 87 84 88.5 138C94 84 108 34 134 -4Z'))
// h: asymmetrical tip under the hairline: the blade leans like a chisel
save('r1-h-chisel', P.subtract('M0 0L168 0C134 22 112 92 100 160L92 160C70 92 36 22 0 0Z', 'M84 -4C90 40 95 84 97 130C103 84 116 36 138 -4Z'))
