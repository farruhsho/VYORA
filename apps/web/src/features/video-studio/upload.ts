/**
 * Uploads a frame image through `media.uploads` (spec 3.1(4)): start the upload, send the parts (through our API, or to the
 * signed storage URLs the server hands out), complete it and wait until the server has checked the file. Only a READY picture
 * is handed out: until then the server prices and starts nothing with it.
 */
import { ApiError, newIdempotencyKey } from '@platform/contracts/dist/client';
import { UPLOAD_MAX_BYTES, UPLOAD_MIME_TYPES } from '@platform/contracts/dist/media';
import { isTransient } from '@/lib/api/errors';
import { api } from './api';
import type { FrameRef } from './logic';

export const IMAGE_TYPES: readonly string[] = UPLOAD_MIME_TYPES.IMAGE;
export const IMAGE_MAX_BYTES = UPLOAD_MAX_BYTES.IMAGE;

/**
 * `count`: several files where one belongs. `broken`: the server could not open the file. `slow`: it is still checking after a
 * minute and a half.
 */
export type RefusedReason = 'type' | 'size' | 'count' | 'broken' | 'slow';

export class UploadRefused extends Error {
  constructor(readonly reason: RefusedReason) {
    super(reason);
  }
}

type ImageMime = (typeof UPLOAD_MIME_TYPES.IMAGE)[number];
type Asset = Awaited<ReturnType<typeof api.media.completeUpload>>;

const CHECK = { everyMs: 1000, longestMs: 90_000 };
const REFUSED_CODES: ReadonlySet<string> = new Set(['UPLOAD_REJECTED', 'FILE_QUARANTINED']);

const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(signal.reason);
    });
  });

/** Asks for the asset until the server has checked it. */
async function checked(uploaded: Asset, signal?: AbortSignal): Promise<Asset> {
  let asset = uploaded;
  const until = Date.now() + CHECK.longestMs;
  while (asset.status !== 'READY') {
    if (asset.status === 'REJECTED' || asset.status === 'DELETED') throw new UploadRefused('broken');
    if (Date.now() >= until) throw new UploadRefused('slow');
    await pause(CHECK.everyMs, signal);
    try {
      asset = await api.media.getAsset({ params: { assetId: asset.id } }, { signal });
    } catch (error) {
      // One lost answer does not undo a finished upload.
      if (!isTransient(error)) throw error;
    }
  }
  return asset;
}

export async function uploadImage(file: File, projectId: string, signal?: AbortSignal): Promise<FrameRef> {
  try {
    const asset = await checked(await send(file, projectId, signal), signal);
    return { assetId: asset.id, thumbnailUrl: asset.thumbnailUrl ?? null, name: file.name };
  } catch (error) {
    if (error instanceof ApiError && REFUSED_CODES.has(error.code)) throw new UploadRefused('broken');
    throw error;
  }
}

async function send(file: File, projectId: string, signal?: AbortSignal): Promise<Asset> {
  if (!IMAGE_TYPES.includes(file.type)) throw new UploadRefused('type');
  if (file.size <= 0 || file.size > IMAGE_MAX_BYTES) throw new UploadRefused('size');
  const session = await api.media.createUpload(
    {
      body: {
        kind: 'IMAGE',
        filename: file.name.replace(/[/\\\p{Cc}]/gu, '_').slice(0, 255) || 'frame.png',
        mimeType: file.type as ImageMime,
        sizeBytes: file.size,
        projectId,
        rights: { rightsType: 'OWNED_UPLOAD', territories: [] },
      },
    },
    { signal },
  );
  const done = new Map(session.uploadedParts.map((part) => [part.partNumber, part.etag]));
  const missing = Array.from({ length: session.partCount }, (_, index) => index + 1).filter(
    (n) => !done.has(n),
  );
  const slice = (n: number) => file.slice((n - 1) * session.partSizeBytes, n * session.partSizeBytes);

  if (session.transport === 'API') {
    for (const partNumber of missing) {
      const part = await api.media.uploadPart(
        { params: { uploadId: session.uploadId, partNumber }, rawBody: slice(partNumber) },
        { signal },
      );
      done.set(part.partNumber, part.etag);
    }
  } else if (missing.length > 0) {
    const { parts } = await api.media.createUploadPartUrls(
      { params: { uploadId: session.uploadId }, body: { partNumbers: missing } },
      { signal },
    );
    for (const part of parts) {
      const response = await fetch(part.url, {
        method: 'PUT',
        headers: part.headers,
        body: slice(part.partNumber),
        ...(signal ? { signal } : {}),
      });
      if (!response.ok) throw new Error(`Storage refused part ${part.partNumber}: ${response.status}`);
      done.set(
        part.partNumber,
        (response.headers.get('ETag') ?? '').replaceAll('"', '') || String(part.partNumber),
      );
    }
  }

  return api.media.completeUpload(
    {
      params: { uploadId: session.uploadId },
      body: {
        parts: [...done].sort(([a], [b]) => a - b).map(([partNumber, etag]) => ({ partNumber, etag })),
      },
      idempotencyKey: newIdempotencyKey(),
    },
    { signal },
  );
}
