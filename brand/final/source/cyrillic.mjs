// ДАСТОВИЯ: the Cyrillic companion, drawn from the parts of the Latin name. А, Т and О are the same letters; С comes from the O and the ends of the S,
// В, И and Я from the I and the cut of the D; the feet of Д are the arms of the T turned over.
import { GLYPH, P, place } from './geometry.mjs'
const mirror = (d, w) => P.transform(d, [-1, 0, 0, 1, w, 0])
const I = GLYPH.I[0]
const De = P.subtract('M48 0L136 0L136 2.5C129 12 127 40 127 80C127 104 128 124 130 140L152 140L152 188C144 169 134 160 114 160L40 160C18 160 8 169 0 188L0 140L10 140C33 110 53 62 56 16C56 9 54 5 48 2.5Z', 'M87 13C85 58 87 104 90 140L27 140C54 106 75 60 87 13Z')
const Es = 'M136 8C121 1 103 -3 84 -3C36 -3 0 33 0 80C0 127 36 163 84 163C103 163 121 159 136 152L136 108C126 134 111 149 92 149C63 149 45 119 45 80C45 41 63 11 92 11C111 11 126 26 136 52Z'
const Ve = P.subtract('M0 0L74 0C100 0 116 15 116 38C116 56 105 69 86 74C112 79 128 94 128 117C128 144 108 160 78 160L0 160L0 157.5C9 148 12 120 12 80C12 40 9 12 0 2.5Z', 'M51 11L51 69C67 67 76 56 76 39.5C76 23 67 13 51 11ZM51 82L51 149C74 147 86 135 86 115.5C86 96 74 84 51 82Z')
const Ii = P.union(P.union(I, place(I, 90)), 'M46 124L106 10L106 36L46 150Z')
const R = P.subtract('M0 0L72 0C98 0 114 17 114 42C114 62 102 77 80 83C92 113 114 143 142 157.5L142 160L94 160C77 140 65 114 57 88L50 88C50 124 53 148 62 157.5L62 160L0 160L0 157.5C9 148 12 120 12 80C12 40 9 12 0 2.5Z', 'M50 11L50 78C67 76 75 62 75 44C75 26 67 13 50 11Z')
const Ya = mirror(R, 142)
export const CYR = { Д: [De, 152], А: GLYPH.A, С: [Es, 136], Т: GLYPH.T, О: GLYPH.O, В: [Ve, 128], И: [Ii, 152], Я: [Ya, 142] }
export const CYR_GAPS = [11, -10, 14, 5, 14, 12, 10]
export const CYR_WORD = (() => { let x = 0; const letters = [...'ДАСТОВИЯ'].map((c, i) => { const [d, w] = CYR[c], at = x; x += w + (CYR_GAPS[i] ?? 0); return { id: ['De', 'A', 'Es', 'Te', 'O', 'Ve', 'I', 'Ya'][i], x: at, w, d: place(d, at) } }); return { letters, width: x } })()
