import type { Readable } from 'node:stream';

export type StorageBucket = 'quarantine' | 'masters' | 'media' | 'public' | 'private';
export const STORAGE_BUCKETS: readonly StorageBucket[] = [
  'quarantine',
  'masters',
  'media',
  'public',
  'private',
];

export interface ObjectRef {
  bucket: StorageBucket;
  key: string;
}
export interface UploadedPart {
  partNumber: number;
  etag: string;
  sizeBytes: number;
}

/**
 * Object storage: a directory in development, Cloudflare R2 in production. Keys never contain user input. Only `public`
 * is readable without a token; `masters` keys are content hashes and are never overwritten.
 */
export abstract class StorageService {
  abstract put(
    ref: ObjectRef,
    body: Readable | Buffer,
    opts: { contentType: string; sha256?: string; cacheControl?: string },
  ): Promise<{ sizeBytes: number; sha256: string }>;
  /** Throws NOT_FOUND when the object does not exist. `end` is inclusive. */
  abstract get(
    ref: ObjectRef,
    range?: { start: number; end?: number },
  ): Promise<{ body: Readable; sizeBytes: number; contentType: string }>;
  abstract head(ref: ObjectRef): Promise<{ sizeBytes: number; contentType: string } | null>;
  abstract copy(from: ObjectRef, to: ObjectRef): Promise<void>;
  /** Deleting a missing object is fine. */
  abstract delete(ref: ObjectRef): Promise<void>;

  /** `API`: the parts come through our own route (local disk). `SIGNED_URL`: straight to R2. */
  abstract readonly uploadTransport: 'SIGNED_URL' | 'API';
  abstract startMultipart(ref: ObjectRef, contentType: string): Promise<{ multipartId: string }>;
  abstract presignPart(
    ref: ObjectRef,
    multipartId: string,
    partNumber: number,
    sizeBytes: number,
    ttlSeconds: number,
  ): Promise<{ url: string; headers: Record<string, string> }>;
  abstract writePart(
    ref: ObjectRef,
    multipartId: string,
    partNumber: number,
    body: Readable,
  ): Promise<{ etag: string }>;
  abstract listParts(ref: ObjectRef, multipartId: string): Promise<UploadedPart[]>;
  abstract completeMultipart(
    ref: ObjectRef,
    multipartId: string,
    parts: readonly { partNumber: number; etag: string }[],
  ): Promise<void>;
  abstract abortMultipart(ref: ObjectRef, multipartId: string): Promise<void>;
  abstract presignDownload(ref: ObjectRef, opts: { ttlSeconds: number; filename?: string }): Promise<string>;
  /** Throws when the storage cannot be used. For the readiness check. */
  abstract check(): Promise<void>;
}

const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]*(\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;

/** A key is a relative path of safe names, so it can neither leave its bucket nor hide a file. */
export function assertKey(ref: ObjectRef): void {
  if (!STORAGE_BUCKETS.includes(ref.bucket)) throw new Error(`Unknown bucket ${String(ref.bucket)}`);
  if (ref.key.length > 900 || !KEY.test(ref.key)) throw new Error('This storage key is not allowed');
}

/** Content-Disposition for a download, with a plain fallback for the name. */
export function attachment(filename: string): string {
  const plain = filename.replace(/[^A-Za-z0-9._-]+/g, '_').slice(0, 120) || 'file';
  return `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(filename.slice(0, 200))}`;
}
