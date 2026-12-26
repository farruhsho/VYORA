import type { MediaAsset } from '@prisma/client';
import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { PermanentJobError } from '../../../kernel/jobs/job-handler';
import type { StorageService } from '../../../kernel/storage/storage.service';
import { objectOf } from '../upload/intake.service';

/**
 * Copies a checked file into the work directory. A file that was rejected or deleted since cannot be rendered. With
 * `sha256` the copy is compared too: FFmpeg reads a file with a hole or without its end and says nothing.
 */
export async function fetchSource(
  storage: StorageService,
  asset: MediaAsset | null,
  directory: string,
  signal: AbortSignal,
  sha256?: string,
): Promise<string> {
  if (asset?.status !== 'READY') {
    throw new PermanentJobError(
      'SOURCE_NOT_READY',
      'The source file does not exist or did not pass its checks',
    );
  }
  const file = path.join(directory, 'source');
  const { body } = await storage.get(objectOf(asset));
  const hash = createHash('sha256');
  await pipeline(
    body,
    async function* (source: AsyncIterable<Buffer>) {
      for await (const chunk of source) {
        hash.update(chunk);
        yield chunk;
      }
    },
    createWriteStream(file),
    { signal },
  );
  if (sha256 !== undefined && hash.digest('hex') !== sha256)
    throw new PermanentJobError('SOURCE_DAMAGED', 'The source file is not the one that was checked');
  return file;
}
