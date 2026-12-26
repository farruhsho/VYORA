/**
 * The text of a script file: .docx, .txt or .md. Everything happens in the browser and nothing is sent anywhere. A .docx is
 * a zip archive with the document as XML inside, so a small reader is enough and no library is needed.
 */

export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_XML_BYTES = 5 * 1024 * 1024;
/** Far more than a script of 100 scenes has. */
export const MAX_TEXT_CHARS = 200_000;

export type ScriptFileProblem =
  | 'TOO_BIG'
  | 'TOO_LONG'
  | 'OLD_WORD'
  | 'PDF'
  | 'PROTECTED'
  | 'BROKEN'
  | 'NOT_A_SCRIPT'
  | 'EMPTY'
  | 'OLD_BROWSER';

export class ScriptFileError extends Error {
  constructor(readonly problem: ScriptFileProblem) {
    super(problem);
    this.name = 'ScriptFileError';
  }
}

// ---- the archive ------------------------------------------------------------------------------------------

const END_OF_DIRECTORY = 0x06054b50;
const DIRECTORY_ENTRY = 0x02014b50;
const LOCAL_HEADER = 0x04034b50;
const STORED = 0;
const DEFLATED = 8;

/** The bytes of `word/document.xml`, found through the list of files at the end of the archive. */
async function documentXml(bytes: Uint8Array): Promise<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  // A comment of up to 64 KB can stand behind the list.
  const last = Math.max(0, end - 0xffff);
  while (end >= last && view.getUint32(end, true) !== END_OF_DIRECTORY) end -= 1;
  if (end < last || end < 0) throw new ScriptFileError('BROKEN');

  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    if (view.getUint32(at, true) !== DIRECTORY_ENTRY) throw new ScriptFileError('BROKEN');
    const nameLength = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    // Word on the web calls it `document2.xml`.
    if (!/^word\/document\d*\.xml$/i.test(name)) {
      at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
      continue;
    }
    if ((view.getUint16(at + 8, true) & 1) === 1) throw new ScriptFileError('PROTECTED');
    if (view.getUint32(at + 24, true) > MAX_XML_BYTES) throw new ScriptFileError('TOO_LONG');
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const header = view.getUint32(at + 42, true);
    if (view.getUint32(header, true) !== LOCAL_HEADER) throw new ScriptFileError('BROKEN');
    const start = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
    if (start + size > bytes.length) throw new ScriptFileError('BROKEN');
    const packed = bytes.slice(start, start + size);
    if (method === STORED) return packed;
    if (method === DEFLATED) return inflate(packed);
    throw new ScriptFileError('BROKEN');
  }
  throw new ScriptFileError('NOT_A_SCRIPT');
}

/** Counts while it unpacks: the size that the archive names can be wrong. */
async function inflate(packed: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new ScriptFileError('OLD_BROWSER');
  const { readable, writable } = new DecompressionStream('deflate-raw');
  const writer = writable.getWriter();
  // The reader gets the same error, so it is handled once, below.
  const written = writer.write(packed).then(() => writer.close());
  written.catch(() => {});
  const reader = readable.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_XML_BYTES) {
      void reader.cancel().catch(() => {});
      throw new ScriptFileError('TOO_LONG');
    }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

// ---- the document -----------------------------------------------------------------------------------------

/** Settings, deleted text, pictures, and the second copy that Word keeps for old programs. */
const SKIPPED = new Set([
  'pPr',
  'rPr',
  'del',
  'moveFrom',
  'Fallback',
  'drawing',
  'pict',
  'object',
  'instrText',
]);

const isOn = (run: Element, name: string): boolean => {
  const mark = [...run.children]
    .find((child) => child.localName === 'rPr')
    ?.getElementsByTagNameNS('*', name)[0];
  return mark !== undefined && !/^(?:0|false|off)$/.test(mark.getAttributeNS(mark.namespaceURI, 'val') ?? '');
};

/** The words of one paragraph. A line break inside it stays one. */
function wordsOf(parent: Element): string {
  let out = '';
  for (const child of parent.children) {
    if (SKIPPED.has(child.localName)) continue;
    if (child.localName === 't') out += child.textContent ?? '';
    else if (child.localName === 'tab') out += '\t';
    else if (child.localName === 'br' || child.localName === 'cr') out += '\n';
    else if (child.localName === 'noBreakHyphen') out += '-';
    else {
      const words = wordsOf(child);
      out += child.localName === 'r' && isOn(child, 'caps') ? words.toUpperCase() : words;
    }
  }
  return out;
}

