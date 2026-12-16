// Quick look at the current geometry.
import * as G from '../geometry.mjs'
import { sheet } from './lib.mjs'
import path from 'node:path'
const j = (p) => p.map(([, d]) => d).join('')
console.log('at', G.AT.join(' '), 'width', G.W, G.W_S, (G.W / 160).toFixed(2), 'line at A1', G.line(G.AT[1] + 60), 'line at last A', G.line(G.AT[7] + 66))
const out = process.argv[2]
await sheet(path.join(out, 'check-word.png'), [['cut', j(G.wordCut), G.W], ['whole', j(G.wordWhole), G.W], ['small', j(G.wordSmall), G.W_S]].map(([name, d, w]) => ({ name, d, box: [-4, -4, w + 8, 168] })), { cols: 1, cell: [1700, 420], big: 1600, sizes: [320, 240, 200, 160, 120, 96, 72], by: 'width' })
await sheet(path.join(out, 'check-symbol.png'), [['D', G.D], ['D small wordmark', G.D_S], ['symbol small', G.SYMBOL_S]].map(([name, d]) => ({ name, d, box: [-6, -6, 166, 172] })), { cols: 3, cell: [620, 660], big: 500, sizes: [64, 48, 32, 24, 16] })
