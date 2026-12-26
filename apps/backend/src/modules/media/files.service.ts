import {
  type MediaAccessUrl,
  type MediaAsset as MediaAssetDetail,
  type MediaAssetSummary,
  type Page,
  type RouteQuery,
  type routes,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { MediaAsset, Prisma } from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { PortsService } from '../../kernel/ports/ports';
import { StorageService } from '../../kernel/storage/storage.service';
import { decodeCursor, toPage } from '../../kernel/util/pagination';
import { addMs, iso } from '../../kernel/util/time';
import { focusOf } from './media-views';
import { ASSET_RIGHTS, type AssetRightsPort } from './media.types';
import { READ_PERMISSIONS } from './permissions';
import { FileAccessService } from './upload/file-access.service';
import { objectOf, pictureObject } from './upload/intake.service';
import { readReport } from './upload/validation';

type ListQuery = RouteQuery<typeof routes.media.listAssets>;
type Use = MediaAssetDetail['uses'][number];

const THUMBNAIL_TTL_SECONDS = 3600;
/** Long enough to watch a film, short enough that a copied link is dead tomorrow. */
const ACCESS_TTL_SECONDS = 4 * 3600;
/** A popular file can have thousands of uses. The list shows that it is in use and where to look. */
const USES_PER_KIND = 20;

/** Endings a phone or a player needs to open a downloaded file. */
const FILE_ENDINGS: Readonly<Record<string, string>> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/mpeg': 'mp3',
  'audio/aac': 'aac',
  'audio/flac': 'flac',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'text/vtt': 'vtt',
  'application/x-subrip': 'srt',
  'application/pdf': 'pdf',
};

/** Every relation that means "somebody uses this file". The own rights record is not a use. */
const USED_BY = [
  'seriesPosters',
  'seriesCovers',
  'episodePosters',
  'episodeAssets',
  'videoAssetSources',
  'audioTrackSources',
  'subtitleTrackFiles',
  'characterReferences',
  'locationReferences',
  'sceneReferences',
  'shotReferences',
  'storyboardFrames',
  'generationResults',
  'voiceProfileSamples',
  'voiceConsentDocs',
  'likenessReleaseDocs',
  'copyrightRecordDocs',
  'dataRequestExports',
  'brandAssets',
  'brandBooks',
  'identitySheets',
  'identityChecks',
  'seoImages',
  'editorialHeroes',
  'expenseDocuments',
  'financeImports',
] as const satisfies readonly (keyof Prisma.MediaAssetWhereInput)[];
const UNUSED = Object.fromEntries(
  USED_BY.map((relation) => [relation, { none: {} }]),
) as Prisma.MediaAssetWhereInput;

const EPISODE = { select: { episodeNumber: true, series: { select: { slug: true } } } } as const;
const take = USES_PER_KIND;

