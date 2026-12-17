import { crc32, deflateRawSync } from 'node:zlib';

interface Entry {
  path: string;
  crc: number;
  compressed: number;
  size: number;
  offset: number;
}

/** Bit 11: names are UTF-8. Method 8: deflate. */
const FLAGS = 0x0800;
const METHOD = 8;

/**
 * Streams a ZIP archive of small files, one at a time in memory. Enough for a personal data export: without ZIP64 the
 * archive and each file must stay below 4 GB and 65,535 entries, which is checked.
 */
export async function* zip(
  files: AsyncIterable<{ path: string; content: string | Buffer }>,
  at: Date,
): AsyncGenerator<Buffer> {
  const entries: Entry[] = [];
  const [time, date] = dosTime(at);
  let offset = 0;
  for await (const { path, content } of files) {
    const data = Buffer.from(content);
    const body = deflateRawSync(data);
    const name = Buffer.from(path, 'utf8');
    const entry: Entry = { path, crc: crc32(data), compressed: body.length, size: data.length, offset };
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    writeCommon(header, 6, entry, time, date, name.length);
    entries.push(entry);
    offset += header.length + name.length + body.length;
    if (offset > 0xffffffff || entries.length > 0xffff) throw new Error('The archive is too large');
    yield Buffer.concat([header, name, body]);
  }
  const start = offset;
  for (const entry of entries) {
    const name = Buffer.from(entry.path, 'utf8');
    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(20, 6);
    writeCommon(header, 8, entry, time, date, name.length);
    header.writeUInt32LE(entry.offset, 42);
    offset += header.length + name.length;
    yield Buffer.concat([header, name]);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(offset - start, 12);
  end.writeUInt32LE(start, 16);
  yield end;
}

function writeCommon(
  header: Buffer,
  at: number,
  entry: Entry,
  time: number,
  date: number,
  nameLength: number,
): void {
  header.writeUInt16LE(FLAGS, at);
  header.writeUInt16LE(METHOD, at + 2);
  header.writeUInt16LE(time, at + 4);
  header.writeUInt16LE(date, at + 6);
  header.writeUInt32LE(entry.crc, at + 8);
  header.writeUInt32LE(entry.compressed, at + 12);
  header.writeUInt32LE(entry.size, at + 16);
  header.writeUInt16LE(nameLength, at + 20);
}

const dosTime = (at: Date): [time: number, date: number] => [
  (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1),
  ((at.getUTCFullYear() - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
];
