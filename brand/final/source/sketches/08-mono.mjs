// Monogram and secondary logo.
import * as G from '../geometry.mjs'
import { sheet } from './lib.mjs'
const { P, place, GLYPH, WORD, WORD_S } = G, D = GLYPH.D[0], A = GLYPH.A[0], S = GLYPH.S[0]
const slab = (w, h) => `M0 0H${w}V${h}H0Z`, j = (w) => w.letters.map((l) => l.d).join('')
const inWidth = (word, x, w, y) => place(j(word), x, y, w / word.width)
// DA: the A is cut where the bowl of the D stands, along an offset of the bowl
const bowl = (o) => P.union(G.disc(82, 80, 80 + o), `M0 ${-o}H82V${160 + o}H0Z`)
const da = (dx, o) => P.union(D, P.subtract(place(A, dx), bowl(o)))
const half = G.halfTurn(D, 162)
const m = {
  'm1 DA, word spacing': [D + place(A, 153), 297, 160],
  'm2 DA, A cut by the bowl': [da(118, 9), 262, 160],
  'm3 tighter': [da(104, 9), 248, 160],
  'm4 stacked 9:16': [D + place(A, 9, 178), 162, 338],
  's1 slab, D': [P.subtract(slab(180, 320), place(D, 33, 106, .7)), 180, 320],
  's2 slab, D + name': [P.subtract(slab(180, 320), P.union(place(D, 25, 70, .82), inWidth(WORD_S, 25, 131, 252))), 180, 320],
  's3 slab, D stands on the name': [P.subtract(slab(180, 320), P.union(place(D, 18, 112, .889), inWidth(WORD_S, 18, 144, 278))), 180, 320],
  's4 slab, D low, light to the floor': [P.subtract(slab(180, 320), place(D, 18, 320 - 160 * .889, .889)), 180, 320],
}
await sheet('08-mono.png', Object.entries(m).map(([label, [d, w, h]]) => ({ label, d, box: [0, 0, w, h] })), { small: [48, 32, 24], h: 520 })
const init = (k) => { const d = place(D, 0, 0, k), rest = WORD.letters.slice(1), from = rest[0].x, x = 162 * k - 9; return [d + rest.map((l) => place(l.d, x - from)).join(''), x + WORD.width - from, 160 * k] }
const [a, aw, ah] = init(1.55), [b, bw, bh] = init(1.3)
await sheet('08-initial.png', [{ label: 'initial 1.55', d: a, box: [0, -3, aw, ah + 6] }, { label: 'initial 1.3', d: b, box: [0, -3, bw, bh + 6] }], { cols: 1, w: 1400, h: 340 })
