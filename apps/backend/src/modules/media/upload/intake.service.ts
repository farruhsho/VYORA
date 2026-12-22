import { Injectable, Logger } from '@nestjs/common';
import type { MediaAsset, Prisma } from '@prisma/client';
import { createReadStream, createWriteStream } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { PrismaService } from '../../../prisma/prisma.service';
import { Clock } from '../../../kernel/clock/clock';
import { OutboxService } from '../../../kernel/events/outbox.service';
import { StorageService, type ObjectRef, type StorageBucket } from '../../../kernel/storage/storage.service';
import { inWorkDirectory } from '../work-directory';
import { FileInspector, type InspectedFile } from './inspector';
import { MalwareScanner, type MalwareVerdict } from './malware-scanner';
import { FileRejected, readReport, writeReport, type StoredFacts, type ValidationCheck } from './validation';

export const objectOf = (asset: Pick<MediaAsset, 'bucket' | 'objectKey'>): ObjectRef => ({
  bucket: asset.bucket as StorageBucket,
  key: asset.objectKey,
});
/** Small pictures of a file. They are private; `MediaAssetsService.images` copies the ones that viewers see. */
export const pictureObject = (bucket: 'private' | 'public', assetId: string, width: number): ObjectRef => ({
  bucket,
  key: `i/${assetId}/${width}.webp`,
});

interface Outcome {
  scan: (MalwareVerdict & { sha256: string }) | null;
  checks: ValidationCheck[];
  accepted: (InspectedFile & { sha256: string; sizeBytes: number }) | null;
  rejection: FileRejected | null;
}

/**
 * Turns a file in quarantine into a READY master or a REJECTED row (ARCHITECTURE section 20.4). Runs for uploads in the
 * job `media.scan`, and for generated files while they are imported.
 */
@Injectable()
export class IntakeService {
  private readonly logger = new Logger(IntakeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly storage: StorageService,
    private readonly outbox: OutboxService,
    private readonly inspector: FileInspector,
    private readonly scanner: MalwareScanner,
  ) {}

  /** Safe to repeat and to run twice at once: only the first one that ends changes the row. */
  async process(
    assetId: string,
    { isLastAttempt, signal }: { isLastAttempt: boolean; signal: AbortSignal },
  ): Promise<void> {
    const { count } = await this.prisma.mediaAsset.updateMany({
      where: { id: assetId, status: { in: ['UPLOADED', 'VALIDATING'] } },
      data: { status: 'VALIDATING', updatedAt: this.clock.now() },
    });
    if (count === 0) return;
    const asset = await this.prisma.mediaAsset.findUniqueOrThrow({ where: { id: assetId } });
    await inWorkDirectory(async (directory) => {
      let outcome: Outcome;
      try {
        outcome = await this.examine(asset, directory, signal);
        if (outcome.scan?.verdict === 'ERROR' && !isLastAttempt) {
          await this.prisma.uploadScan.create({ data: scanRow(asset.id, outcome.scan, this.clock.now()) });
          throw new Error(`The malware scanner failed: ${outcome.scan.detail}`);
        }
      } catch (error) {
        if (!isLastAttempt) throw error;
        this.logger.error({ err: error, assetId }, 'A file could not be checked');
        outcome = {
          scan: null,
          checks: [],
          accepted: null,
          rejection: new FileRejected('FAILED', 'The file could not be checked. Upload it again'),
        };
      }
      if (outcome.accepted) await this.accept(asset, { ...outcome, accepted: outcome.accepted });
      else await this.reject(asset, outcome);
    });
  }

  private async examine(asset: MediaAsset, directory: string, signal: AbortSignal): Promise<Outcome> {
    const checks: ValidationCheck[] = [];
    let scan: Outcome['scan'] = null;
    try {
      const file = path.join(directory, 'original');
      const source = await this.storage.get(objectOf(asset));
      await pipeline(source.body, createWriteStream(file), { signal });

      const original = await this.inspector.hash(file);
      const declared = {
        sizeBytes: Number(asset.sizeBytes),
        sha256: readReport(asset.validationReport).expected?.sha256,
      };
      compare(checks, 'size', declared.sizeBytes, original.sizeBytes, 'SIZE_MISMATCH');
      if (declared.sha256) compare(checks, 'sha256', declared.sha256, original.sha256, 'HASH_MISMATCH');

      // Before any decoder opens the file.
      scan = { ...(await this.scanner.scan(file, original.sizeBytes, signal)), sha256: original.sha256 };
      if (scan.verdict === 'INFECTED') {
        throw new FileRejected('INFECTED', 'The malware scanner found a threat in this file');
      }
      if (scan.verdict === 'ERROR') {
        throw new FileRejected(
          'SCANNER_UNAVAILABLE',
          'The malware scanner did not answer. Upload the file again later',
        );
      }
      const inspected = await this.inspector.inspect(
        {
          file,
          directory,
          kind: asset.kind,
          mimeType: asset.mimeType,
          isUpload: asset.uploadedById !== null,
        },
        checks,
        signal,
      );
      const stored = inspected.file === file ? original : await this.inspector.hash(inspected.file);
      await this.store(asset.id, inspected, stored.sha256);
      return { scan, checks, accepted: { ...inspected, ...stored }, rejection: null };
    } catch (error) {
      if (!(error instanceof FileRejected)) throw error;
      return { scan, checks, accepted: null, rejection: error };
    }
  }

