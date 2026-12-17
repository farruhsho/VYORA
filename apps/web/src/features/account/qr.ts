/**
 * QR code of a short text (ISO/IEC 18004), byte mode, error correction level M, versions 1 to 15. Drawn here because the
 * content is the secret of the second factor: it must not go to a picture service or into another library.
 */

/** Per version: error correction words per block, then the blocks as [count, data words]. */
const BLOCKS: readonly (readonly [ec: number, ...groups: (readonly [count: number, words: number])[]])[] = [
  [10, [1, 16]],
  [16, [1, 28]],
  [26, [1, 44]],
  [18, [2, 32]],
  [24, [2, 43]],
  [16, [4, 27]],
  [18, [4, 31]],
  [22, [2, 38], [2, 39]],
  [22, [3, 36], [2, 37]],
  [26, [4, 43], [1, 44]],
  [30, [1, 50], [4, 51]],
  [22, [6, 36], [2, 37]],
  [22, [8, 37], [1, 38]],
  [24, [4, 40], [5, 41]],
  [24, [5, 41], [5, 42]],
];

// ---- arithmetic in GF(256) ----

const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let i = 0, x = 1; i < 255; i += 1) {
  EXP[i] = x;
  EXP[i + 255] = x;
  LOG[x] = i;
  x = (x << 1) ^ (x & 0x80 ? 0x11d : 0);
}
const multiply = (a: number, b: number): number => (a && b ? EXP[LOG[a]! + LOG[b]!]! : 0);

function generator(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = [...poly, 0];
    poly.forEach((value, index) => (next[index + 1]! ^= multiply(value, EXP[i]!)));
    poly = next;
  }
  return poly;
}

function errorWords(data: readonly number[], count: number): number[] {
  const divisor = generator(count);
  const rest = [...data, ...Array<number>(count).fill(0)];
  for (let i = 0; i < data.length; i += 1) {
    const factor = rest[i]!;
    if (factor) divisor.forEach((value, index) => (rest[i + index]! ^= multiply(value, factor)));
  }
  return rest.slice(data.length);
}

// ---- content ----

function codewords(bytes: Uint8Array): { version: number; words: number[] } {
  for (let version = 1; version <= BLOCKS.length; version += 1) {
    const [ec, ...groups] = BLOCKS[version - 1]!;
    const capacity = groups.reduce((sum, [count, words]) => sum + count * words, 0);
    const lengthBits = version < 10 ? 8 : 16;
    if (4 + lengthBits + bytes.length * 8 > capacity * 8) continue;

    const bits: number[] = [];
    const push = (value: number, size: number) => {
      for (let bit = size - 1; bit >= 0; bit -= 1) bits.push((value >>> bit) & 1);
    };
    push(0b0100, 4);
    push(bytes.length, lengthBits);
    for (const byte of bytes) push(byte, 8);
    push(0, Math.min(4, capacity * 8 - bits.length));
    push(0, (8 - (bits.length % 8)) % 8);
    const data: number[] = [];
    for (let i = 0; i < bits.length; i += 8) {
      data.push(bits.slice(i, i + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
    }
    for (let pad = 0xec; data.length < capacity; pad ^= 0xec ^ 0x11) data.push(pad);

    // The words of all blocks are mixed, so that one scratch never destroys a whole block.
    const blocks: number[][] = [];
    let at = 0;
    for (const [count, words] of groups) {
      for (let i = 0; i < count; i += 1) blocks.push(data.slice(at, (at += words)));
    }
    const checks = blocks.map((block) => errorWords(block, ec));
    const mixed: number[] = [];
    for (const set of [blocks, checks]) {
      const longest = Math.max(...set.map((block) => block.length));
      for (let i = 0; i < longest; i += 1) {
        for (const block of set) if (i < block.length) mixed.push(block[i]!);
      }
    }
    return { version, words: mixed };
  }
  throw new RangeError('The text is too long for this QR code');
}

// ---- drawing ----

type Cell = boolean | null;

const MASKS: readonly ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

function alignmentCentres(version: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const last = version * 4 + 10;
  const step = Math.ceil((last - 6) / (count - 1) / 2) * 2;
  return [6, ...Array.from({ length: count - 1 }, (_, index) => last - (count - 2 - index) * step)];
}

/** Remainder of a polynomial division over GF(2), for the format and version information. */
function checkBits(value: number, divisor: number, size: number): number {
  const top = 31 - Math.clz32(divisor);
  let rest = value << size;
  for (let bit = 31; bit >= top; bit -= 1) if ((rest >>> bit) & 1) rest ^= divisor << (bit - top);
  return rest;
}

function frame(version: number): { cells: Cell[][]; reserved: boolean[][]; size: number } {
  const size = version * 4 + 17;
  const cells: Cell[][] = Array.from({ length: size }, () => Array<Cell>(size).fill(null));
  const put = (x: number, y: number, dark: boolean) => {
    if (x >= 0 && y >= 0 && x < size && y < size) cells[y]![x] = dark;
  };
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ] as const) {
    for (let dy = -4; dy <= 4; dy += 1) {
      for (let dx = -4; dx <= 4; dx += 1) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        put(cx + dx, cy + dy, ring !== 2 && ring !== 4);
      }
    }
  }
  const centres = alignmentCentres(version);
  const lastCentre = centres.at(-1);
  for (const cy of centres) {
    for (const cx of centres) {
      const onFinder = (cx === 6 && (cy === 6 || cy === lastCentre)) || (cx === lastCentre && cy === 6);
      if (onFinder) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) put(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
  }
  for (let i = 8; i < size - 8; i += 1) {
    put(i, 6, i % 2 === 0);
    put(6, i, i % 2 === 0);
  }
  if (version >= 7) {
    const bits = (version << 12) | checkBits(version, 0x1f25, 12);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((bits >>> i) & 1) === 1;
      const [a, b] = [size - 11 + (i % 3), Math.floor(i / 3)];
      put(a, b, dark);
      put(b, a, dark);
    }
  }
  // Keeps the place of the format information, which depends on the mask.
  const reserved = cells.map((row) => row.map((cell) => cell !== null));
  for (let i = 0; i < 9; i += 1) {
    reserved[8]![i] = true;
    reserved[i]![8] = true;
    if (i < 8) {
      reserved[8]![size - 1 - i] = true;
      reserved[size - 1 - i]![8] = true;
    }
  }
  return { cells, reserved, size };
}

