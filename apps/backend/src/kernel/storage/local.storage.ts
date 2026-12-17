import { Injectable } from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { notFound } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { CryptoService } from '../crypto/crypto.service';
import { StorageService, assertKey, type ObjectRef, type UploadedPart } from './storage.service';

interface Meta {
  contentType: string;
  sha256: string;
}
/** What a signed download link of the development storage contains. The media gate checks it. */
export interface LocalDownloadGrant {
  bucket: string;
  key: string;
  expiresAt: number;
  filename: string | null;
}

const isMissing = (error: unknown) => (error as { code?: string }).code === 'ENOENT';

/** Disk storage for development and tests. Production refuses it. */
@Injectable()
export class LocalStorage extends StorageService {
  readonly uploadTransport = 'API' as const;
  private readonly root: string;

  constructor(
    private readonly config: AppConfig,
    private readonly crypto: CryptoService,
  ) {
    super();
    this.root = path.resolve(config.get('STORAGE_LOCAL_DIR'));
  }

  async put(
    ref: ObjectRef,
    body: Readable | Buffer,
    opts: { contentType: string; sha256?: string },
  ): Promise<{ sizeBytes: number; sha256: string }> {
    const target = this.file(ref);
    await mkdir(path.dirname(target), { recursive: true });
    const temporary = `${target}.${randomUUID()}.tmp`;
    const hash = createHash('sha256');
    let sizeBytes = 0;
    try {
      await pipeline(
        Buffer.isBuffer(body) ? Readable.from([body]) : body,
        async function* (source: AsyncIterable<Buffer>) {
          for await (const chunk of source) {
            hash.update(chunk);
            sizeBytes += chunk.length;
            yield chunk;
          }
        },
        createWriteStream(temporary),
      );
      const sha256 = hash.digest('hex');
      if (opts.sha256 !== undefined && opts.sha256 !== sha256)
        throw new Error('The content does not match its hash');
      await this.writeMeta(target, { contentType: opts.contentType, sha256 });
      await rename(temporary, target);
      return { sizeBytes, sha256 };
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async get(
    ref: ObjectRef,
    range?: { start: number; end?: number },
  ): Promise<{ body: Readable; sizeBytes: number; contentType: string }> {
    const info = await this.head(ref);
    if (!info) throw notFound('object');
    return {
      body: createReadStream(this.file(ref), range ? { start: range.start, end: range.end } : {}),
      ...info,
    };
  }

  async head(ref: ObjectRef): Promise<{ sizeBytes: number; contentType: string } | null> {
    const target = this.file(ref);
    try {
      const { size } = await stat(target);
      const meta = JSON.parse(await readFile(`${target}.meta`, 'utf8')) as Meta;
      return { sizeBytes: size, contentType: meta.contentType };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  }

  async copy(from: ObjectRef, to: ObjectRef): Promise<void> {
    const [source, target] = [this.file(from), this.file(to)];
    await mkdir(path.dirname(target), { recursive: true });
    try {
      await copyFile(`${source}.meta`, `${target}.meta`);
      await copyFile(source, target);
    } catch (error) {
      if (isMissing(error)) throw notFound('object');
      throw error;
    }
  }

  async delete(ref: ObjectRef): Promise<void> {
    const target = this.file(ref);
    await rm(target, { force: true });
    await rm(`${target}.meta`, { force: true });
  }

  async startMultipart(ref: ObjectRef, contentType: string): Promise<{ multipartId: string }> {
    const multipartId = randomUUID();
    const directory = this.partsDirectory(ref, multipartId);
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, 'content-type'), contentType);
    return { multipartId };
  }

  presignPart(): Promise<never> {
    return Promise.reject(new Error('Local storage takes parts through the API'));
  }

  async writePart(
    ref: ObjectRef,
    multipartId: string,
    partNumber: number,
    body: Readable,
  ): Promise<{ etag: string }> {
    const directory = this.partsDirectory(ref, multipartId);
    const hash = createHash('md5');
    const temporary = path.join(directory, `${randomUUID()}.tmp`);
    try {
      await pipeline(
        body,
        async function* (source: AsyncIterable<Buffer>) {
          for await (const chunk of source) {
            hash.update(chunk);
            yield chunk;
          }
        },
        createWriteStream(temporary),
      );
      const etag = hash.digest('hex');
      // A repeated part replaces the earlier one.
      for (const name of await readdir(directory)) {
        if (name.startsWith(`${partNumber}-`)) await rm(path.join(directory, name), { force: true });
      }
      await rename(temporary, path.join(directory, `${partNumber}-${etag}`));
      return { etag };
    } catch (error) {
      if (isMissing(error)) throw notFound('upload');
      throw error;
    } finally {
      await rm(temporary, { force: true });
    }
  }

  async listParts(ref: ObjectRef, multipartId: string): Promise<UploadedPart[]> {
    const directory = this.partsDirectory(ref, multipartId);
    const names = await readdir(directory).catch((error: unknown) => {
      if (isMissing(error)) throw notFound('upload');
      throw error;
    });
    const parts: UploadedPart[] = [];
    for (const name of names) {
      const match = /^(\d+)-([0-9a-f]{32})$/.exec(name);
      if (!match) continue;
      const { size } = await stat(path.join(directory, name));
      parts.push({ partNumber: Number(match[1]), etag: match[2]!, sizeBytes: size });
    }
    return parts.sort((a, b) => a.partNumber - b.partNumber);
  }

  async completeMultipart(
    ref: ObjectRef,
    multipartId: string,
    parts: readonly { partNumber: number; etag: string }[],
  ): Promise<void> {
    const directory = this.partsDirectory(ref, multipartId);
    const stored = await this.listParts(ref, multipartId);
    for (const part of parts) {
      if (!stored.some((item) => item.partNumber === part.partNumber && item.etag === part.etag)) {
        throw new Error(`Part ${part.partNumber} is missing or different`);
      }
    }
    const contentType = await readFile(path.join(directory, 'content-type'), 'utf8');
    const files = [...parts]
      .sort((a, b) => a.partNumber - b.partNumber)
      .map((part) => path.join(directory, `${part.partNumber}-${part.etag}`));
    async function* content() {
      for (const file of files) yield* createReadStream(file);
    }
    await this.put(ref, Readable.from(content()), { contentType });
    await rm(directory, { recursive: true, force: true });
  }

  async abortMultipart(ref: ObjectRef, multipartId: string): Promise<void> {
    await rm(this.partsDirectory(ref, multipartId), { recursive: true, force: true });
  }

  /** Link to the development media gate (`/media/download?grant=`). */
  presignDownload(ref: ObjectRef, opts: { ttlSeconds: number; filename?: string }): Promise<string> {
    assertKey(ref);
    const grant: LocalDownloadGrant = {
      bucket: ref.bucket,
      key: ref.key,
      expiresAt: Date.now() + opts.ttlSeconds * 1000,
      filename: opts.filename ?? null,
    };
    const payload = Buffer.from(JSON.stringify(grant)).toString('base64url');
    const signature = this.crypto.mac('storage-link', payload).toString('base64url');
    return Promise.resolve(`${this.config.get('PUBLIC_MEDIA_URL')}/download?grant=${payload}.${signature}`);
  }

  /** The grant of a download link, or null when it is forged or too old. */
  openGrant(token: string): LocalDownloadGrant | null {
    const [payload = '', signature = ''] = token.split('.');
    if (!this.crypto.safeEqual(signature, this.crypto.mac('storage-link', payload).toString('base64url')))
      return null;
    const grant = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as LocalDownloadGrant;
    return grant.expiresAt > Date.now() ? grant : null;
  }

  async check(): Promise<void> {
    await mkdir(this.root, { recursive: true });
  }

  private async writeMeta(target: string, meta: Meta): Promise<void> {
    await writeFile(`${target}.meta`, JSON.stringify(meta));
  }

  private file(ref: ObjectRef): string {
    assertKey(ref);
    return path.join(this.root, ref.bucket, ...ref.key.split('/'));
  }

  private partsDirectory(ref: ObjectRef, multipartId: string): string {
    assertKey(ref);
    if (!/^[0-9a-f-]{36}$/.test(multipartId)) throw notFound('upload');
    return path.join(this.root, '.multipart', multipartId);
  }
}
