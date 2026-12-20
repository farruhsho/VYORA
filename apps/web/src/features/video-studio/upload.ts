/**
 * Uploads a frame image through `media.uploads` (spec 3.1(4)): start the upload, send the parts (through our API, or to the
 * signed storage URLs the server hands out) and complete it. The server validates and scans the file; the composer only
 * keeps the asset id.
 */
import { newIdempotencyKey } from '@platform/contracts/dist/client';
import { UPLOAD_MAX_BYTES, UPLOAD_MIME_TYPES } from '@platform/contracts/dist/media';
import { api } from './api';
import type { FrameRef } from './logic';

export const IMAGE_TYPES: readonly string[] = UPLOAD_MIME_TYPES.IMAGE;
export const IMAGE_MAX_BYTES = UPLOAD_MAX_BYTES.IMAGE;

export class UploadRefused extends Error {
  constructor(readonly reason: 'type' | 'size') {
    super(reason);
  }
}

type ImageMime = (typeof UPLOAD_MIME_TYPES.IMAGE)[number];

export async function uploadImage(file: File, projectId: string, signal?: AbortSignal): Promise<FrameRef> {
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

  const asset = await api.media.completeUpload(
    {
      params: { uploadId: session.uploadId },
      body: {
        parts: [...done].sort(([a], [b]) => a - b).map(([partNumber, etag]) => ({ partNumber, etag })),
      },
      idempotencyKey: newIdempotencyKey(),
    },
    { signal },
  );
  return { assetId: asset.id, thumbnailUrl: asset.thumbnailUrl ?? null, name: file.name };
}
