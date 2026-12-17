import type { MediaAsset } from '@prisma/client';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { PermanentJobError } from '../../../kernel/jobs/job-handler';
import type { StorageService } from '../../../kernel/storage/storage.service';
import { objectOf } from '../upload/intake.service';

/** Copies a checked file into the work directory. A file that was rejected or deleted since cannot be rendered. */
export async function fetchSource(
  storage: StorageService,
  asset: MediaAsset | null,
  directory: string,
  signal: AbortSignal,
): Promise<string> {
  if (asset?.status !== 'READY') {
    throw new PermanentJobError(
      'SOURCE_NOT_READY',
      'The source file does not exist or did not pass its checks',
    );
  }
  const file = path.join(directory, 'source');
  const { body } = await storage.get(objectOf(asset));
  await pipeline(body, createWriteStream(file), { signal });
  return file;
}
