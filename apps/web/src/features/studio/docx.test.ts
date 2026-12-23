import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { MAX_FILE_BYTES, MAX_XML_BYTES, readScriptFile, textOfDocx } from './docx';

const utf8 = (text: string) => new TextEncoder().encode(text);
const u16 = (value: number) => [value & 0xff, (value >> 8) & 0xff];
const u32 = (value: number) => [...u16(value & 0xffff), ...u16(value >>> 16)];

interface Entry {
  name: string;
  data: Uint8Array;
  stored?: boolean;
  flags?: number;
  /** The unpacked size that the archive names, when it lies. */
  claims?: number;
}
/** A zip archive written by hand. Checksums stay zero: the reader does not use them. */
function zip(entries: readonly Entry[], comment = ''): Uint8Array {
  const files: number[] = [];
  const directory: number[] = [];
  for (const { name, data, stored = false, flags = 0, claims } of entries) {
    const packed = stored ? data : new Uint8Array(deflateRawSync(data));
    const about = [
      ...u16(20),
      ...u16(flags),
      ...u16(stored ? 0 : 8),
      ...u32(0),
      ...u32(0),
      ...u32(packed.length),
      ...u32(claims ?? data.length),
      ...u16(name.length),
    ];
    directory.push(
      ...u32(0x02014b50),
      ...u16(20),
      ...about,
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u16(0),
      ...u32(0),
      ...u32(files.length),
      ...utf8(name),
    );
    // Word leaves extra bytes in the local header only.
    files.push(...u32(0x04034b50), ...about, ...u16(4), ...utf8(name), 1, 2, 3, 4);
    for (const byte of packed) files.push(byte);
  }
  return new Uint8Array([
    ...files,
    ...directory,
    ...u32(0x06054b50),
    ...u16(0),
    ...u16(0),
    ...u16(entries.length),
    ...u16(entries.length),
    ...u32(directory.length),
    ...u32(files.length),
    ...u16(comment.length),
    ...utf8(comment),
  ]);
}

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const p = (text: string) => `<w:p><w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;
const row = (...cells: string[]) =>
  `<w:tr>${cells.map((cell) => `<w:tc><w:tcPr/>${cell}</w:tc>`).join('')}</w:tr>`;
const documentXml = (body: string) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body}<w:sectPr/></w:body></w:document>`;
const word = (body: string, entry: Partial<Entry> = {}, comment?: string) =>
  zip(
    [
      { name: '[Content_Types].xml', data: utf8('<Types/>') },
      { name: 'word/document.xml', data: utf8(documentXml(body)), ...entry },
      { name: 'word/styles.xml', data: utf8('<styles/>') },
    ],
    comment,
  );

const fileOf = (bytes: Uint8Array | string, name = 'script.docx') =>
  new File([bytes as Uint8Array<ArrayBuffer>], name);
const problemOf = (file: File) =>
  readScriptFile(file).then(
    () => 'none',
    (caught: unknown) => (caught as { problem?: string }).problem,
  );

const SCENE = p('ИНТ. КРЫША — НОЧЬ') + p('Она подходит к краю.');

