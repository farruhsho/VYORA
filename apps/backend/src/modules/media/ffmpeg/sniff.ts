/**
 * The real type of a file from its first bytes. The name and the type that the browser sends are claims of the person
 * who uploads, so nothing relies on them.
 */
export type DetectedType =
  | 'video/mp4'
  | 'video/quicktime'
  | 'audio/mp4'
  | 'audio/wav'
  | 'audio/mpeg'
  | 'audio/aac'
  | 'audio/flac'
  | 'image/png'
  | 'image/jpeg'
  | 'image/webp'
  | 'image/avif'
  | 'application/pdf'
  | 'application/zip'
  | 'image/svg+xml'
  | 'text/plain'
  | 'unknown';

/** Enough for every signature below. */
export const SNIFF_BYTES = 4096;

const ascii = (head: Buffer, start: number, end: number) => head.toString('latin1', start, end);

export function detectType(head: Buffer): DetectedType {
  if (ascii(head, 0, 4) === 'RIFF') {
    const form = ascii(head, 8, 12);
    if (form === 'WAVE') return 'audio/wav';
    if (form === 'WEBP') return 'image/webp';
    return 'unknown';
  }
  if (ascii(head, 4, 8) === 'ftyp') return brandOf(head);
  // QuickTime files of old cameras start with another box.
  if (['moov', 'wide', 'mdat'].includes(ascii(head, 4, 8))) return 'video/quicktime';
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png';
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (ascii(head, 0, 4) === 'fLaC') return 'audio/flac';
  if (ascii(head, 0, 5) === '%PDF-') return 'application/pdf';
  if (ascii(head, 0, 2) === 'PK' && head[2] !== undefined && head[2] < 8) return 'application/zip';
  if (ascii(head, 0, 3) === 'ID3') return 'audio/mpeg';
  // Text in UTF-16. It looks like the start of an MP3 frame.
  if (head[0] === 0xff && head[1] === 0xfe) return 'text/plain';
  if (head[0] === 0xff && head[1] !== undefined) {
    if ((head[1] & 0xf6) === 0xf0) return 'audio/aac';
    if ((head[1] & 0xe0) === 0xe0 && (head[1] & 0x06) !== 0) return 'audio/mpeg';
  }
  return isText(head)
    ? /<svg[\s>]/i.test(ascii(head, 0, SNIFF_BYTES))
      ? 'image/svg+xml'
      : 'text/plain'
    : 'unknown';
}

function brandOf(head: Buffer): DetectedType {
  const brand = ascii(head, 8, 12);
  if (brand === 'avif' || brand === 'avis') return 'image/avif';
  if (brand === 'qt  ') return 'video/quicktime';
  if (brand === 'M4A ' || brand === 'M4B ') return 'audio/mp4';
  return 'video/mp4';
}

const isText = (head: Buffer) =>
  head.length > 0 && !head.some((byte) => byte < 0x09 || (byte > 0x0d && byte < 0x20));

/** Detected types that an upload with the declared type may have. */
const SAME_AS: Readonly<Record<string, readonly DetectedType[]>> = {
  // Phones write MP4 with the brand of QuickTime and the other way round. Both are the same container.
  'video/mp4': ['video/mp4', 'video/quicktime'],
  'video/quicktime': ['video/quicktime', 'video/mp4'],
  'audio/wav': ['audio/wav'],
  'audio/x-wav': ['audio/wav'],
  'audio/mpeg': ['audio/mpeg'],
  'audio/mp4': ['audio/mp4', 'video/mp4'],
  'audio/aac': ['audio/aac', 'audio/mp4'],
  'audio/flac': ['audio/flac'],
  'image/png': ['image/png'],
  'image/jpeg': ['image/jpeg'],
  'image/webp': ['image/webp'],
  'image/avif': ['image/avif'],
  'text/vtt': ['text/plain'],
  'application/x-subrip': ['text/plain'],
  'application/pdf': ['application/pdf'],
};

export const isDeclaredType = (declared: string, detected: DetectedType): boolean =>
  SAME_AS[declared]?.includes(detected) ?? false;
