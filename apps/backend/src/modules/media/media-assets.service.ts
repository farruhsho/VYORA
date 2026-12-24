import type {
  CompleteUploadRequest,
  CreateUploadRequest,
  MediaRightsInput,
  PermissionName,
  RightsType,
  UploadSession,
} from '@platform/contracts';
import { Injectable, Logger } from '@nestjs/common';
import type { MediaAsset, MediaKind, MediaStatus, Prisma } from '@prisma/client';
import { AppError, isAppError, notFound } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { SafeHttpClient } from '../../kernel/http-client/safe-http.client';
import { PermanentJobError } from '../../kernel/jobs/job-handler';
import { JobsService } from '../../kernel/jobs/jobs.service';
import { PortsService } from '../../kernel/ports/ports';
import { StorageService, type ObjectRef } from '../../kernel/storage/storage.service';
import { MINUTE } from '../../kernel/util/time';
import { SNIFF_BYTES, detectType } from './ffmpeg/sniff';
import { focusOf } from './media-views';
import { ASSET_RIGHTS, type AssetRightsPort, type ImageView, type MediaAssetView } from './media.types';
import { FileAccessService } from './upload/file-access.service';
import { FileInspector, type FileToInspect } from './upload/inspector';
import { IntakeService, factsOf, masterObject, objectOf, pictureObject } from './upload/intake.service';
import { UploadsService } from './upload/uploads.service';
import { EMPTY_REPORT, readReport, writeReport, type StoredFacts } from './upload/validation';

/** Files of an episode that are made from a cut. They come and go with it. */
export const ROLES_OF_CUT = ['SPRITE_SHEET', 'THUMBNAIL_VTT', 'PREVIEW_CLIP'] as const;
/** The same with the poster, when it is a frame of the cut. A poster that a person chose belongs to no cut. */
const MADE_FROM_CUT = {
  OR: [{ role: { in: [...ROLES_OF_CUT] } }, { role: 'POSTER', videoAssetId: { not: null } }],
} satisfies Prisma.EpisodeAssetWhereInput;
/** Why a cut of a removed master cannot be played or packaged again. */
export const SOURCE_REMOVED = 'The master file was removed';

/** Largest generated file per kind, and the types a provider may answer with. */
const GENERATED: Readonly<Record<GeneratedFile['kind'], { maxBytes: number; types: readonly string[] }>> = {
  VIDEO: { maxBytes: 5 * 1024 ** 3, types: ['video/mp4', 'video/quicktime'] },
  AUDIO: {
    maxBytes: 512 * 1024 ** 2,
    types: ['audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/flac'],
  },
  IMAGE: { maxBytes: 50 * 1024 ** 2, types: ['image/png', 'image/jpeg', 'image/webp', 'image/avif'] },
};
const IMPORT_TIMEOUT_MS = 9 * MINUTE;
/** The checks have not come to an end yet. */
const UNCHECKED: readonly MediaStatus[] = ['UPLOADED', 'VALIDATING'];
const OWN_WORK: MediaRightsInput = { rightsType: 'ORIGINAL_AI', territories: [] };

/** What a model made: behind the address the provider gave, or as bytes, which are read when they are needed. */
export interface GeneratedFile {
  /** Chosen by the caller, and the same in every try to bring this file in. */
  id: string;
  url?: string;
  bytes?: () => Promise<Buffer>;
  allowedHosts: readonly string[];
  kind: 'VIDEO' | 'AUDIO' | 'IMAGE';
  projectId: string | null;
  isTest: boolean;
}

/** A file that our own pipeline made from files that were already checked. */
export interface DerivedFile {
  /** Set when objects are stored under this id already. */
  id?: string;
  kind: MediaKind;
  ref: ObjectRef;
  mimeType: string;
  sha256: string;
  sizeBytes: number;
  durationMs?: number;
  width?: number;
  height?: number;
  facts?: StoredFacts;
  /** What a person finds in his downloads. */
  filename?: string;
}

/** A file in storage that has no row yet: its small pictures are named after its id. */
export type StoredFile = DerivedFile & { id: string; facts: StoredFacts };

