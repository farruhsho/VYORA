// Second refinement: same silhouette, different weight of the hairline, depth of the cut, tip and beaks.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url))
const save = (name, d) => fs.writeFileSync(path.join(here, name + '.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-14 -20 200 200">\n  <path fill="#14110F" d="${d}"/>\n</svg>\n`)
/** W width, t half tip, b beak end, [x, dx, y] cut: left lip, apex, right lip; bow of the two lips */
const V = ({ t = 3, b = 2.5, l = 82, r = 146, ax = 88.5, ay = 146, l1 = [86, 44], l2 = [88, 96], r1 = [96, 92], r2 = [112, 42], o1 = [34, 20], o2 = [66, 88] }) =>
  `M0 0L${l} 0C${l1} ${l2} ${ax} ${ay}C${r1} ${r2} ${r} 0L172 0L172 ${b}C${172 - o1[0]} ${o1[1]} ${172 - o2[0]} ${o2[1]} ${86 + t} 160L${86 - t} 160C${o2} ${o1} 0 ${b}Z`.replace(/,/g, ' ')
save('r2-a-as-drawn', V({}))
save('r2-b-longer-cut', V({ ay: 151, t: 2.5, r: 148, r1: [95, 96], r2: [113, 44] }))
save('r2-c-open', V({ l: 76, r: 148, l1: [82, 46], l2: [87, 98], r2: [114, 42] }))
save('r2-d-heavy-hairline', V({ l: 80, r: 140, ay: 138, r1: [94, 88], r2: [106, 42], t: 4, b: 4 }))
save('r2-e-round-shoulder', V({ o1: [42, 14], o2: [72, 84], r1: [95, 88], r2: [108, 36], r: 146 }))
save('r2-f-favicon', V({ l: 74, r: 130, ax: 87, ay: 122, l1: [80, 40], l2: [85, 84], r1: [92, 80], r2: [102, 40], t: 7, b: 10, o1: [30, 24], o2: [62, 92] }))
save('r2-g-slope', V({ l: 82, r: 152, l1: [86, 44], r2: [118, 40], r1: [97, 90], o1: [38, 16], o2: [69, 86] }))
save('r2-h-favicon-2', V({ l: 70, r: 130, ax: 87, ay: 116, l1: [77, 40], l2: [84, 80], r1: [92, 76], r2: [104, 40], t: 8, b: 14, o1: [28, 28], o2: [60, 94] }))
