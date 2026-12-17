import type {
  CompleteUploadRequest,
  CreateUploadRequest,
  Page,
  UploadKind,
  UploadPart,
  UploadPartUrls,
  UploadSession,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { MediaAsset, Prisma } from '@prisma/client';
import { Transform, type Readable } from 'node:stream';
import { AppError, isAppError, notFound } from '../../../common/errors/app-error';
import { AppConfig } from '../../../config/app-config.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { AuditService } from '../../../kernel/audit/audit.service';
import { Clock } from '../../../kernel/clock/clock';
import type { UserActor } from '../../../kernel/context/actor';
import { CryptoService } from '../../../kernel/crypto/crypto.service';
import { JobsService } from '../../../kernel/jobs/jobs.service';
import { PortsService } from '../../../kernel/ports/ports';
import { StorageService, type ObjectRef, type UploadedPart } from '../../../kernel/storage/storage.service';
import { decodeDateCursor, keysetWhere, toPage } from '../../../kernel/util/pagination';
import { HOUR, addMs, iso } from '../../../kernel/util/time';
import { ASSET_RIGHTS, type AssetRightsPort } from '../media.types';
import { UPLOAD_PERMISSIONS } from '../permissions';
import { FileAccessService } from './file-access.service';
import { objectOf } from './intake.service';
import { EMPTY_REPORT, writeReport } from './validation';

const MB = 1024 * 1024;
/** R2 wants at least 5 MiB and equal parts. With 8 MiB the largest file has 640 parts, far below the limit. */
const PART_BYTES = 8 * MB;
/** Time to finish an upload on a slow line, with pauses. Abandoned parts cost money, so it ends. */
const UPLOAD_LIFE_MS = 48 * HOUR;
const PART_URL_TTL_SECONDS = 3600;

type Pending = MediaAsset & { multipartUploadId: string; uploadExpiresAt: Date };

/** Resumable uploads into quarantine. The same code serves the local disk and R2; only the way of the bytes differs. */
@Injectable()
export class UploadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly storage: StorageService,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
    private readonly ports: PortsService,
    private readonly access: FileAccessService,
  ) {}

  async create(actor: UserActor, req: CreateUploadRequest): Promise<UploadSession> {
    if (req.projectId) await this.access.requireProject(actor, req.projectId, UPLOAD_PERMISSIONS);
    if (req.rights.documentAssetId) {
      await this.access.require(actor, req.rights.documentAssetId, UPLOAD_PERMISSIONS);
    }
    const id = this.crypto.newId();
    const ref: ObjectRef = { bucket: 'quarantine', key: `u/${id}` };
    const now = this.clock.now();
    const { multipartId } = await this.storage.startMultipart(ref, req.mimeType);
    try {
      const asset = await this.prisma.inTransaction(async (tx) => {
        const created = await tx.mediaAsset.create({
          data: {
            id,
            kind: req.kind,
            status: 'PENDING_UPLOAD',
            storageDriver: this.config.get('STORAGE_DRIVER') === 'r2' ? 'R2' : 'LOCAL',
            bucket: ref.bucket,
            objectKey: ref.key,
            mimeType: req.mimeType,
            sizeBytes: req.sizeBytes,
            originalFilename: req.filename,
            multipartUploadId: multipartId,
            uploadExpiresAt: addMs(now, UPLOAD_LIFE_MS),
            uploadedById: actor.userId,
            projectId: req.projectId ?? null,
            rightsType: req.rights.rightsType,
            ...(req.sha256
              ? { validationReport: writeReport({ ...EMPTY_REPORT, expected: { sha256: req.sha256 } }) }
              : {}),
            isTest: actor.isTestAccount,
            createdAt: now,
          },
        });
        await this.ports.require<AssetRightsPort>(ASSET_RIGHTS).record(tx, id, req.rights, actor.userId);
        this.audit.record(tx, {
          action: 'media.upload.create',
          entityType: 'media_asset',
          entityId: id,
          after: {
            kind: req.kind,
            sizeBytes: req.sizeBytes,
            projectId: req.projectId ?? null,
            rightsType: req.rights.rightsType,
          },
        });
        return created;
      });
      return this.session(asset, []);
    } catch (error) {
      await this.storage.abortMultipart(ref, multipartId);
      throw error;
    }
  }

  /** The unfinished uploads of the caller, to resume them after a reload. */
  async list(
    actor: UserActor,
    {
      projectId,
      cursor,
      limit,
    }: { projectId?: string | undefined; cursor?: string | undefined; limit: number },
  ): Promise<Page<UploadSession>> {
    const rows = await this.prisma.mediaAsset.findMany({
      where: {
        uploadedById: actor.userId,
        status: 'PENDING_UPLOAD',
        uploadExpiresAt: { gt: this.clock.now() },
        ...(projectId ? { projectId } : {}),
        AND: [keysetWhere('createdAt', decodeDateCursor(cursor), 'desc')],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    });
    const sessions = new Map<string, UploadSession>();
    for (const row of rows.slice(0, limit)) sessions.set(row.id, await this.session(row));
    return toPage(
      rows,
      limit,
      (row) => [iso(row.createdAt), row.id],
      (row) => sessions.get(row.id)!,
    );
  }

  async get(actor: UserActor, uploadId: string): Promise<UploadSession> {
    const asset = await this.mine(actor, uploadId);
    if (this.isOver(asset)) throw new AppError('GONE');
    return this.session(asset);
  }

  async partUrls(
    actor: UserActor,
    uploadId: string,
    partNumbers: readonly number[],
  ): Promise<UploadPartUrls> {
    const asset = await this.pending(actor, uploadId);
    if (this.storage.uploadTransport !== 'SIGNED_URL') {
      throw new AppError('INVALID_STATE', { currentState: 'TRANSPORT_API' });
    }
    const parts: UploadPartUrls['parts'] = [];
    for (const partNumber of new Set(partNumbers)) {
      const sizeBytes = partSize(asset, partNumber);
      const signed = await this.storage.presignPart(
        objectOf(asset),
        asset.multipartUploadId,
        partNumber,
        sizeBytes,
        PART_URL_TTL_SECONDS,
      );
      parts.push({ partNumber, ...signed });
    }
    return { parts, expiresAt: iso(addMs(this.clock.now(), PART_URL_TTL_SECONDS * 1000)) };
  }

  async writePart(
    actor: UserActor,
    uploadId: string,
    partNumber: number,
    body: Readable,
    announcedBytes: number | null,
  ): Promise<UploadPart> {
    const asset = await this.pending(actor, uploadId);
    if (this.storage.uploadTransport !== 'API') {
      throw new AppError('INVALID_STATE', { currentState: 'TRANSPORT_SIGNED_URL' });
    }
    const sizeBytes = partSize(asset, partNumber);
    if (announcedBytes !== null && announcedBytes > sizeBytes) {
      throw new AppError('PAYLOAD_TOO_LARGE', { maxBytes: sizeBytes });
    }
    const exact = exactly(sizeBytes);
    body.on('error', (error) => exact.destroy(error));
    // A caller who hangs up in the middle leaves half a part, and half a part is never stored.
    body.on('close', () => {
      if (!body.readableEnded) exact.destroy(new Error('The upload was interrupted'));
    });
    const { etag } = await this.storage.writePart(
      objectOf(asset),
      asset.multipartUploadId,
      partNumber,
      body.pipe(exact),
    );
    return { partNumber, etag, sizeBytes };
  }

  /** Joins the parts and queues the check. A repeat after success changes nothing. */
  async complete(actor: UserActor, uploadId: string, { parts }: CompleteUploadRequest): Promise<void> {
    const asset = await this.mine(actor, uploadId);
    if (this.isOver(asset)) throw new AppError('GONE');
    if (asset.status !== 'PENDING_UPLOAD') return;
    await this.join(asset as Pending, parts);
    await this.prisma.inTransaction(async (tx) => {
      const { count } = await tx.mediaAsset.updateMany({
        where: { id: uploadId, status: 'PENDING_UPLOAD' },
        data: {
          status: 'UPLOADED',
          multipartUploadId: null,
          uploadExpiresAt: null,
          updatedAt: this.clock.now(),
        },
      });
      if (count > 0)
        await this.jobs.enqueue('media.scan', { assetId: uploadId }, { tx, dedupeKey: uploadId });
    });
  }

  async abort(actor: UserActor, uploadId: string): Promise<void> {
    const asset = await this.mine(actor, uploadId);
    if (asset.status === 'DELETED') return;
    const isAborted = await this.prisma.inTransaction((tx) => this.discard(tx, uploadId));
    if (!isAborted) {
      const { status } = await this.prisma.mediaAsset.findUniqueOrThrow({ where: { id: uploadId } });
      throw new AppError('INVALID_STATE', { currentState: status });
    }
  }

  /** Uploads whose time is over. Returns how many ended. */
  async expire(limit = 200): Promise<number> {
    const rows = await this.prisma.mediaAsset.findMany({
      where: { status: 'PENDING_UPLOAD', uploadExpiresAt: { lte: this.clock.now() } },
      select: { id: true },
      take: limit,
    });
    for (const { id } of rows) await this.prisma.inTransaction((tx) => this.discard(tx, id));
    return rows.length;
  }

  /** The parts are deleted by `media.purge`, so a storage that does not answer delays nothing. */
  private async discard(tx: Prisma.TransactionClient, id: string): Promise<boolean> {
    const now = this.clock.now();
    const { count } = await tx.mediaAsset.updateMany({
      where: { id, status: 'PENDING_UPLOAD' },
      data: { status: 'DELETED', deletedAt: now, updatedAt: now },
    });
    if (count > 0) await this.jobs.enqueue('media.purge', { assetId: id }, { tx, dedupeKey: id });
    return count > 0;
  }

  private async join(asset: Pending, parts: CompleteUploadRequest['parts']): Promise<void> {
    const ref = objectOf(asset);
    let stored: UploadedPart[];
    try {
      stored = await this.storage.listParts(ref, asset.multipartUploadId);
    } catch (error) {
      // An earlier call joined the parts and ended before it could write that down.
      if (isAppError(error, 'NOT_FOUND') && (await this.isJoined(asset))) return;
      throw error;
    }
    const given = new Map(parts.map(({ partNumber, etag }) => [partNumber, bare(etag)]));
    const count = partCount(asset);
    const verified: UploadedPart[] = [];
    for (let partNumber = 1; partNumber <= count; partNumber++) {
      const part = stored.find((item) => item.partNumber === partNumber);
      const isRight =
        part && bare(part.etag) === given.get(partNumber) && part.sizeBytes === partSize(asset, partNumber);
      if (!isRight) {
        throw new AppError('UPLOAD_REJECTED', {
          reason: `Part ${partNumber} is missing or different. Send it again`,
        });
      }
      verified.push(part);
    }
    if (given.size !== count)
      throw new AppError('UPLOAD_REJECTED', { reason: `The file has ${count} parts` });
    try {
      await this.storage.completeMultipart(ref, asset.multipartUploadId, verified);
    } catch (error) {
      // Two calls at the same time: the other one was faster.
      if (!(await this.isJoined(asset))) throw error;
    }
  }

  private async isJoined(asset: Pending): Promise<boolean> {
    return (await this.storage.head(objectOf(asset)))?.sizeBytes === Number(asset.sizeBytes);
  }

  /** Uploads are personal: another member of staff sees the finished file, never the open upload. */
  private async mine(actor: UserActor, uploadId: string): Promise<MediaAsset> {
    const asset = await this.prisma.mediaAsset.findFirst({
      where: { id: uploadId, uploadedById: actor.userId },
    });
    if (!asset) throw notFound('upload');
    return asset;
  }

  private async pending(actor: UserActor, uploadId: string): Promise<Pending> {
    const asset = await this.mine(actor, uploadId);
    if (this.isOver(asset)) throw new AppError('GONE');
    if (asset.status !== 'PENDING_UPLOAD')
      throw new AppError('INVALID_STATE', { currentState: asset.status });
    return asset as Pending;
  }

  private isOver = ({ status, uploadExpiresAt }: MediaAsset): boolean =>
    status === 'DELETED' ||
    (status === 'PENDING_UPLOAD' && uploadExpiresAt !== null && uploadExpiresAt <= this.clock.now());

  private async session(asset: MediaAsset, known?: UploadedPart[]): Promise<UploadSession> {
    const uploadedParts =
      known ??
      (asset.status === 'PENDING_UPLOAD'
        ? await this.storage.listParts(objectOf(asset), asset.multipartUploadId!)
        : []);
    return {
      uploadId: asset.id,
      kind: asset.kind as UploadKind,
      filename: asset.originalFilename!,
      status: asset.status,
      transport: this.storage.uploadTransport,
      sizeBytes: Number(asset.sizeBytes),
      partSizeBytes: PART_BYTES,
      partCount: partCount(asset),
      uploadedParts,
      expiresAt: iso(asset.uploadExpiresAt ?? addMs(asset.createdAt, UPLOAD_LIFE_MS)),
    };
  }
}