/** Stored files for staff: lists, details and private links. */
@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly ports: PortsService,
    private readonly access: FileAccessService,
  ) {}

  async list(actor: UserActor, query: ListQuery): Promise<Page<MediaAssetSummary>> {
    const { sort, limit } = query;
    const field = sort.replace(/^-/, '') as 'createdAt' | 'sizeBytes';
    const direction = sort.startsWith('-') ? 'desc' : 'asc';
    const rows = await this.prisma.mediaAsset.findMany({
      where: {
        deletedAt: null,
        AND: [
          await this.access.filter(actor, READ_PERMISSIONS),
          filterOf(query),
          after(query.cursor, field, direction),
        ],
        // Every stored file has a size. Without one a row has no place in this order.
        ...(field === 'sizeBytes' ? { sizeBytes: { not: null } } : {}),
      },
      orderBy: [{ [field]: direction }, { id: direction }],
      take: limit + 1,
    });
    const items = new Map<string, MediaAssetSummary>();
    for (const row of rows.slice(0, limit)) items.set(row.id, await this.summary(row));
    return toPage(
      rows,
      limit,
      (row) => [field === 'createdAt' ? iso(row.createdAt) : Number(row.sizeBytes), row.id],
      (row) => items.get(row.id)!,
    );
  }

  async get(actor: UserActor, assetId: string): Promise<MediaAssetDetail> {
    return this.detail(await this.access.require(actor, assetId, READ_PERMISSIONS));
  }

  async accessUrl(
    actor: UserActor,
    assetId: string,
    disposition: 'INLINE' | 'ATTACHMENT',
  ): Promise<MediaAccessUrl> {
    const asset = await this.access.require(actor, assetId, READ_PERMISSIONS);
    if (asset.status === 'PENDING_UPLOAD')
      throw new AppError('INVALID_STATE', { currentState: asset.status });
    if (asset.status !== 'READY') throw new AppError('FILE_QUARANTINED');
    const url = await this.storage.presignDownload(objectOf(asset), {
      ttlSeconds: ACCESS_TTL_SECONDS,
      ...(disposition === 'ATTACHMENT' ? { filename: asset.originalFilename ?? nameOf(asset) } : {}),
    });
    await this.prisma.inTransaction(async (tx) => {
      this.audit.record(tx, {
        action: 'media.asset.open',
        entityType: 'media_asset',
        entityId: asset.id,
        after: { disposition },
      });
    });
    return { url, expiresAt: iso(addMs(this.clock.now(), ACCESS_TTL_SECONDS * 1000)) };
  }

  async summary(asset: MediaAsset): Promise<MediaAssetSummary> {
    const pictures = readReport(asset.validationReport).facts.pictures ?? [];
    const thumbnail = asset.status === 'READY' ? pictures[0] : undefined;
    return {
      id: asset.id,
      kind: asset.kind,
      status: asset.status,
      mimeType: asset.mimeType,
      originalFilename: asset.originalFilename,
      sizeBytes: asset.sizeBytes === null ? null : Number(asset.sizeBytes),
      durationMs: asset.durationMs,
      width: asset.width,
      height: asset.height,
      projectId: asset.projectId,
      rightsType: asset.rightsType,
      scanStatus: asset.scanStatus,
      isTest: asset.isTest,
      thumbnailUrl: thumbnail
        ? await this.storage.presignDownload(pictureObject('private', asset.id, thumbnail.width), {
            ttlSeconds: THUMBNAIL_TTL_SECONDS,
          })
        : null,
      createdAt: iso(asset.createdAt),
    };
  }

  private async detail(asset: MediaAsset): Promise<MediaAssetDetail> {
    const report = readReport(asset.validationReport);
    const [summary, rights, uses] = await Promise.all([
      this.summary(asset),
      this.ports.find<AssetRightsPort>(ASSET_RIGHTS)?.ofAsset(asset.id) ?? null,
      this.uses(asset.id),
    ]);
    return {
      ...summary,
      storageDriver: asset.storageDriver,
      uploadedById: asset.uploadedById,
      validation: report.checks,
      rejectionReason: asset.status === 'REJECTED' ? (report.rejection?.message ?? null) : null,
      rights,
      ...(asset.kind === 'IMAGE' ? { focus: focusOf(asset.focus) } : {}),
      uses,
      updatedAt: iso(asset.updatedAt),
    };
  }

  private async uses(assetId: string): Promise<Use[]> {
    const name = { select: { id: true, name: true }, take } as const;
    const row = await this.prisma.mediaAsset.findUniqueOrThrow({
      where: { id: assetId },
      select: {
        seriesPosters: { select: { id: true, slug: true }, take },
        seriesCovers: { select: { id: true, slug: true }, take },
        episodePosters: { select: { id: true, ...EPISODE.select }, take },
        episodeAssets: { select: { episodeId: true, role: true, episode: EPISODE }, take },
        videoAssetSources: { select: { id: true, encodeVersion: true, episode: EPISODE }, take },
        audioTrackSources: {
          select: { id: true, languageCode: true, version: true, episode: EPISODE },
          take,
        },
        subtitleTrackFiles: {
          select: { id: true, languageCode: true, version: true, episode: EPISODE },
          take,
        },
        characterReferences: { select: { character: { select: { id: true, name: true } } }, take },
        locationReferences: { select: { location: { select: { id: true, name: true } } }, take },
        sceneReferences: {
          select: { scene: { select: { id: true, sceneNumber: true, episode: EPISODE } } },
          take,
        },
        shotReferences: { select: { shot: { select: { id: true, shotNumber: true } } }, take },
        storyboardFrames: { select: { storyboardId: true, position: true }, take },
        voiceProfileSamples: name,
        voiceConsentDocs: { select: { id: true, personName: true }, take },
        likenessReleaseDocs: { select: { id: true, personName: true }, take },
        copyrightRecordDocs: { select: { id: true, licenseRef: true }, take },
        identitySheets: { select: { character: { select: { id: true, name: true } } }, take },
        brandAssets: { select: { id: true, title: true }, take },
        seoImages: { select: { id: true, metaTitle: true }, take },
      },
    });
    const use = (
      entityType: Use['entityType'],
      entityId: string,
      label: string,
      role: Use['role'] = null,
    ): Use => ({
      entityType,
      entityId,
      label,
      role,
    });
    return [
      ...row.seriesPosters.map(({ id, slug }) => use('SERIES', id, `${slug}, poster`)),
      ...row.seriesCovers.map(({ id, slug }) => use('SERIES', id, `${slug}, cover`)),
      // Most posters are also a file of their episode, which the next line lists.
      ...row.episodePosters
        .filter(
          ({ id }) => !row.episodeAssets.some((item) => item.episodeId === id && item.role === 'POSTER'),
        )
        .map((episode) => use('EPISODE', episode.id, episodeLabel(episode), 'POSTER')),
      ...row.episodeAssets.map((item) =>
        use('EPISODE', item.episodeId, episodeLabel(item.episode), item.role),
      ),
      ...row.videoAssetSources.map((item) =>
        use('VIDEO_ASSET', item.id, `${episodeLabel(item.episode)}, encode ${item.encodeVersion}`),
      ),
      ...row.audioTrackSources.map((item) =>
        use('AUDIO_TRACK', item.id, `${episodeLabel(item.episode)}, ${item.languageCode} v${item.version}`),
      ),
      ...row.subtitleTrackFiles.map((item) =>
        use(
          'SUBTITLE_TRACK',
          item.id,
          `${episodeLabel(item.episode)}, ${item.languageCode} v${item.version}`,
        ),
      ),
      ...row.characterReferences.map(({ character }) => use('CHARACTER', character.id, character.name)),
      ...row.identitySheets.map(({ character }) =>
        use('CHARACTER', character.id, `${character.name}, identity sheet`),
      ),
      ...row.locationReferences.map(({ location }) => use('LOCATION', location.id, location.name)),
      ...row.sceneReferences.map(({ scene }) =>
        use('SCENE', scene.id, `${episodeLabel(scene.episode)}, scene ${scene.sceneNumber}`),
      ),
      ...row.shotReferences.map(({ shot }) => use('SHOT', shot.id, `Shot ${shot.shotNumber}`)),
      ...row.storyboardFrames.map((item) => use('STORYBOARD', item.storyboardId, `Frame ${item.position}`)),
      ...row.voiceProfileSamples.map(({ id, name: voice }) => use('VOICE', id, voice)),
      ...row.voiceConsentDocs.map((item) =>
        use('RIGHTS_RECORD', item.id, `Voice consent of ${item.personName}`),
      ),
      ...row.likenessReleaseDocs.map((item) =>
        use('RIGHTS_RECORD', item.id, `Release of ${item.personName}`),
      ),
      ...row.copyrightRecordDocs.map((item) => use('RIGHTS_RECORD', item.id, item.licenseRef ?? 'Licence')),
      ...row.brandAssets.map((item) => use('BRAND', item.id, item.title)),
      ...row.seoImages.map((item) => use('SEO', item.id, item.metaTitle)),
    ];
  }
}

