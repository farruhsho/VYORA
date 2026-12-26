/**
 * Input pictures of a cloud take as data URIs. Our site is not reachable from the internet, so the seller cannot fetch
 * them. They are kept small: a JPEG or PNG that is small enough goes as it is, anything else becomes a JPEG. Every
 * picture that leaves is inside the limits of the model: 240 to 8000 pixels a side and a ratio of at most 8:1.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HAPPYWAN, isTooLongForHappyWan } from '@platform/contracts/dist/video-studio';
import { localInput, type MediaTools } from '../../../media/ffmpeg/media-tools';
import { ProviderError, type AdapterImageInput } from '../adapter.types';

export type PictureTools = Pick<MediaTools, 'ffmpeg'>;

interface Size {
  width: number;
  height: number;
}

/** Of one picture, before Base64. */
const MAX_ONE_BYTES = 1_500_000;
/** Of all pictures of a take, before Base64. */
const MAX_ALL_BYTES = 12_000_000;
const TIMEOUT_MS = 60_000;
/** Longest side and JPEG quality (2 is the best), tried one after the other. */
const STEPS = [
  { side: 1920, quality: 3 },
  { side: 1440, quality: 4 },
  { side: 1024, quality: 6 },
  { side: 768, quality: 8 },
] as const;

export async function picturesAsDataUris(
  pictures: readonly AdapterImageInput[],
  tools: PictureTools,
): Promise<string[]> {
  if (pictures.length === 0) return [];
  const limit = Math.min(MAX_ONE_BYTES, Math.floor(MAX_ALL_BYTES / pictures.length));
  const uris: string[] = [];
  for (const picture of pictures) {
    try {
      const bytes = await picture.bytes();
      const stored =
        picture.width && picture.height ? { width: picture.width, height: picture.height } : null;
      uris.push(await dataUri(bytes, sizeOf(bytes) ?? stored, limit, tools));
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      const reason = error instanceof Error ? error.message : String(error);
      throw new ProviderError('TRANSIENT', `Picture ${picture.assetId}: ${reason}`, {
        userText: 'Не удалось подготовить картинку для отправки. Ничего не отправлено, деньги не списаны',
      });
    }
  }
  return uris;
}

async function dataUri(
  bytes: Buffer,
  size: Size | null,
  limit: number,
  tools: PictureTools,
): Promise<string> {
  if (size) requireUsable(size);
  const type = typeOf(bytes);
  const fits = !size || longSide(size) <= HAPPYWAN.maxImageSide;
  if (type && fits && bytes.length <= limit) return `data:${type};base64,${bytes.toString('base64')}`;
  // A long and narrow picture must not lose its short side: 900x9000 at 1920 would be 192 pixels wide.
  const least = size ? Math.ceil((HAPPYWAN.minImageSide * longSide(size)) / shortSide(size)) : 0;
  const directory = await mkdtemp(join(tmpdir(), 'dastovia-picture-'));
  try {
    const source = join(directory, 'source');
    await writeFile(source, bytes);
    for (const step of STEPS) {
      const side = Math.max(step.side, least);
      const target = join(directory, `${randomUUID()}.jpg`);
      await tools.ffmpeg(
        [
          '-v',
          'error',
          ...localInput(source),
          '-frames:v',
          '1',
          '-vf',
          `scale=w='min(${side},iw)':h='min(${side},ih)':force_original_aspect_ratio=decrease`,
          '-q:v',
          String(step.quality),
          target,
        ],
        { signal: AbortSignal.timeout(TIMEOUT_MS), timeoutMs: TIMEOUT_MS },
      );
      const jpeg = await readFile(target);
      if (jpeg.length > limit) continue;
      const made = sizeOf(jpeg);
      if (made) requireUsable(made);
      return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
    }
    throw new Error('the picture stays too large');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

/** The seller may bill a refused picture (fal.ai and code 422), so one it cannot take never leaves. */
function requireUsable(size: Size): void {
  const said = `${size.width}x${size.height}`;
  if (isTooLongForHappyWan(size.width, size.height)) {
    throw refusal(
      `the ratio of ${said} is above ${HAPPYWAN.maxImageRatio}:1`,
      `Картинка ${said} слишком длинная или узкая: одна сторона не больше другой в 8 раз`,
    );
  }
  if (shortSide(size) < HAPPYWAN.minImageSide) {
    throw refusal(
      `${said} is too small`,
      `Картинка ${said} слишком маленькая: по короткой стороне нужно не меньше 240 точек`,
    );
  }
}
const refusal = (message: string, userText: string) =>
  new ProviderError('INVALID_INPUT', message, {
    userText: `${userText}. Ничего не отправлено, деньги не списаны`,
  });

const longSide = ({ width, height }: Size): number => Math.max(width, height);
const shortSide = ({ width, height }: Size): number => Math.min(width, height);

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function typeOf(bytes: Buffer): 'image/jpeg' | 'image/png' | null {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(PNG)) return 'image/png';
  return null;
}

/** Width and height from the header of a PNG or JPEG. Null for another format or a header we cannot read. */
export function sizeOf(bytes: Buffer): Size | null {
  switch (typeOf(bytes)) {
    case 'image/png':
      return bytes.length < 24 ? null : usable(bytes.readUInt32BE(16), bytes.readUInt32BE(20));
    case 'image/jpeg':
      return jpegSize(bytes);
    case null:
      return null;
  }
}

/** Walks the segments up to the frame header (SOF0 to SOF15, without the three codes that mean something else). */
function jpegSize(bytes: Buffer): Size | null {
  let at = 2;
  while (at + 9 <= bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return usable(bytes.readUInt16BE(at + 7), bytes.readUInt16BE(at + 5));
    }
    const length = bytes.readUInt16BE(at + 2);
    if (length < 2) return null;
    at += 2 + length;
  }
  return null;
}

const usable = (width: number, height: number): Size | null =>
  width > 0 && height > 0 ? { width, height } : null;