/** S3 puts the tag into quotes, and some clients remove them. */
const bare = (etag: string) => etag.replaceAll('"', '');

const partCount = ({ sizeBytes }: Pick<MediaAsset, 'sizeBytes'>) => Math.ceil(Number(sizeBytes) / PART_BYTES);

/** Every part has the same size except the last one. */
function partSize(asset: MediaAsset, partNumber: number): number {
  const count = partCount(asset);
  if (partNumber > count) {
    throw new AppError('VALIDATION_FAILED', [
      { path: 'partNumber', code: 'too_big', message: `The file has ${count} parts` },
    ]);
  }
  return partNumber < count ? PART_BYTES : Number(asset.sizeBytes) - PART_BYTES * (count - 1);
}

/** Lets exactly this many bytes through. */
function exactly(sizeBytes: number): Transform {
  let received = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, done) {
      received += chunk.length;
      if (received > sizeBytes) done(new AppError('PAYLOAD_TOO_LARGE', { maxBytes: sizeBytes }));
      else done(null, chunk);
    },
    flush(done) {
      if (received === sizeBytes) done();
      else
        done(
          new AppError('VALIDATION_FAILED', [
            {
              path: 'body',
              code: 'custom',
              message: `This part must have ${sizeBytes} bytes, not ${received}`,
            },
          ]),
        );
    },
  });
}
