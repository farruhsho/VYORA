/**
 * Input pictures of a cloud take as data URIs. Our site is not reachable from the internet, so the seller cannot fetch
 * them. They are kept small: a JPEG or PNG that is small enough goes as it is, anything else becomes a JPEG.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { localInput, type MediaTools } from '../../../media/ffmpeg/media-tools';
import { ProviderError, type AdapterImageInput } from '../adapter.types';

export type PictureTools = Pick<MediaTools, 'ffmpeg'>;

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
      uris.push(await dataUri(await picture.bytes(), limit, tools));
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new ProviderError('TRANSIENT', `Picture ${picture.assetId}: ${reason}`, {
        userText: 'Не удалось подготовить картинку для отправки. Ничего не отправлено, деньги не списаны',
      });
    }
  }
  return uris;
}

async function dataUri(bytes: Buffer, limit: number, tools: PictureTools): Promise<string> {
  const type = typeOf(bytes);
  if (type && bytes.length <= limit) return `data:${type};base64,${bytes.toString('base64')}`;
  const directory = await mkdtemp(join(tmpdir(), 'dastovia-picture-'));
  try {
    const source = join(directory, 'source');
    await writeFile(source, bytes);
    for (const { side, quality } of STEPS) {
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
          String(quality),
          target,
        ],
        { signal: AbortSignal.timeout(TIMEOUT_MS), timeoutMs: TIMEOUT_MS },
      );
      const jpeg = await readFile(target);
      if (jpeg.length <= limit) return `data:image/jpeg;base64,${jpeg.toString('base64')}`;
    }
    throw new Error('the picture stays too large');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function typeOf(bytes: Buffer): 'image/jpeg' | 'image/png' | null {
  if (bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))) return 'image/jpeg';
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return 'image/png';
  return null;
}
