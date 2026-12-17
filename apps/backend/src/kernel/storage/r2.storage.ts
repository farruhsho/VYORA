import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';
import { notFound } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { StorageService, assertKey, attachment, type ObjectRef, type UploadedPart } from './storage.service';

/** Parts of a streamed upload. R2 needs at least 5 MiB for every part but the last. */
const PART_BYTES = 8 * 1024 * 1024;

const isMissing = (error: unknown) => {
  const { name, $metadata } = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return (
    name === 'NoSuchKey' ||
    name === 'NotFound' ||
    name === 'NoSuchUpload' ||
    $metadata?.httpStatusCode === 404
  );
};

/** Cloudflare R2 through its S3 API. */
@Injectable()
export class R2Storage extends StorageService {
  readonly uploadTransport = 'SIGNED_URL' as const;
  private readonly client: S3Client;
  private readonly buckets: Record<ObjectRef['bucket'], string>;

  constructor(config: AppConfig) {
    super();
    // validateEnv refuses STORAGE_DRIVER=r2 without these values.
    const value = (name: Parameters<AppConfig['get']>[0]) => String(config.get(name));
    this.client = new S3Client({
      region: 'auto',
      endpoint: `https://${value('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: value('R2_ACCESS_KEY_ID'), secretAccessKey: value('R2_SECRET_ACCESS_KEY') },
      // R2 does not support the checksums that newer SDKs add by default.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
    this.buckets = {
      quarantine: value('R2_BUCKET_QUARANTINE'),
      masters: value('R2_BUCKET_MASTERS'),
      media: value('R2_BUCKET_MEDIA'),
      public: value('R2_BUCKET_PUBLIC'),
      private: value('R2_BUCKET_PRIVATE'),
    };
  }

  /** Sends small content in one request and streams the rest in parts, so a large file never sits in memory. */
  async put(
    ref: ObjectRef,
    body: Readable | Buffer,
    opts: { contentType: string; sha256?: string; cacheControl?: string },
  ): Promise<{ sizeBytes: number; sha256: string }> {
    const target = this.target(ref);
    const headers = { ContentType: opts.contentType, CacheControl: opts.cacheControl };
    const hash = createHash('sha256');
    let sizeBytes = 0;
    let uploadId: string | undefined;
    const parts: { PartNumber: number; ETag: string }[] = [];
    const sendPart = async (content: Buffer) => {
      uploadId ??= (await this.client.send(new CreateMultipartUploadCommand({ ...target, ...headers })))
        .UploadId;
      const PartNumber = parts.length + 1;
      const { ETag } = await this.client.send(
        new UploadPartCommand({ ...target, UploadId: uploadId, PartNumber, Body: content }),
      );
      parts.push({ PartNumber, ETag: ETag ?? '' });
    };
    try {
      let pending: Buffer[] = [];
      let pendingBytes = 0;
      for await (const chunk of Buffer.isBuffer(body) ? [body] : (body as AsyncIterable<Buffer>)) {
        hash.update(chunk);
        sizeBytes += chunk.length;
        pending.push(chunk);
        pendingBytes += chunk.length;
        if (pendingBytes >= PART_BYTES) {
          await sendPart(Buffer.concat(pending));
          pending = [];
          pendingBytes = 0;
        }
      }
      const sha256 = hash.digest('hex');
      if (opts.sha256 !== undefined && opts.sha256 !== sha256)
        throw new Error('The content does not match its hash');
      if (uploadId === undefined) {
        await this.client.send(new PutObjectCommand({ ...target, ...headers, Body: Buffer.concat(pending) }));
      } else {
        if (pendingBytes > 0) await sendPart(Buffer.concat(pending));
        await this.client.send(
          new CompleteMultipartUploadCommand({
            ...target,
            UploadId: uploadId,
            MultipartUpload: { Parts: parts },
          }),
        );
      }
      return { sizeBytes, sha256 };
    } catch (error) {
      if (uploadId !== undefined) await this.abortMultipart(ref, uploadId).catch(() => undefined);
      throw error;
    }
  }

  async get(
    ref: ObjectRef,
    range?: { start: number; end?: number },
  ): Promise<{ body: Readable; sizeBytes: number; contentType: string }> {
    try {
      const result = await this.client.send(
        new GetObjectCommand({
          ...this.target(ref),
          ...(range ? { Range: `bytes=${range.start}-${range.end ?? ''}` } : {}),
        }),
      );
      const total = /\/(\d+)$/.exec(result.ContentRange ?? '')?.[1];
      return {
        body: result.Body as Readable,
        sizeBytes: total === undefined ? (result.ContentLength ?? 0) : Number(total),
        contentType: result.ContentType ?? 'application/octet-stream',
      };
    } catch (error) {
      if (isMissing(error)) throw notFound('object');
      throw error;
    }
  }

  async head(ref: ObjectRef): Promise<{ sizeBytes: number; contentType: string } | null> {
    try {
      const result = await this.client.send(new HeadObjectCommand(this.target(ref)));
      return {
        sizeBytes: result.ContentLength ?? 0,
        contentType: result.ContentType ?? 'application/octet-stream',
      };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async copy(from: ObjectRef, to: ObjectRef): Promise<void> {
    assertKey(from);
    try {
      await this.client.send(
        new CopyObjectCommand({ ...this.target(to), CopySource: `${this.buckets[from.bucket]}/${from.key}` }),
      );
    } catch (error) {
      if (isMissing(error)) throw notFound('object');
      throw error;
    }
  }

  async delete(ref: ObjectRef): Promise<void> {
    await this.client.send(new DeleteObjectCommand(this.target(ref)));
  }

  async startMultipart(ref: ObjectRef, contentType: string): Promise<{ multipartId: string }> {
    const { UploadId } = await this.client.send(
      new CreateMultipartUploadCommand({ ...this.target(ref), ContentType: contentType }),
    );
    if (!UploadId) throw new Error('R2 returned no upload id');
    return { multipartId: UploadId };
  }

  async presignPart(
    ref: ObjectRef,
    multipartId: string,
    partNumber: number,
    sizeBytes: number,
    ttlSeconds: number,
  ): Promise<{ url: string; headers: Record<string, string> }> {
    const command = new UploadPartCommand({
      ...this.target(ref),
      UploadId: multipartId,
      PartNumber: partNumber,
      ContentLength: sizeBytes,
    });
    // The length is part of the signature, so nobody can upload more than the session allows.
    const url = await getSignedUrl(this.client, command, {
      expiresIn: ttlSeconds,
      signableHeaders: new Set(['content-length']),
    });
    return { url, headers: { 'Content-Length': String(sizeBytes) } };
  }

  writePart(): Promise<never> {
    return Promise.reject(new Error('R2 takes parts through signed addresses'));
  }

  async listParts(ref: ObjectRef, multipartId: string): Promise<UploadedPart[]> {
    const parts: UploadedPart[] = [];
    let marker: string | undefined;
    try {
      do {
        const page = await this.client.send(
          new ListPartsCommand({ ...this.target(ref), UploadId: multipartId, PartNumberMarker: marker }),
        );
        for (const part of page.Parts ?? []) {
          parts.push({ partNumber: part.PartNumber ?? 0, etag: part.ETag ?? '', sizeBytes: part.Size ?? 0 });
        }
        marker = page.IsTruncated ? page.NextPartNumberMarker : undefined;
      } while (marker !== undefined);
    } catch (error) {
      if (isMissing(error)) throw notFound('upload');
      throw error;
    }
    return parts;
  }

  async completeMultipart(
    ref: ObjectRef,
    multipartId: string,
    parts: readonly { partNumber: number; etag: string }[],
  ): Promise<void> {
    const Parts = [...parts]
      .sort((a, b) => a.partNumber - b.partNumber)
      .map((part) => ({ PartNumber: part.partNumber, ETag: part.etag }));
    await this.client.send(
      new CompleteMultipartUploadCommand({
        ...this.target(ref),
        UploadId: multipartId,
        MultipartUpload: { Parts },
      }),
    );
  }

  async abortMultipart(ref: ObjectRef, multipartId: string): Promise<void> {
    await this.client.send(new AbortMultipartUploadCommand({ ...this.target(ref), UploadId: multipartId }));
  }

  presignDownload(ref: ObjectRef, opts: { ttlSeconds: number; filename?: string }): Promise<string> {
    const command = new GetObjectCommand({
      ...this.target(ref),
      ...(opts.filename === undefined ? {} : { ResponseContentDisposition: attachment(opts.filename) }),
    });
    return getSignedUrl(this.client, command, { expiresIn: opts.ttlSeconds });
  }

  async check(): Promise<void> {
    await this.client.send(new HeadBucketCommand({ Bucket: this.buckets.media }));
  }

  private target(ref: ObjectRef): { Bucket: string; Key: string } {
    assertKey(ref);
    return { Bucket: this.buckets[ref.bucket], Key: ref.key };
  }
}