  /** Writes to new keys. Nothing points to them until the row is READY. */
  async store(assetId: string, inspected: InspectedFile, sha256: string): Promise<ObjectRef> {
    const master = masterObject(assetId, sha256);
    await this.storage.put(master, createReadStream(inspected.file), {
      contentType: inspected.mimeType,
      sha256,
    });
    for (const { file, width } of inspected.pictures) {
      await this.storage.put(pictureObject('private', assetId, width), createReadStream(file), {
        contentType: 'image/webp',
      });
    }
    return master;
  }

  private async accept(
    asset: MediaAsset,
    { accepted, scan, checks }: Outcome & { accepted: NonNullable<Outcome['accepted']> },
  ): Promise<void> {
    const master = masterObject(asset.id, accepted.sha256);
    const isMine = await this.finish(asset, scan, {
      status: 'READY',
      bucket: master.bucket,
      objectKey: master.key,
      contentSha256: accepted.sha256,
      sizeBytes: accepted.sizeBytes,
      mimeType: accepted.mimeType,
      durationMs: accepted.durationMs,
      width: accepted.width,
      height: accepted.height,
      validationReport: writeReport({
        checks,
        rejection: null,
        facts: factsOf(accepted),
      }),
    });
    if (isMine) await this.discard(asset);
  }

  private async reject(asset: MediaAsset, { scan, checks, rejection }: Outcome): Promise<void> {
    const { code, message } = rejection!;
    const isMine = await this.finish(
      asset,
      scan,
      {
        status: 'REJECTED',
        validationReport: writeReport({ checks, rejection: { code, message }, facts: {} }),
      },
      code,
    );
    // An infected file stays in quarantine, where the security center decides about it.
    if (isMine && code !== 'INFECTED' && code !== 'SCANNER_UNAVAILABLE') await this.discard(asset);
  }

  private finish(
    asset: MediaAsset,
    scan: Outcome['scan'],
    data: Prisma.MediaAssetUncheckedUpdateManyInput,
    reason?: string,
  ): Promise<boolean> {
    const now = this.clock.now();
    return this.prisma.inTransaction(async (tx) => {
      const { count } = await tx.mediaAsset.updateMany({
        where: { id: asset.id, status: 'VALIDATING' },
        data: { ...data, ...(scan ? { scanStatus: scan.verdict } : {}), updatedAt: now },
      });
      if (count === 0) return false;
      if (scan) await tx.uploadScan.create({ data: scanRow(asset.id, scan, now) });
      if (reason === undefined) await this.outbox.publish(tx, 'upload.ready', { assetId: asset.id });
      else await this.outbox.publish(tx, 'upload.rejected', { assetId: asset.id, reason });
      return true;
    });
  }

  private async discard(asset: MediaAsset): Promise<void> {
    await this.storage
      .delete(objectOf(asset))
      .catch((error: unknown) =>
        this.logger.warn({ err: error, assetId: asset.id }, 'A file stays in quarantine'),
      );
  }
}

/**
 * Named by the hash of the content, so it is never overwritten. The id behind it keeps two uploads of the same file
 * apart: each has its own rights record, and deleting one must not delete the other.
 */
const masterObject = (assetId: string, sha256: string): ObjectRef => ({
  bucket: 'masters',
  key: `${sha256.slice(0, 2)}/${sha256}/${assetId}`,
});

/** What later steps read about a file: what was measured, and which small pictures exist. */
export const factsOf = ({ facts, pictures }: InspectedFile): StoredFacts => ({
  ...facts,
  pictures: pictures.map(({ width, height }) => ({ width, height })),
});

const scanRow = (
  assetId: string,
  {
    sha256,
    engine,
    engineVersion,
    signatureVersion,
    verdict,
    threatName,
    detail,
  }: NonNullable<Outcome['scan']>,
  scannedAt: Date,
): Prisma.UploadScanUncheckedCreateInput => ({
  assetId,
  contentSha256: sha256,
  engine,
  engineVersion: engineVersion?.slice(0, 64) ?? null,
  signatureVersion: signatureVersion?.slice(0, 64) ?? null,
  verdict,
  threatName,
  detail,
  scannedAt,
});

function compare(
  checks: ValidationCheck[],
  check: string,
  expected: string | number,
  value: string | number,
  code: 'SIZE_MISMATCH' | 'HASH_MISMATCH',
): void {
  const passed = expected === value;
  const message = passed ? null : 'The stored file differs from the one that was announced. Upload it again';
  // The hash of a stored file never leaves the server, so the report names it only as right or wrong.
  const shown =
    check === 'size' ? { value: String(value), expected: String(expected) } : { value: null, expected: null };
  checks.push({ check, passed, ...shown, message });
  if (!passed) throw new FileRejected(code, message!);
}