function drawFormat(grid: boolean[][], mask: number): void {
  const size = grid.length;
  // Level M is 00, so the five bits are the mask alone.
  const bits = ((mask << 10) | checkBits(mask, 0x537, 10)) ^ 0x5412;
  const bit = (i: number) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i < 6; i += 1) grid[i]![8] = bit(i);
  grid[7]![8] = bit(6);
  grid[8]![8] = bit(7);
  grid[8]![7] = bit(8);
  for (let i = 9; i < 15; i += 1) grid[8]![14 - i] = bit(i);
  for (let i = 0; i < 8; i += 1) grid[8]![size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i += 1) grid[size - 15 + i]![8] = bit(i);
  grid[size - 8]![8] = true;
}

/** Points for patterns that make scanning harder. The mask with the fewest points is taken. */
function penalty(grid: readonly (readonly boolean[])[]): number {
  const size = grid.length;
  const lines = [...grid, ...grid.map((_, x) => grid.map((row) => row[x]!))];
  let points = 0;
  let dark = 0;
  for (const line of lines) {
    const text = line.map((cell) => (cell ? '1' : '0')).join('');
    for (const [run] of text.matchAll(/0{5,}|1{5,}/g)) points += run.length - 2;
    for (const pattern of ['10111010000', '00001011101']) {
      for (let at = text.indexOf(pattern); at >= 0; at = text.indexOf(pattern, at + 1)) points += 40;
    }
  }
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const cell = grid[y]![x]!;
      if (cell) dark += 1;
      const isSquare =
        x > 0 &&
        y > 0 &&
        cell === grid[y]![x - 1] &&
        cell === grid[y - 1]![x] &&
        cell === grid[y - 1]![x - 1];
      if (isSquare) points += 3;
    }
  }
  return points + Math.floor(Math.abs((dark * 20) / (size * size) - 10)) * 10;
}

/** Rows of modules, `true` is dark. The quiet zone around it belongs to the drawing. */
export function qrMatrix(text: string): boolean[][] {
  const { version, words } = codewords(new TextEncoder().encode(text));
  const { cells, reserved, size } = frame(version);

  const order: [x: number, y: number][] = [];
  for (let right = size - 1; right >= 1; right -= 2) {
    // The column of the timing pattern is skipped.
    if (right === 6) right = 5;
    const upward = ((right + 1) & 2) === 0;
    for (let i = 0; i < size; i += 1) {
      const y = upward ? size - 1 - i : i;
      for (const x of [right, right - 1]) if (!reserved[y]![x]) order.push([x, y]);
    }
  }
  const bitAt = (index: number) => (((words[index >>> 3] ?? 0) >>> (7 - (index & 7))) & 1) === 1;

  let best: { grid: boolean[][]; points: number } | undefined;
  MASKS.forEach((mask, number) => {
    const grid = cells.map((row) => row.map((cell) => cell === true));
    order.forEach(([x, y], index) => (grid[y]![x] = bitAt(index) !== mask(x, y)));
    drawFormat(grid, number);
    const points = penalty(grid);
    if (!best || points < best.points) best = { grid, points };
  });
  return best!.grid;
}

/** One path for all dark modules. */
export const qrPath = (matrix: readonly (readonly boolean[])[]): string =>
  matrix
    .flatMap((row, y) =>
      [
        ...row
          .map((cell) => (cell ? '1' : '0'))
          .join('')
          .matchAll(/1+/g),
      ].map(({ index, 0: run }) => `M${index} ${y}h${run.length}v1h-${run.length}z`),
    )
    .join('');
