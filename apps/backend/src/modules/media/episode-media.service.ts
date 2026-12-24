import type {
  MediaAudioTrack,
  MediaEpisode,
  MediaSubtitleTrack,
  MediaVideoAsset,
  PermissionName,
  RenderJob,
  RouteBody,
  routes,
} from '@platform/contracts';
import { permissionScope } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { MediaAsset, MediaKind, StreamDriver, VideoAsset } from '@prisma/client';
import { AppError, isAppError, notFound } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import type { UserActor } from '../../kernel/context/actor';
import { OutboxService } from '../../kernel/events/outbox.service';
import { PortsService, USER_DIRECTORY, type UserDirectoryPort } from '../../kernel/ports/ports';
import { StaffOperationsService } from '../../kernel/staff-operations/staff-operations.service';
import { FilesService } from './files.service';
import { ROLES_OF_CUT, requireUsable } from './media-assets.service';
import { EPISODE_DIRECTORY, type EpisodeDirectoryPort, type EpisodeMediaFacts } from './media.types';
import {
  WITH_RENDER_TITLES,
  audioTrackView,
  renderJobView,
  subtitleTrackView,
  videoAssetView,
} from './media-views';
import { RenderService } from './render.service';
import { EpisodePictures } from './render/episode-pictures.service';
import { RenderRequests } from './render/render-requests.service';
import { TracksService } from './tracks.service';
import { FileAccessService } from './upload/file-access.service';
import { readReport } from './upload/validation';

type R = typeof routes.media;
type FileRole = RouteBody<R['setEpisodeFile']>['role'];

const EDIT = ['content.edit'] as const satisfies readonly PermissionName[];
/** Viewers get at least 720 pixels across (BR-1010). */
export const MIN_SOURCE_WIDTH = 720;

const KIND_OF_ROLE: Readonly<Record<FileRole, MediaKind>> = {
  POSTER: 'IMAGE',
  THUMBNAIL: 'IMAGE',
  DIALOGUE_STEM: 'AUDIO',
  MUSIC_EFFECTS_STEM: 'AUDIO',
  MUSIC_STEM: 'AUDIO',
  SFX_STEM: 'AUDIO',
  AMBIENCE_STEM: 'AUDIO',
  INTRO: 'VIDEO',
  OUTRO: 'VIDEO',
};

const WITH_RENDITIONS = { renditions: { orderBy: { height: 'desc' } } } as const;