describe('a .docx', () => {
  it.each([
    ['deflated', {}],
    ['stored', { stored: true }],
    ['with the name that Word on the web uses', { name: 'word/document2.xml' }],
  ])('is read %s', async (_, entry) => {
    await expect(readScriptFile(fileOf(word(SCENE, entry)))).resolves.toBe(
      'ИНТ. КРЫША — НОЧЬ\nОна подходит к краю.',
    );
  });

  it('is found in front of a comment of the archive', async () => {
    await expect(textOfDocx(word(SCENE, {}, 'made by a scanner'))).resolves.toContain('КРЫША');
  });

  it('keeps line breaks and tabs, and leaves deleted text out', async () => {
    const body =
      '<w:p><w:pPr><w:tabs><w:tab w:val="left"/></w:tabs></w:pPr><w:r><w:t>Лена</w:t><w:tab/><w:t>ждёт.</w:t><w:br/><w:t>Долго.</w:t></w:r></w:p>' +
      '<w:p/>' +
      '<w:p><w:ins><w:r><w:rPr><w:caps/></w:rPr><w:t>кай</w:t></w:r></w:ins><w:del><w:r><w:delText>старое</w:delText></w:r></w:del><w:r><w:rPr><w:caps w:val="false"/></w:rPr><w:t>: Да &amp; нет</w:t></w:r></w:p>';
    await expect(textOfDocx(word(body))).resolves.toBe('Лена\tждёт.\nДолго.\n\nКАЙ: Да & нет');
  });

  it('keeps the rows of a scene card readable', async () => {
    const card = `<w:tbl><w:tblPr/>${[
      row(p('СЦЕНА 03'), p('0:10–0:15'), p('5 с')),
      row(p('Место и свет'), p('кабина; лампа мигает')),
      row(p('Действие:'), p('кабина падает')),
      row(p('Промпт'), p('A lift falls.') + p('He holds on.')),
      row(p('1'), p('Просто строка')),
      row(p('Одна ячейка')),
      row(p(''), p('Без имени')),
    ].join('')}</w:tbl>`;
    await expect(textOfDocx(word(card + p('После')))).resolves.toBe(
      [
        'СЦЕНА 03 | 0:10–0:15 | 5 с',
        'Место и свет: кабина; лампа мигает',
        'Действие: кабина падает',
        'Промпт: A lift falls.',
        'He holds on.',
        '1. Просто строка',
        'Одна ячейка',
        'Без имени',
        '',
        'После',
      ].join('\n'),
    );
  });

  it.each([
    ['cut in two', word(SCENE).slice(0, 200), 'BROKEN'],
    [
      'with packed data that cannot be unpacked',
      word(SCENE, { stored: true, flags: 0 }).map((byte, at) => (at > 60 && at < 110 ? 0xff : byte)),
      'BROKEN',
    ],
    ['with a password inside', word(SCENE, { flags: 1 }), 'PROTECTED'],
    [
      'with a DOCTYPE',
      word('', { data: utf8(`<!DOCTYPE x [<!ENTITY a "b">]>${documentXml(SCENE)}`) }),
      'BROKEN',
    ],
    ['with broken XML', word('', { data: utf8('<w:document><w:body>') }), 'BROKEN'],
    ['without a word', word('<w:p/>'), 'EMPTY'],
    [
      'that is another kind of archive',
      zip([{ name: 'xl/workbook.xml', data: utf8('<x/>') }]),
      'NOT_A_SCRIPT',
    ],
    ['that names too much text', word(SCENE, { claims: MAX_XML_BYTES + 1 }), 'TOO_LONG'],
  ])('is refused %s', async (_, bytes, problem) => {
    expect(await problemOf(fileOf(bytes))).toBe(problem);
  });

  it('is refused when it unpacks to more than it says', async () => {
    const bomb = word('', { data: utf8(' '.repeat(MAX_XML_BYTES + 10)), claims: 10 });
    expect(bomb.length).toBeLessThan(100_000);
    expect(await problemOf(fileOf(bomb))).toBe('TOO_LONG');
  });
});

describe('other files', () => {
  it('reads text in UTF-8, UTF-16 and the old Windows encoding', async () => {
    await expect(readScriptFile(fileOf('\uFEFFИНТ. КРЫША', 'a.txt'))).resolves.toBe('ИНТ. КРЫША');
    await expect(
      readScriptFile(fileOf(new Uint8Array([0xff, 0xfe, 0x18, 0x04, 0x1d, 0x04]), 'a.txt')),
    ).resolves.toBe('ИН');
    await expect(readScriptFile(fileOf(new Uint8Array([0xc8, 0xcd, 0xd2, 0x2e]), 'a.txt'))).resolves.toBe(
      'ИНТ.',
    );
  });

  it.each([
    ['a .doc', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1]), 'old.doc', 'OLD_WORD'],
    ['a .docx with a password', new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1]), 'new.docx', 'PROTECTED'],
    ['a .rtf', '{\\rtf1 text}', 'a.rtf', 'OLD_WORD'],
    ['a .pdf', '%PDF-1.7', 'a.pdf', 'PDF'],
    ['a picture', new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74]), 'a.jpg', 'NOT_A_SCRIPT'],
    ['an empty file', '  \n', 'a.txt', 'EMPTY'],
    ['a very long text', 'а'.repeat(200_001), 'a.txt', 'TOO_LONG'],
  ])('refuses %s with a reason', async (_, content, name, problem) => {
    expect(await problemOf(fileOf(content, name))).toBe(problem);
  });

  it('refuses a big file before it is read', async () => {
    const big = fileOf('x');
    Object.defineProperty(big, 'size', { value: MAX_FILE_BYTES + 1 });
    expect(await problemOf(big)).toBe('TOO_BIG');
  });
});
