// Round 2: ideas 09, 10, 02 and 03 refined and crossed. Same grid as round 1.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pathops } from '../../../../tools/pathops.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), P = await pathops()
const save = (name, d) => { const [a, b, c, e] = P.bounds(d); fs.writeFileSync(path.join(here, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${a} ${b} ${c - a} ${e - b}"><path fill="#100E0C" d="${d}"/></svg>\n`) }
const bow = (w, r = 76) => `L${r} 0C${r + (w - r) * .62} 0 ${w} 33 ${w} 80C${w} 127 ${r + (w - r) * .62} 160 ${r} 160`
const block = (w, r) => `M0 0${bow(w, r)}L0 160L0 157.5C10 148 14 120 14 80C14 40 10 12 0 2.5Z`
const B = block(164, 78)
// a: 09 cleaned: straight-ish page edge, bowl swells at three o'clock
save('r2-a-blade', P.subtract(B, 'M96 9C91 62 74 112 48 151L76 151C116 151 140 122 140 80C140 42 124 15 96 9Z'))
// b: the page edge is the long arc of the V, turned: the cloth is drawn aside
save('r2-b-arc', P.subtract(B, 'M104 10C78 28 57 88 50 151L76 151C118 151 142 122 142 80C142 46 128 20 104 10Z'))
// c: like b, the cut enters from above
save('r2-c-arc-open-top', P.subtract(B, 'M88 -4C72 34 55 94 50 151L76 151C118 151 142 122 142 80C142 40 126 12 100 -4Z'))
// d: like a, the cut enters from above, as in the V
save('r2-d-blade-open-top', P.subtract(B, 'M80 -4C82 54 72 112 48 151L76 151C116 151 140 122 140 80C140 38 124 12 94 -4Z'))
// e: open at the floor: light comes out under the door
save('r2-e-open-floor', P.subtract(B, 'M98 9C92 62 70 118 34 164L66 164C82 153 96 150 108 142C130 127 140 106 140 80C140 42 124 15 98 9Z'))
// f: page corner sweeps under the foot
save('r2-f-corner', P.subtract(P.union(B, 'M0 160L80 160L80 140L0 157.5Z'), 'M96 9C92 62 80 106 58 138L-4 138L-4 158C50 152 140 146 140 78C140 42 124 15 96 9Z'))
// g: 02 with the flare of the A
save('r2-g-flare', P.subtract(block(160, 76), 'M54 9C62 70 82 116 124 137C112 147 96 151 76 151L54 151Z'))
// h: 10 with a heavy page and a waisted spine
save('r2-h-leaf-open', P.subtract(B, 'M58 -4C54 30 52 60 52 80C52 106 53 130 56 151C92 148 116 122 116 80C116 46 100 16 74 -4Z'))
// i: S-curve: the page lifts in the middle and lies flat at the spine
save('r2-i-lifting', P.subtract(B, 'M100 10C98 62 52 88 46 151L76 151C116 151 141 122 141 80C141 44 126 18 100 10Z'))
// j: page edge continues down as a beak past the bowl: two strokes crossing
save('r2-j-two-strokes', P.union('M0 0L98 0C94 64 78 118 44 157.5L44 160L0 160L0 157.5C10 148 14 120 14 80C14 40 10 12 0 2.5Z', P.subtract('M84 0C134 2 164 34 164 80C164 128 132 160 78 160L30 160L30 151L76 151C116 151 140 122 140 80C140 42 122 14 84 9Z', 'M0 0L0 1L1 1Z')))