/** Generated files have no name of their own. The end of the id tells two clips of one minute apart, its start is a time. */
const nameOf = ({ id, mimeType }: Pick<MediaAsset, 'id' | 'mimeType'>): string => {
  const ending = FILE_ENDINGS[mimeType];
  return `dastovia-${id.slice(-8)}${ending ? `.${ending}` : ''}`;
};

const episodeLabel = ({ episodeNumber, series }: { episodeNumber: number; series: { slug: string } }) =>
  `${series.slug}, episode ${episodeNumber}`;

function filterOf(query: ListQuery): Prisma.MediaAssetWhereInput {
  const { kind, status, scanStatus, rightsType, role, projectId, seriesId, episodeId, orphaned, q } = query;
  const isInEpisode = role !== undefined || episodeId !== undefined || seriesId !== undefined;
  return {
    ...(kind ? { kind: { in: kind } } : {}),
    ...(status ? { status: { in: status } } : {}),
    ...(scanStatus ? { scanStatus: { in: scanStatus } } : {}),
    ...(rightsType ? { rightsType: { in: rightsType } } : {}),
    ...(projectId ? { projectId } : {}),
    ...(q ? { originalFilename: { contains: q, mode: 'insensitive' } } : {}),
    ...(isInEpisode
      ? {
          episodeAssets: {
            some: {
              ...(role ? { role: { in: role } } : {}),
              ...(episodeId ? { episodeId } : {}),
              ...(seriesId ? { episode: { seriesId } } : {}),
            },
          },
        }
      : {}),
    ...(orphaned === undefined ? {} : orphaned ? { AND: [UNUSED] } : { NOT: UNUSED }),
  };
}

/** Rows behind the cursor, for a date or a number. */
function after(
  cursor: string | undefined,
  field: 'createdAt' | 'sizeBytes',
  direction: 'asc' | 'desc',
): Prisma.MediaAssetWhereInput {
  const position = decodeCursor(cursor);
  if (!position) return {};
  const at = field === 'createdAt' ? new Date(String(position[0])) : Number(position[0]);
  if (Number.isNaN(Number(at))) {
    throw new AppError('VALIDATION_FAILED', [
      { path: 'query.cursor', code: 'custom', message: 'The cursor is not valid' },
    ]);
  }
  const op = direction === 'asc' ? 'gt' : 'lt';
  return { OR: [{ [field]: { [op]: at } }, { [field]: at, id: { [op]: position[1] } }] };
}