const childrenOf = (parent: Element, name: string): Element[] =>
  [...parent.children].flatMap((child) =>
    child.localName === name
      ? [child]
      : /^(?:sdt|sdtContent|ins|customXml)$/.test(child.localName)
        ? childrenOf(child, name)
        : [],
  );

/** A row of a table: «Действие» and its text become «Действие: text», as a scene card is written. */
function linesOfRow(row: Element): string[] {
  const cells = childrenOf(row, 'tc')
    .map((cell) => linesOf(cell).filter((line) => line.trim() !== ''))
    .filter((lines) => lines.length > 0);
  const flat = cells.map((lines) => lines.map((line) => line.trim()).join(' '));
  if (cells.length === 0) return [];
  if (cells.length === 1) return cells[0]!;
  const [name = ''] = flat;
  if (cells.length > 2 || /^(?:сцена|шот|кадр|scene|shot)\s*№?\s*\d/iu.test(name)) return [flat.join(' | ')];
  if (/^\d{1,3}[.)]?$/.test(name)) return [`${name.replace(/[.)]$/, '')}. ${flat[1]!}`];
  if (cells[0]!.length > 1 || name.length > 40) return cells.flat();
  const [first = '', ...rest] = cells[1]!;
  return [`${name.replace(/\s*:$/, '')}: ${first.trim()}`, ...rest];
}

function linesOf(parent: Element): string[] {
  return [...parent.children].flatMap((child) => {
    if (SKIPPED.has(child.localName)) return [];
    if (child.localName === 'p') return wordsOf(child).split('\n');
    if (child.localName === 'tbl') return [...childrenOf(child, 'tr').flatMap(linesOfRow), ''];
    return linesOf(child);
  });
}

/** The text of a .docx, one paragraph in one line. */
export async function textOfDocx(bytes: Uint8Array): Promise<string> {
  let xml: string;
  try {
    xml = new TextDecoder().decode(await documentXml(bytes));
  } catch (caught) {
    // Reading behind the end of a cut file, or data that cannot be unpacked.
    throw caught instanceof ScriptFileError ? caught : new ScriptFileError('BROKEN');
  }
  // Word writes no DOCTYPE; one could blow a small file up to gigabytes.
  if (/<!DOCTYPE/i.test(xml)) throw new ScriptFileError('BROKEN');
  const document = new DOMParser().parseFromString(xml, 'application/xml');
  const body = document.getElementsByTagNameNS('*', 'body')[0];
  if (!body || document.getElementsByTagName('parsererror').length > 0) throw new ScriptFileError('BROKEN');
  return linesOf(body).join('\n');
}

// ---- any file ---------------------------------------------------------------------------------------------

/** UTF-8, or what Windows Notepad of the past wrote. */
function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1251').decode(bytes);
  }
}

const startsWith = (bytes: Uint8Array, start: readonly number[]) =>
  start.every((byte, at) => bytes[at] === byte);
const isControl = (letter: string) => letter < ' ' && !'\t\n\v\f\r'.includes(letter);

/** The text of a file that a person chose. Throws a `ScriptFileError` that says what to do instead. */
export async function readScriptFile(file: File): Promise<string> {
  if (file.size > MAX_FILE_BYTES) throw new ScriptFileError('TOO_BIG');
  const bytes = await bytesOf(file);
  let text: string;
  if (startsWith(bytes, [0x50, 0x4b])) text = await textOfDocx(bytes);
  // The container of the old .doc, and of a new file with a password.
  else if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0]))
    throw new ScriptFileError(/\.docx$/i.test(file.name) ? 'PROTECTED' : 'OLD_WORD');
  else if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) throw new ScriptFileError('PDF');
  else {
    text = decodeText(bytes);
    if (/^\s*(?:\{\\rtf|<)/.test(text)) throw new ScriptFileError('OLD_WORD');
    if ([...text.slice(0, 4000)].some(isControl)) throw new ScriptFileError('NOT_A_SCRIPT');
  }
  if (text.trim() === '') throw new ScriptFileError('EMPTY');
  if (text.length > MAX_TEXT_CHARS) throw new ScriptFileError('TOO_LONG');
  return text;
}

function bytesOf(file: File): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new ScriptFileError('BROKEN'));
    reader.readAsArrayBuffer(file);
  });
}