@Injectable()
export class MediaAssetsService {
  /** Pictures that are known to be public. They are never withdrawn one by one, so the answer stays true. */
  private readonly published = new Set<string>();
  /** Pictures without a file, which the log has named already. */
  private readonly lost = new Set<string>();
  private readonly logger = new Logger('Media');

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
    private readonly crypto: CryptoService,
    private readonly storage: StorageService,
    private readonly jobs: JobsService,
    private readonly http: SafeHttpClient,
    private readonly ports: PortsService,
    private readonly uploads: UploadsService,
    private readonly intake: IntakeService,
    private readonly access: FileAccessService,
    private readonly inspector: FileInspector,
  ) {}

  createUpload(actor: UserActor, req: CreateUploadRequest): Promise<UploadSession> {
    return this.uploads.create(actor, req);
  }

  completeUpload(actor: UserActor, uploadId: string, parts: CompleteUploadRequest): Promise<void> {
    return this.uploads.complete(actor, uploadId, parts);
  }

  /**
   * A result of a model. It passes the same checks as an upload before this returns. UPLOAD_REJECTED names the cause when
   * it does not.
   *
   * Every other error is about this computer or the line. The same call with the same `id` then goes on where this one
   * stopped, and does not fetch a file again that is here already. With `isLastAttempt` nobody will call again: a file
   * that still cannot be checked is refused.
   */
  async importGenerated(
    file: GeneratedFile,
    { isLastAttempt, signal }: { isLastAttempt: boolean; signal: AbortSignal },
  ): Promise<MediaAssetView> {
    if (!(await this.isFetched(file.id))) await this.fetchGenerated(file);
    await this.intake.process(file.id, {
      isLastAttempt,
      signal: AbortSignal.any([signal, AbortSignal.timeout(IMPORT_TIMEOUT_MS)]),
    });
    const asset = await this.prisma.mediaAsset.findUniqueOrThrow({ where: { id: file.id } });
    return viewOf(requireUsable(asset));
  }

  /** An earlier try has checked this file, or left it in quarantine. */
  private async isFetched(id: string): Promise<boolean> {
    const asset = await this.prisma.mediaAsset.findUnique({ where: { id } });
    if (!asset) return false;
    return !UNCHECKED.includes(asset.status) || (await this.storage.head(objectOf(asset))) !== null;
  }

  private async fetchGenerated({
    id,
    url,
    bytes,
    allowedHosts,
    kind,
    projectId,
    isTest,
  }: GeneratedFile): Promise<void> {
    const ref: ObjectRef = { bucket: 'quarantine', key: `g/${id}` };
    const { maxBytes, types } = GENERATED[kind];
    let stored: { sizeBytes: number; contentType: string };
    if (url !== undefined && bytes === undefined) {
      stored = await this.http.download(url, ref, {
        allowedHosts,
        timeoutMs: IMPORT_TIMEOUT_MS,
        maxBytes,
        contentTypes: types,
      });
    } else if (bytes !== undefined && url === undefined) {
      const content = await bytes();
      const contentType = typeOfBytes(content, types);
      stored = { ...(await this.storage.put(ref, content, { contentType })), contentType };
    } else {
      throw new Error('A generated file has an address or bytes');
    }
    const file = { mimeType: stored.contentType, sizeBytes: stored.sizeBytes };
    await this.prisma.inTransaction(async (tx) => {
      const { count } = await tx.mediaAsset.createMany({
        data: {
          ...file,
          id,
          kind,
          status: 'UPLOADED',
          storageDriver: this.driver,
          bucket: ref.bucket,
          objectKey: ref.key,
          projectId,
          rightsType: OWN_WORK.rightsType,
          isTest,
          createdAt: this.clock.now(),
        },
        skipDuplicates: true,
      });
      if (count > 0) await this.rights.record(tx, id, OWN_WORK, null);
      // The row is older than this copy: the first one was lost.
      else await tx.mediaAsset.updateMany({ where: { id, status: { in: [...UNCHECKED] } }, data: file });
    });
  }

  /** FILE_QUARANTINED when the file is not READY. */
  async requireReady(assetId: string, tx?: Tx): Promise<MediaAssetView> {
    const asset = await (tx ?? this.prisma).mediaAsset.findFirst({ where: { id: assetId, deletedAt: null } });
    if (!asset) throw notFound('asset');
    if (asset.status !== 'READY') throw new AppError('FILE_QUARANTINED');
    return viewOf(asset);
  }

  async views(assetIds: readonly string[]): Promise<Map<string, MediaAssetView>> {
    const rows = await this.prisma.mediaAsset.findMany({
      where: { id: { in: [...assetIds] }, deletedAt: null },
    });
    return new Map(rows.map((row) => [row.id, viewOf(row)]));
  }

  async signedReadUrl(assetId: string, ttlSeconds: number): Promise<string> {
    const asset = await this.prisma.mediaAsset.findFirst({ where: { id: assetId, deletedAt: null } });
    if (!asset) throw notFound('asset');
    if (asset.status !== 'READY') throw new AppError('FILE_QUARANTINED');
    return this.storage.presignDownload(objectOf(asset), { ttlSeconds });
  }

  /**
   * Pictures for viewers (poster, cover): stable addresses. Unknown, deleted and unfinished files are missing, and so is
   * a picture whose file is gone from the storage: a page of twenty series must not fail because of one cover.
   */
  async images(assetIds: readonly string[], maxWidth = 720): Promise<Map<string, ImageView>> {
    if (assetIds.length === 0) return new Map();
    const rows = await this.prisma.mediaAsset.findMany({
      where: { id: { in: [...assetIds] }, kind: 'IMAGE', status: 'READY', deletedAt: null },
      select: { id: true, validationReport: true, focus: true },
    });
    const views = await Promise.all(
      rows.map(async (row): Promise<[string, ImageView] | null> => {
        const { pictures = [], dominantColor = null } = readReport(row.validationReport).facts;
        const picture = pictures.find(({ width }) => width >= maxWidth) ?? pictures.at(-1);
        if (!picture) return null;
        if (!(await this.isPublished(row.id, picture.width))) return null;
        const url = `${this.config.get('PUBLIC_MEDIA_URL')}/public/${pictureObject('public', row.id, picture.width).key}`;
        return [row.id, { url, ...picture, dominantColor, focus: focusOf(row.focus) }];
      }),
    );
    return new Map(views.filter((view) => view !== null));
  }

  /** The file, when this person may reach it. NOT_FOUND otherwise. */
  async requireAccess(
    actor: UserActor,
    assetId: string,
    permissions: readonly PermissionName[],
  ): Promise<MediaAssetView> {
    return viewOf(await this.access.require(actor, assetId, permissions));
  }

  /** `rights` owns the record, this module the short copy of its type in the list of files. */
  async setRightsType(tx: Tx, assetId: string, rightsType: RightsType): Promise<void> {
    await tx.mediaAsset.update({ where: { id: assetId }, data: { rightsType, updatedAt: this.clock.now() } });
  }

  /** How people call these files: the name they were uploaded with. */
  async names(assetIds: readonly string[]): Promise<Map<string, string>> {
    const rows = await this.prisma.mediaAsset.findMany({
      where: { id: { in: [...assetIds] }, originalFilename: { not: null } },
      select: { id: true, originalFilename: true },
    });
    return new Map(rows.map(({ id, originalFilename }) => [id, originalFilename!]));
  }

  /**
   * Every file an episode needs: the source of the current cut, the sources of its tracks, its poster and stems.
   * Pictures and the clip made from the cut contain nothing but its source, which is in the list already.
   */
  async ofEpisode(episodeId: string): Promise<string[]> {
    const episode = await this.prisma.episode.findUnique({
      where: { id: episodeId },
      select: { currentVideoAsset: { select: { sourceAssetId: true, contentHash: true } } },
    });
    const cut = episode?.currentVideoAsset;
    const tracks = {
      where: {
        episodeId,
        state: { notIn: ['SUPERSEDED' as const, 'QC_FAILED' as const] },
        videoAsset: { contentHash: cut?.contentHash ?? '' },
      },
    };
    const [files, audio, subtitles] = await Promise.all([
      this.prisma.episodeAsset.findMany({
        where: { episodeId, isCurrent: true, NOT: MADE_FROM_CUT },
        select: { assetId: true },
      }),
      this.prisma.audioTrack.findMany({ ...tracks, select: { sourceAssetId: true } }),
      this.prisma.subtitleTrack.findMany({ ...tracks, select: { assetId: true } }),
    ]);
    const ids = [
      cut?.sourceAssetId,
      ...files.map(({ assetId }) => assetId),
      ...audio.map(({ sourceAssetId }) => sourceAssetId),
      ...subtitles.map(({ assetId }) => assetId),
    ];
    return [...new Set(ids.filter((id) => id !== null && id !== undefined))];
  }

  /**
   * Episodes that use or used one of these files: as the source of a cut, of a track, or as one of their files.
   * `ofEpisode` says which of them still need it.
   */
  async episodesWith(assetIds: readonly string[]): Promise<string[]> {
    if (assetIds.length === 0) return [];
    const ids = [...assetIds];
    const rows = await this.prisma.$queryRaw<{ episode_id: string }[]>`
      SELECT episode_id FROM video_assets WHERE source_asset_id = ANY(${ids}::uuid[])
      UNION SELECT episode_id FROM audio_tracks WHERE source_asset_id = ANY(${ids}::uuid[])
      UNION SELECT episode_id FROM subtitle_tracks WHERE asset_id = ANY(${ids}::uuid[])
      UNION SELECT episode_id FROM episode_assets WHERE asset_id = ANY(${ids}::uuid[])`;
    return rows.map(({ episode_id }) => episode_id).sort();
  }

  /**
   * Stores a picture that our pipeline took from a checked video the way an uploaded one is stored: a clean copy without
   * metadata and small pictures. `directory` is empty except for the file. Give the result to `addDerived`, which makes
   * the row, or to `discard`.
   */
  storePicture(
    picture: { file: string; directory: string; mimeType: 'image/jpeg' },
    signal: AbortSignal,
  ): Promise<StoredFile> {
    return this.storeChecked({ ...picture, kind: 'IMAGE' }, signal);
  }

  /**
   * Stores a film that our pipeline joined, after the checks an uploaded one passes: it is read to its end once.
   * `directory` takes its small picture. `announce` hears the names of the files before the first one is written, and
   * writes them down for the case that this process is killed. Give the result to `addFilm`, which makes the row, or to
   * `discard`.
   */
  storeVideo(
    video: { file: string; directory: string; mimeType: 'video/mp4' },
    signal: AbortSignal,
    announce: (stored: StoredFile) => Promise<void>,
  ): Promise<StoredFile> {
    return this.storeChecked({ ...video, kind: 'VIDEO', isBackground: true }, signal, announce);
  }

  /**
   * Stores a subtitle file that our pipeline wrote, after the checks an uploaded one passes. `directory` is empty except
   * for the file. Give the result to `addDerived`, which makes the row, or to `discard`.
   */
  storeSubtitles(
    subtitles: { file: string; directory: string; mimeType: 'application/x-subrip' },
    signal: AbortSignal,
  ): Promise<StoredFile> {
    return this.storeChecked({ ...subtitles, kind: 'SUBTITLE' }, signal);
  }

  private async storeChecked(
    input: Omit<FileToInspect, 'isUpload'>,
    signal: AbortSignal,
    announce?: (stored: StoredFile) => Promise<void>,
  ): Promise<StoredFile> {
    const id = this.crypto.newId();
    const inspected = await this.inspector.inspect({ ...input, isUpload: false }, [], signal);
    const { sha256, sizeBytes } = await this.inspector.hash(inspected.file);
    const stored: StoredFile = {
      id,
      kind: input.kind,
      ref: masterObject(id, sha256),
      mimeType: inspected.mimeType,
      sha256,
      sizeBytes,
      ...(inspected.durationMs === null ? {} : { durationMs: inspected.durationMs }),
      ...(inspected.width === null ? {} : { width: inspected.width }),
      ...(inspected.height === null ? {} : { height: inspected.height }),
      facts: factsOf(inspected),
    };
    // The last moment to stop. From here on the storage writes to its end.
    signal.throwIfAborted();
    await announce?.(stored);
    try {
      await this.intake.store(id, inspected, sha256);
    } catch (error) {
      // The id is new every time, so nobody would ever find or overwrite what is there already.
      await this.discard(stored).catch(() => {});
      throw error;
    }
    return stored;
  }

  /** Nobody used it, and no row names it. */
  async discard({ id, ref, facts }: Pick<StoredFile, 'id' | 'ref' | 'facts'>): Promise<void> {
    for (const { width } of facts.pictures ?? [])
      await this.storage.delete(pictureObject('private', id, width));
    await this.storage.delete(ref);
  }

  /**
   * Row for a file that a render job made from `source`. It has the rights of its source, because it contains nothing
   * else.
   */
  async addDerived(
    tx: Tx,
    source: { id: string; projectId: string | null; isTest: boolean },
    file: DerivedFile,
  ): Promise<string> {
    const known = await tx.mediaAsset.findUnique({
      where: { bucket_objectKey: { bucket: file.ref.bucket, objectKey: file.ref.key } },
      select: { id: true },
    });
    if (known) return known.id;
    const rights = await this.rights.ofAsset(source.id);
    const id = await this.addReady(tx, file, {
      projectId: source.projectId,
      isTest: source.isTest,
      rightsType: rights?.rightsType ?? 'UNKNOWN',
      ...(file.filename === undefined ? {} : { originalFilename: file.filename }),
    });
    if (rights && rights.rightsType !== 'UNKNOWN') {
      const { rightsType, licensor, licenseRef, territories, startsAt, endsAt, documentAssetId } = rights;
      await this.rights.record(
        tx,
        id,
        {
          rightsType,
          territories,
          ...(licensor === null ? {} : { licensor }),
          ...(licenseRef === null ? {} : { licenseRef }),
          ...(startsAt === null ? {} : { startsAt }),
          ...(endsAt === null ? {} : { endsAt }),
          ...(documentAssetId === null ? {} : { documentAssetId }),
        },
        null,
      );
    }
    return id;
  }

  /**
   * Row for a film that was joined from takes of our own models. It has one rights record, so takes with other rights
   * are refused. One test take makes it a test film.
   */
  async addFilm(
    tx: Tx,
    film: { projectId: string; filename: string; takeAssetIds: readonly string[] },
    file: StoredFile,
  ): Promise<string> {
    const ids = [...new Set(film.takeAssetIds)];
    const takes = await tx.mediaAsset.findMany({
      where: { id: { in: ids } },
      select: { isTest: true, rightsType: true },
    });
    if (takes.length < ids.length || takes.some(({ rightsType }) => rightsType !== OWN_WORK.rightsType)) {
      throw new PermanentJobError('RIGHTS_DIFFER', 'The takes do not have the same rights');
    }
    const id = await this.addReady(tx, file, {
      projectId: film.projectId,
      originalFilename: film.filename,
      isTest: takes.some(({ isTest }) => isTest),
      rightsType: OWN_WORK.rightsType,
    });
    await this.rights.record(tx, id, OWN_WORK, null);
    return id;
  }

  /** Row for a stored file that was checked before. */
  private async addReady(
    tx: Tx,
    file: DerivedFile,
    owner: { projectId: string | null; isTest: boolean; rightsType: RightsType; originalFilename?: string },
  ): Promise<string> {
    const id = file.id ?? this.crypto.newId();
    await tx.mediaAsset.create({
      data: {
        ...owner,
        id,
        kind: file.kind,
        status: 'READY',
        storageDriver: this.driver,
        bucket: file.ref.bucket,
        objectKey: file.ref.key,
        contentSha256: file.sha256,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        durationMs: file.durationMs ?? null,
        width: file.width ?? null,
        height: file.height ?? null,
        scanStatus: 'NOT_SCANNED',
        validationReport: writeReport({ ...EMPTY_REPORT, facts: file.facts ?? {} }),
        createdAt: this.clock.now(),
      },
    });
    return id;
  }

  /**
   * Takes a file away for good, with every package made from it. For takedowns and deleted files. Its cuts and tracks
   * end in the same step, so no check counts them and nobody chooses them again.
   */
  async remove(tx: Tx, assetId: string): Promise<void> {
    const made = await tx.episodeAsset.findMany({
      where: { ...MADE_FROM_CUT, videoAsset: { sourceAssetId: assetId } },
      select: { assetId: true },
    });
    const now = this.clock.now();
    await tx.videoAsset.updateMany({
      where: { sourceAssetId: assetId, status: { not: 'FAILED' } },
      data: { status: 'FAILED', failedReason: SOURCE_REMOVED },
    });
    const ended = { state: { not: 'SUPERSEDED' as const } };
    const superseded = { state: 'SUPERSEDED' as const };
    await tx.audioTrack.updateMany({ where: { sourceAssetId: assetId, ...ended }, data: superseded });
    await tx.subtitleTrack.updateMany({ where: { assetId, ...ended }, data: superseded });
    for (const id of new Set([assetId, ...made.map((file) => file.assetId)])) {
      const { count } = await tx.mediaAsset.updateMany({
        where: { id, status: { not: 'DELETED' } },
        data: { status: 'DELETED', deletedAt: now, updatedAt: now },
      });
      if (count > 0) await this.jobs.enqueue('media.purge', { assetId: id }, { tx, dedupeKey: id });
    }
  }

  /** Copies a small picture to the public bucket, the first time somebody is going to see it. */
  /** False when the storage does not have the file. The log says so once, not on every page. */
  private async isPublished(assetId: string, width: number): Promise<boolean> {
    try {
      await this.publish(assetId, width);
      this.lost.delete(assetId);
      return true;
    } catch (error) {
      if (!isAppError(error, 'NOT_FOUND')) throw error;
      if (!this.lost.has(assetId)) this.logger.warn(`The file of picture ${assetId} is not in the storage`);
      if (this.lost.size >= 10_000) this.lost.clear();
      this.lost.add(assetId);
      return false;
    }
  }

  private async publish(assetId: string, width: number): Promise<void> {
    const target = pictureObject('public', assetId, width);
    if (this.published.has(target.key)) return;
    if (!(await this.storage.head(target)))
      await this.storage.copy(pictureObject('private', assetId, width), target);
    if (this.published.size >= 50_000) this.published.clear();
    this.published.add(target.key);
  }

  private get driver() {
    return this.config.get('STORAGE_DRIVER') === 'r2' ? ('R2' as const) : ('LOCAL' as const);
  }

  private get rights(): AssetRightsPort {
    return this.ports.require<AssetRightsPort>(ASSET_RIGHTS);
  }
}

/** READY, or the error that says what is wrong with the file. */
export function requireUsable(asset: MediaAsset): MediaAsset {
  if (asset.status === 'REJECTED') {
    throw new AppError('UPLOAD_REJECTED', {
      reason: readReport(asset.validationReport).rejection?.message ?? 'The file was rejected',
    });
  }
  if (asset.status !== 'READY') throw new AppError('FILE_QUARANTINED');
  return asset;
}

export const viewOf = (asset: MediaAsset): MediaAssetView => ({
  id: asset.id,
  kind: asset.kind,
  status: asset.status,
  mimeType: asset.mimeType,
  sha256: asset.contentSha256,
  sizeBytes: asset.sizeBytes === null ? null : Number(asset.sizeBytes),
  durationMs: asset.durationMs,
  width: asset.width,
  height: asset.height,
  projectId: asset.projectId,
  isTest: asset.isTest,
});

function typeOfBytes(bytes: Buffer, types: readonly string[]): string {
  const detected = detectType(bytes.subarray(0, SNIFF_BYTES));
  if (!types.includes(detected))
    throw new AppError('UPLOAD_REJECTED', { reason: `The content is ${detected}` });
  return detected;
}