/** Cuts, tracks and files of one episode, for staff. */
@Injectable()
export class EpisodeMediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
    private readonly audit: AuditService,
    private readonly operations: StaffOperationsService,
    private readonly outbox: OutboxService,
    private readonly ports: PortsService,
    private readonly access: FileAccessService,
    private readonly files: FilesService,
    private readonly tracks: TracksService,
    private readonly requests: RenderRequests,
    private readonly renders: RenderService,
    private readonly pictures: EpisodePictures,
  ) {}

  async get(
    actor: UserActor,
    episodeId: string,
    permissions: readonly PermissionName[],
  ): Promise<MediaEpisode> {
    await this.requireEpisode(actor, episodeId, permissions);
    return this.view(episodeId);
  }

  /**
   * The master of an uploaded episode. A file that this episode already had is not encoded again: its package becomes
   * the current one at once.
   */
  async setSource(actor: UserActor, episodeId: string, assetId: string): Promise<MediaVideoAsset> {
    await this.requireEpisode(actor, episodeId, EDIT);
    const { width } = await this.requireFile(actor, assetId, 'VIDEO', EDIT);
    if ((width ?? 0) < MIN_SOURCE_WIDTH) {
      throw new AppError('UPLOAD_REJECTED', {
        reason: `An episode needs a video of at least ${MIN_SOURCE_WIDTH} pixels across. This one has ${width}`,
      });
    }
    const streamDriver = this.streamDriver();
    return this.prisma.inTransaction((tx) =>
      this.operations.once(tx, async () => {
        const episode = await this.lockEpisode(tx, episodeId);
        const asset = await this.stillThere(tx, assetId);
        const known = await tx.videoAsset.findFirst({
          where: {
            episodeId,
            contentHash: asset.contentSha256,
            // Nothing is left of a cut whose file was removed, or that was replaced before its package was done.
            source: { deletedAt: null },
            NOT: { status: 'SUPERSEDED', readyAt: null },
          },
          orderBy: { encodeVersion: 'desc' },
        });
        const video = known
          ? await this.useAgain(tx, episode, known)
          : await this.addCut(tx, actor, episode, asset, streamDriver);
        if (!known) await this.requests.video(tx, video, episode.projectId);
        const replaced = await this.endOtherEncodes(tx, episodeId, video.id);
        await this.addOriginalSound(tx, episode, video, asset);
        await this.setFile(tx, episodeId, asset.id, 'MASTER_VIDEO', null, video.id);
        if (video.status === 'READY')
          await this.outbox.publish(tx, 'video.returned', { videoAssetId: video.id });
        this.audit.record(tx, {
          action: 'media.episode.set_source',
          entityType: 'episode',
          entityId: episodeId,
          before: { videoAssetId: episode.currentVideoAssetId },
          after: {
            videoAssetId: video.id,
            assetId: asset.id,
            ...(replaced.length > 0 ? { replacedVideoAssetIds: replaced } : {}),
          },
        });
        return this.videoView(tx, video.id, episodeId);
      }),
    );
  }

  async setEpisodeFile(
    actor: UserActor,
    episodeId: string,
    { role, assetId, ...rest }: RouteBody<R['setEpisodeFile']>,
    permissions: readonly PermissionName[],
  ): Promise<MediaEpisode> {
    const languageCode = rest.languageCode ?? null;
    await this.requireEpisode(actor, episodeId, permissions);
    const asset = await this.requireFile(actor, assetId, KIND_OF_ROLE[role], permissions);
    await this.prisma.inTransaction(async (tx) => {
      const { originalLanguageCode } = await this.lockEpisode(tx, episodeId);
      await this.stillThere(tx, asset.id);
      await this.setFile(tx, episodeId, asset.id, role, languageCode, null);
      // Every viewer gets the one poster of the episode. A poster for another language stays a file of it.
      const isForEveryone = languageCode === null || languageCode === originalLanguageCode;
      if (role === 'POSTER' && isForEveryone) {
        // A frame that was taken from the video makes room, in whatever language this poster is.
        await tx.episodeAsset.updateMany({
          where: { episodeId, role, videoAssetId: { not: null }, isCurrent: true },
          data: { isCurrent: false },
        });
        await this.episodes.setPoster(tx, episodeId, asset.id);
      }
      this.audit.record(tx, {
        action: 'media.episode.set_file',
        entityType: 'episode',
        entityId: episodeId,
        after: { role, assetId: asset.id, languageCode },
      });
    });
    return this.view(episodeId);
  }

  async addAudioTrack(
    actor: UserActor,
    episodeId: string,
    body: RouteBody<R['addEpisodeAudioTrack']>,
  ): Promise<MediaAudioTrack> {
    await this.requireEpisode(actor, episodeId, EDIT);
    const asset = await this.requireFile(actor, body.assetId, 'AUDIO', EDIT);
    return this.prisma.inTransaction((tx) =>
      this.operations.once(tx, async () => {
        const episode = await this.lockEpisode(tx, episodeId);
        if (body.kind === 'ORIGINAL' && body.languageCode !== episode.originalLanguageCode) {
          throw new AppError('VALIDATION_FAILED', [
            {
              path: 'body.kind',
              code: 'custom',
              message: `The original sound of this series is ${episode.originalLanguageCode}. Choose DUB`,
            },
          ]);
        }
        const { trackId } = await this.tracks.createVersion(tx, {
          type: 'AUDIO',
          episodeId,
          videoAssetId: null,
          languageCode: body.languageCode,
          kind: body.kind,
          label: body.label,
          sourceAssetId: asset.id,
          contentHash: asset.contentSha256!,
          isAiVoice: body.isAiVoice,
          isDefault: body.isDefault,
          localizationJobId: null,
        });
        this.audit.record(tx, {
          action: 'media.audio_track.add',
          entityType: 'audio_track',
          entityId: trackId,
          after: { episodeId, languageCode: body.languageCode, kind: body.kind, assetId: asset.id },
        });
        return audioTrackView(await tx.audioTrack.findUniqueOrThrow({ where: { id: trackId } }));
      }),
    );
  }

  async addSubtitleTrack(
    actor: UserActor,
    episodeId: string,
    body: RouteBody<R['addEpisodeSubtitleTrack']>,
  ): Promise<MediaSubtitleTrack> {
    await this.requireEpisode(actor, episodeId, EDIT);
    const asset = await this.requireFile(actor, body.assetId, 'SUBTITLE', EDIT);
    return this.prisma.inTransaction((tx) =>
      this.operations.once(tx, async () => {
        await this.lockEpisode(tx, episodeId);
        const { trackId } = await this.tracks.createVersion(tx, {
          type: 'SUBTITLE',
          episodeId,
          videoAssetId: null,
          languageCode: body.languageCode,
          kind: body.kind,
          label: body.label,
          sourceAssetId: asset.id,
          contentHash: asset.contentSha256!,
          isAiVoice: false,
          isMachineTranslated: body.isMachineTranslated,
          localizationJobId: null,
        });
        this.audit.record(tx, {
          action: 'media.subtitle_track.add',
          entityType: 'subtitle_track',
          entityId: trackId,
          after: { episodeId, languageCode: body.languageCode, kind: body.kind, assetId: asset.id },
        });
        return subtitleTrackView(await tx.subtitleTrack.findUniqueOrThrow({ where: { id: trackId } }));
      }),
    );
  }

  /** Builds the package of the current cut again. Viewers keep the old one until the new one is ready. */
  async repackage(actor: UserActor, videoAssetId: string): Promise<RenderJob> {
    const video = await this.prisma.videoAsset.findUnique({
      where: { id: videoAssetId },
      include: { source: true },
    });
    if (!video) throw notFound('video_asset');
    await this.requireEpisode(actor, video.episodeId, EDIT, 'video_asset');
    const streamDriver = this.streamDriver();
    return this.prisma.inTransaction((tx) =>
      this.operations.once(tx, async () => {
        const episode = await this.lockEpisode(tx, video.episodeId);
        const { status } = await tx.videoAsset.findUniqueOrThrow({ where: { id: videoAssetId } });
        // Packaging a replaced cut again would bring an old version back to the viewers.
        if (status !== 'READY') throw new AppError('INVALID_STATE', { currentState: status });
        if (video.source.status !== 'READY') {
          throw new AppError('INVALID_STATE', { currentState: `SOURCE_${video.source.status}` });
        }
        // A master that waits for its package was chosen later than this cut, and must stay the one viewers get.
        const running = await tx.videoAsset.findFirst({
          where: { episodeId: video.episodeId, status: { in: ['PENDING', 'PROCESSING'] } },
        });
        if (running) throw new AppError('INVALID_STATE', { currentState: running.status });
        const next = await this.addCut(tx, actor, episode, video.source, streamDriver);
        const renderJobId = await this.requests.video(tx, next, episode.projectId);
        this.audit.record(tx, {
          action: 'media.video.repackage',
          entityType: 'video_asset',
          entityId: videoAssetId,
          after: { videoAssetId: next.id, renderJobId },
        });
        return this.jobView(tx, renderJobId);
      }),
    );
  }

  /** The episode had this file before: continue its encode, or bring its package back. */
  private async useAgain(tx: Tx, episode: EpisodeMediaFacts, known: VideoAsset): Promise<VideoAsset> {
    if (known.status === 'FAILED') {
      const waiting = await tx.videoAsset.update({
        where: { id: known.id },
        data: { status: 'PENDING', failedReason: null },
      });
      await this.requests.video(tx, waiting, episode.projectId);
      return waiting;
    }
    const isWaiting = known.status === 'PENDING' || known.status === 'PROCESSING';
    if (isWaiting || known.id === episode.currentVideoAssetId) return known;
    if (episode.currentVideoAssetId) {
      await tx.videoAsset.updateMany({
        where: { id: episode.currentVideoAssetId, status: 'READY' },
        data: { status: 'SUPERSEDED' },
      });
    }
    const ready = await tx.videoAsset.update({ where: { id: known.id }, data: { status: 'READY' } });
    // The pictures of the timeline and the clip belong to a cut and come back with it.
    const ofCut = { episodeId: episode.episodeId, role: { in: [...ROLES_OF_CUT] } };
    await tx.episodeAsset.updateMany({
      where: { ...ofCut, videoAssetId: { not: known.id } },
      data: { isCurrent: false },
    });
    await tx.episodeAsset.updateMany({
      where: { ...ofCut, videoAssetId: known.id },
      data: { isCurrent: true },
    });
    await this.episodes.setCurrentVideo(tx, episode.episodeId, {
      videoAssetId: known.id,
      contentHash: known.contentHash!,
      durationMs: known.durationMs!,
      isSameCut: false,
    });
    await this.pictures.follow(tx, ready);
    // A package that was outdated when it was done never got its check and its pictures. Done work is not repeated.
    await this.requests.followUps(tx, ready, episode.projectId);
    return ready;
  }

  /**
   * The master chosen last is the one viewers get: encodes of other masters end without a package. Returns their
   * cuts.
   */
  private async endOtherEncodes(tx: Tx, episodeId: string, chosenId: string): Promise<string[]> {
    const waiting = await tx.videoAsset.findMany({
      where: { episodeId, id: { not: chosenId }, status: { in: ['PENDING', 'PROCESSING'] } },
      select: { id: true },
    });
    const ids = waiting.map(({ id }) => id);
    if (ids.length === 0) return ids;
    await tx.videoAsset.updateMany({ where: { id: { in: ids } }, data: { status: 'SUPERSEDED' } });
    // Not in this transaction: a finishing encode holds its job and waits for the lock on this episode.
    this.prisma.afterCommit(tx, () => this.cancelEncodes(ids));
    return ids;
  }

  private async cancelEncodes(videoAssetIds: readonly string[]): Promise<void> {
    const jobs = await this.prisma.renderJob.findMany({
      where: {
        videoAssetId: { in: [...videoAssetIds] },
        kind: 'HLS_VIDEO_PACKAGE',
        status: { in: ['QUEUED', 'RUNNING'] },
      },
      select: { id: true },
    });
    for (const { id } of jobs) {
      try {
        await this.prisma.inTransaction((tx) => this.renders.cancel(tx, id));
      } catch (error) {
        // It ended in the meantime. Its package was recorded as replaced.
        if (!isAppError(error, 'INVALID_STATE')) throw error;
      }
    }
  }

  private async addCut(
    tx: Tx,
    actor: UserActor,
    { episodeId }: EpisodeMediaFacts,
    source: MediaAsset,
    streamDriver: StreamDriver,
  ): Promise<VideoAsset> {
    const { _max } = await tx.videoAsset.aggregate({ where: { episodeId }, _max: { encodeVersion: true } });
    return tx.videoAsset.create({
      data: {
        episodeId,
        encodeVersion: (_max.encodeVersion ?? 0) + 1,
        streamDriver,
        sourceAssetId: source.id,
        contentHash: source.contentSha256,
        createdById: actor.userId,
        createdAt: this.clock.now(),
      },
    });
  }

  /** The sound of the master is the original track of the cut, unless the cut already has one. */
  private async addOriginalSound(
    tx: Tx,
    { episodeId, originalLanguageCode: languageCode }: EpisodeMediaFacts,
    video: VideoAsset,
    source: MediaAsset,
  ): Promise<void> {
    if (!readReport(source.validationReport).facts.audio) return;
    const known = await tx.audioTrack.count({
      where: {
        episodeId,
        kind: 'ORIGINAL',
        state: { notIn: ['QC_FAILED', 'SUPERSEDED'] },
        videoAsset: { contentHash: video.contentHash },
      },
    });
    if (known > 0) return;
    const language = await tx.language.findUnique({ where: { code: languageCode } });
    await this.tracks.createVersion(tx, {
      type: 'AUDIO',
      episodeId,
      videoAssetId: video.id,
      languageCode,
      kind: 'ORIGINAL',
      label: language?.nativeName ?? languageCode,
      sourceAssetId: source.id,
      contentHash: source.contentSha256!,
      isAiVoice: false,
      isDefault: true,
      localizationJobId: null,
    });
  }

  private async setFile(
    tx: Tx,
    episodeId: string,
    assetId: string,
    role: FileRole | 'MASTER_VIDEO',
    languageCode: string | null,
    videoAssetId: string | null,
  ): Promise<void> {
    await tx.episodeAsset.updateMany({
      where: { episodeId, role, languageCode, isCurrent: true, assetId: { not: assetId } },
      data: { isCurrent: false },
    });
    const data = { languageCode, videoAssetId, isCurrent: true, updatedAt: this.clock.now() };
    await tx.episodeAsset.upsert({
      where: { episodeId_assetId_role: { episodeId, assetId, role } },
      create: { episodeId, assetId, role, ...data },
      update: data,
    });
  }

  /** NOT_FOUND for an episode of somebody else, so nobody learns that it exists. */
  private async requireEpisode(
    actor: UserActor,
    episodeId: string,
    permissions: readonly PermissionName[],
    resource = 'episode',
  ): Promise<void> {
    const episode = await this.episodes.find(episodeId);
    if (!episode) throw notFound(resource);
    if (permissions.some((name) => permissionScope(actor.permissions, name) === 'any')) return;
    if (episode.ownerUserId === actor.userId) return;
    if (!(await this.access.isMember(actor, episode.projectId))) throw notFound(resource);
  }

  private async lockEpisode(tx: Tx, episodeId: string): Promise<EpisodeMediaFacts> {
    const episode = await this.episodes.find(episodeId, tx);
    if (!episode) throw notFound('episode');
    if (episode.status === 'REMOVED') throw new AppError('INVALID_STATE', { currentState: episode.status });
    return episode;
  }

  /**
   * The file as it is now that the episode is locked. A film that was joined in the meantime may have replaced it, and
   * removes the older one under the same lock.
   */
  private async stillThere(tx: Tx, assetId: string): Promise<MediaAsset> {
    const asset = await tx.mediaAsset.findFirst({ where: { id: assetId, status: 'READY', deletedAt: null } });
    if (!asset) throw notFound('asset');
    return asset;
  }

  private async requireFile(
    actor: UserActor,
    assetId: string,
    kind: MediaKind,
    permissions: readonly PermissionName[],
  ): Promise<MediaAsset> {
    const asset = requireUsable(await this.access.require(actor, assetId, permissions));
    if (asset.kind !== kind) {
      throw new AppError('VALIDATION_FAILED', [
        {
          path: 'body.assetId',
          code: 'custom',
          message: `This must be a file of the kind ${kind}, not ${asset.kind}`,
        },
      ]);
    }
    return asset;
  }

  private streamDriver(): StreamDriver {
    switch (this.config.get('STREAM_DRIVER')) {
      case 'local-hls':
        return 'LOCAL_HLS';
      case 'r2-hls':
        return 'R2_HLS';
      default:
        throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: 'cloudflare-stream' });
    }
  }

  private async videoView(tx: Tx, id: string, episodeId: string): Promise<MediaVideoAsset> {
    const video = await tx.videoAsset.findUniqueOrThrow({ where: { id }, include: WITH_RENDITIONS });
    const episode = await this.episodes.find(episodeId, tx);
    return videoAssetView(video, episode?.currentVideoAssetId === id);
  }

  private async jobView(tx: Tx, id: string): Promise<RenderJob> {
    const job = await tx.renderJob.findUniqueOrThrow({
      where: { id },
      include: WITH_RENDER_TITLES,
    });
    const people = job.requestedById
      ? await this.ports.find<UserDirectoryPort>(USER_DIRECTORY)?.refs([job.requestedById])
      : undefined;
    return renderJobView(job, people?.get(job.requestedById!) ?? null);
  }

  private async view(episodeId: string): Promise<MediaEpisode> {
    const byLanguage = [{ languageCode: 'asc' }, { kind: 'asc' }, { version: 'desc' }] as const;
    const [episode, videos, audio, subtitles, files] = await Promise.all([
      this.episodes.find(episodeId),
      this.prisma.videoAsset.findMany({
        where: { episodeId },
        include: WITH_RENDITIONS,
        orderBy: { encodeVersion: 'desc' },
      }),
      this.prisma.audioTrack.findMany({ where: { episodeId }, orderBy: [...byLanguage] }),
      this.prisma.subtitleTrack.findMany({ where: { episodeId }, orderBy: [...byLanguage] }),
      this.prisma.episodeAsset.findMany({
        where: { episodeId, asset: { deletedAt: null } },
        include: { asset: true },
        orderBy: [{ role: 'asc' }, { createdAt: 'desc' }],
      }),
    ]);
    return {
      episodeId,
      videoAssets: videos.map((video) => videoAssetView(video, video.id === episode?.currentVideoAssetId)),
      audioTracks: audio.map(audioTrackView),
      subtitleTracks: subtitles.map(subtitleTrackView),
      files: await Promise.all(
        files.map(async ({ role, languageCode, isCurrent, asset }) => ({
          role,
          languageCode,
          isCurrent,
          asset: await this.files.summary(asset),
        })),
      ),
    };
  }

  private get episodes(): EpisodeDirectoryPort {
    return this.ports.require<EpisodeDirectoryPort>(EPISODE_DIRECTORY);
  }
}
