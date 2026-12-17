import { describe, expect, it } from 'vitest';
import { qrMatrix, qrPath } from './qr';

const rows = (matrix: boolean[][]) => matrix.map((row) => row.map((cell) => (cell ? '#' : '.')).join(''));
const FINDER = ['#######', '#.....#', '#.###.#', '#.###.#', '#.###.#', '#.....#', '#######'];

describe('qrMatrix', () => {
  it('has the size of the smallest version that holds the text', () => {
    expect(qrMatrix('A')).toHaveLength(21);
    // 14 bytes fill version 1-M, the 15th needs the next one.
    expect(qrMatrix('x'.repeat(14))).toHaveLength(21);
    expect(qrMatrix('x'.repeat(15))).toHaveLength(25);
    expect(qrMatrix('x'.repeat(122))).toHaveLength(45);
  });
  it('has the three finder patterns and the timing lines that a scanner looks for', () => {
    const code = rows(qrMatrix('otpauth://totp/viewer@example.com?secret=JBSWY3DPEHPK3PXP'));
    const size = code.length;
    const corner = (x: number, y: number) => code.slice(y, y + 7).map((row) => row.slice(x, x + 7));
    expect(corner(0, 0)).toEqual(FINDER);
    expect(corner(size - 7, 0)).toEqual(FINDER);
    expect(corner(0, size - 7)).toEqual(FINDER);
    expect(code[6]!.slice(8, size - 8)).toMatch(/^(#\.)+#$/);
  });
  it('writes one of the eight valid format words for level M, twice', () => {
    const code = qrMatrix('second factor');
    const size = code.length;
    const bit = (x: number, y: number) => (code[y]![x] ? '1' : '0');
    const beside = [
      ...[0, 1, 2, 3, 4, 5, 7, 8].map((x) => bit(x, 8)),
      ...[7, 5, 4, 3, 2, 1, 0].map((y) => bit(8, y)),
    ].join('');
    const split = [
      ...[1, 2, 3, 4, 5, 6, 7].map((i) => bit(8, size - i)),
      ...[8, 7, 6, 5, 4, 3, 2, 1].map((i) => bit(size - i, 8)),
    ].join('');
    expect(split).toBe(beside);
    // ISO/IEC 18004, table C.1, level M.
    expect([
      '101010000010010',
      '101000100100101',
      '101111001111100',
      '101101101001011',
      '100010111111001',
      '100000011001110',
      '100111110010111',
      '100101010100000',
    ]).toContain(beside);
  });
  it('refuses a text that is too long instead of cutting it', () => {
    expect(() => qrMatrix('x'.repeat(413))).toThrow(RangeError);
  });
  it('becomes one path with a run of modules per step', () => {
    expect(
      qrPath([
        [true, true, false, true],
        [false, false, false, false],
      ]),
    ).toBe('M0 0h2v1h-2zM3 0h1v1h-1z');
  });
});
