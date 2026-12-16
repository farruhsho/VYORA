// Round 1: nine ways to open a D. Cap height 160u, y down, cap line 0, baseline 160.
// node brand/directions/dastovia-page/source/sketches/sketches-1.mjs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { pathops } from '../../../../tools/pathops.mjs'
const here = path.dirname(fileURLToPath(import.meta.url)), P = await pathops()
const save = (name, d, pad = 0) => { const [a, b, c, e] = P.bounds(d); fs.writeFileSync(path.join(here, name + '.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${a - pad} ${b - pad} ${c - a + 2 * pad} ${e - b + 2 * pad}"><path fill="#100E0C" d="${d}"/></svg>\n`) }
const BLOCK = 'M0 0L72 0C126 0 158 32 158 80C158 128 126 160 72 160L0 160L0 157.5C10 148 14 120 14 80C14 40 10 12 0 2.5Z'

// 01 half-lens: the counter is the right half of the lens in the O
save('01-half-lens', P.subtract(BLOCK, 'M58 9A90 90 0 0 1 58 151Z'))
// 02 curtain: light falls from a point at the top and widens to the floor, along the arc of the A
save('02-parted-curtain', P.subtract(BLOCK, 'M56 9C58 62 74 112 116 141C100 148 78 151 56 151Z'))
// 03 lifted page: the bowl hangs from the top of the stem and its free corner passes under the foot
save('03-lifted-page', P.union('M0 0L64 0C58 12 56 40 56 80C56 112 57 126 60 138L10 138C13 126 14 110 14 80C14 40 10 12 0 2.5Z',
  'M50 0L74 0C128 0 160 32 160 80C160 130 122 160 62 160L-14 160C40 154 108 150 108 80C108 34 88 10 50 9Z'))
// 04 door ajar: a slit of light beside the stem that spreads on the floor
save('04-door-ajar', P.subtract(BLOCK, 'M62 14L74 14L74 112L112 170L50 170L62 112Z'))
// 05 leaves: pages fanning from the foot of the spine
save('05-leaves', P.subtract(BLOCK, 'M54 146C56 90 56 50 52 12C92 14 100 50 98 78C96 110 78 134 54 146Z', 'M60 151C96 140 116 116 118 80C119 52 108 28 84 10C124 24 134 52 132 80C130 120 100 148 60 151Z'))
// 06 iwan: a pointed doorway, 9:16, open to the floor
save('06-iwan', P.subtract(BLOCK, 'M44 170L44 78C44 52 60 34 79 18C98 34 114 52 114 78L114 170Z'))
// 07 swung door: the stem is a door leaf seen in perspective, the bowl is the light around it
save('07-swung-door', P.union('M0 -14L54 10L54 150L0 174Z', 'M66 0C124 0 158 32 158 80C158 128 124 160 66 160L66 151C96 142 108 116 108 80C108 44 96 18 66 9Z'))
// 08 drawn curtain: heavy cloth gathered to the left, thin frame of light to the right
save('08-drawn-curtain', P.subtract('M0 0L78 0C130 0 160 32 160 80C160 128 130 160 78 160L0 160L0 157.5C10 148 14 120 14 80C14 40 10 12 0 2.5Z',
  'M101 12C90 58 72 96 45 114C52 128 62 144 78 151C122 150 145 124 145 80C145 44 130 20 101 12Z'))
// 09 blade: the stem is the heavy stroke of the Monument V, the bowl its stroke of light
save('09-blade', P.subtract('M0 0L76 0C130 0 160 32 160 80C160 128 130 160 76 160L0 160L0 157.5C10 148 14 120 14 80C14 40 10 12 0 2.5Z',
  'M94 9C88 60 72 112 46 150C56 151 66 151 76 151C112 151 132 124 132 80C132 40 118 14 94 9Z'))
// 10 turning leaf: the page has just left the spine; the cut enters from above
save('10-turning-leaf', P.subtract('M0 0L78 0C130 0 160 32 160 80C160 128 130 160 78 160L0 160L0 157.5C10 148 14 120 14 80C14 40 10 12 0 2.5Z',
  'M60 -2C56 40 55 100 56 150C84 146 112 122 112 78C112 46 98 18 74 -2Z'))
