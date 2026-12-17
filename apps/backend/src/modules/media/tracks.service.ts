import { Injectable } from '@nestjs/common';
import type { AudioTrack, AudioTrackKind, SubtitleKind, SubtitleTrack, TrackState } from '@prisma/client';
import { AppError, notFound } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { Clock } from '../../kernel/clock/clock';
import { PortsService } from '../../kernel/ports/ports';
import {
  EPISODE_DIRECTORY,
  type CreateTrackVersion,
  type EpisodeDirectoryPort,
  type EpisodeMediaFacts,
  type PublishedTracks,
  type TrackRef,
  type TrackTransitionActor,
} from './media.types';
import { RenderRequests } from './render/render-requests.service';

/** BR-1100. A newer version that goes live replaces the older ones, whatever state they are in. */
const NEXT: Readonly<Record<TrackState, readonly TrackState[]>> = {
  NOT_STARTED: ['GENERATING'],
  GENERATING: ['QC_FAILED', 'IN_REVIEW'],
  QC_FAILED: ['GENERATING'],
  IN_REVIEW: ['CHANGES_REQUESTED', 'APPROVED'],
  CHANGES_REQUESTED: ['IN_REVIEW'],
  APPROVED: ['PUBLISHED'],
  PUBLISHED: ['UNPUBLISHED'],
  UNPUBLISHED: ['PUBLISHED'],
  SUPERSEDED: [],
};
/** The check passed and nobody asked for changes, so an approval of the episode can publish the track. */
export const PUBLISHABLE_STATES = [
  'IN_REVIEW',
  'APPROVED',
  'PUBLISHED',
  'UNPUBLISHED',
] as const satisfies readonly TrackState[];

type Row = Pick<
  AudioTrack,
  'id' | 'episodeId' | 'videoAssetId' | 'languageCode' | 'state' | 'version' | 'playlistPath' | 'approvedAt'
> & { kind: string; isDefault: boolean; sourceId: string | null };
type Change = Partial<
  Pick<AudioTrack, 'state' | 'approvedById' | 'approvedAt' | 'autoApproved' | 'publishedAt' | 'unpublishedAt'>
>;

/** Versions of audio and subtitle tracks and their way from a file to the viewer. */
@Injectable()
export class TracksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
    private readonly clock: Clock,
    private readonly ports: PortsService,
    private readonly requests: RenderRequests,
  ) {}

  /** Adds a version and queues its package. Nobody hears it before it passed its check and a person approved it. */
  async createVersion(tx: Tx, cmd: CreateTrackVersion): Promise<{ trackId: string; version: number }> {
    const { episodeId, languageCode, label, sourceAssetId, contentHash, localizationJobId } = cmd;
    // The lock on the episode makes the version numbers of two people differ.
    const episode = await this.episodes.find(episodeId, tx);
    if (!episode) throw notFound('episode');
    const language = await tx.language.findUnique({ where: { code: languageCode } });
    if (!language?.enabled || !language.isContentLanguage) {
      throw new AppError('LANGUAGE_NOT_SUPPORTED', { languageCode });
    }
    const videoAssetId = cmd.videoAssetId ?? (await this.newestCut(tx, episode));
    if (!videoAssetId) throw new AppError('INVALID_STATE', { currentState: 'NO_VIDEO' });
    const common = {
      episodeId,
      videoAssetId,
      languageCode,
      label,
      contentHash,
      localizationJobId,
      state: 'GENERATING' as const,
      createdAt: this.clock.now(),
    };
    if (cmd.type === 'AUDIO') {
      const kind = cmd.kind as AudioTrackKind;
      const last = await tx.audioTrack.aggregate({
        where: { episodeId, languageCode, kind },
        _max: { version: true },
      });
      const track = await tx.audioTrack.create({
        data: {
          ...common,
          kind,
          version: (last._max.version ?? 0) + 1,
          sourceAssetId,
          isDefault: cmd.isDefault ?? false,
          isAiVoice: cmd.isAiVoice,
        },
      });
      await this.requests.audio(tx, track, episode.projectId);
      return { trackId: track.id, version: track.version };
    }
    const kind = cmd.kind as SubtitleKind;
    const last = await tx.subtitleTrack.aggregate({
      where: { episodeId, languageCode, kind },
      _max: { version: true },
    });
    const track = await tx.subtitleTrack.create({
      data: {
        ...common,
        kind,
        version: (last._max.version ?? 0) + 1,
        assetId: sourceAssetId,
        isMachineTranslated: cmd.isMachineTranslated ?? false,
      },
    });
    await this.requests.subtitles(tx, track, episode.projectId);
    return { trackId: track.id, version: track.version };
  }

  /** One step of BR-1100. INVALID_STATE when the track is somewhere else. */
  async transition(tx: Tx, track: TrackRef, to: TrackState, by: TrackTransitionActor): Promise<void> {
    const row = await this.lock(tx, track);
    if (!row) throw notFound('track');
    if (!NEXT[row.state].includes(to)) throw new AppError('INVALID_STATE', { currentState: row.state });
    const now = this.clock.now();
    if (to === 'APPROVED') {
      const autoApproved = by.autoApproved ?? false;
      if (by.userId === null && !autoApproved)
        throw new Error('A track is approved by a person or by a policy (BR-1102)');
      await this.write(tx, track, { state: to, approvedById: by.userId, approvedAt: now, autoApproved });
    } else if (to === 'PUBLISHED') {
      await this.requirePublishable(tx, row, track.type);
      await this.goLive(tx, track, row);
    } else if (to === 'UNPUBLISHED') {
      await this.write(tx, track, { state: to, unpublishedAt: now });
    } else {
      await this.write(tx, track, { state: to });
    }
  }

  /** Sound and captions in the original language go live with the approval of the episode itself (G8). */
  async publishOriginal(tx: Tx, episodeId: string, approvedById: string | null): Promise<void> {
    const episode = await this.episodes.find(episodeId, tx);
    if (!episode) throw notFound('episode');
    const cut = await this.currentCut(tx, episodeId);
    if (!cut) throw new AppError('INVALID_STATE', { currentState: 'NO_VIDEO' });
    const where = {
      episodeId,
      languageCode: episode.originalLanguageCode,
      state: { in: [...PUBLISHABLE_STATES] },
      playlistPath: { not: null },
      videoAsset: { contentHash: cut },
    };
    const orderBy = { version: 'desc' } as const;
    const audio = await tx.audioTrack.findMany({ where: { ...where, kind: 'ORIGINAL' }, orderBy, take: 1 });
    const subtitles = await tx.subtitleTrack.findMany({ where, orderBy, distinct: ['kind'] });
    const refs: TrackRef[] = [
      ...audio.map(({ id }) => ({ type: 'AUDIO' as const, id })),
      ...subtitles.map(({ id }) => ({ type: 'SUBTITLE' as const, id })),
    ];
    for (const ref of refs) {
      const row = (await this.lock(tx, ref))!;
      if (row.state === 'PUBLISHED') continue;
      if (row.approvedAt === null) await this.write(tx, ref, { approvedById, approvedAt: this.clock.now() });
      await this.goLive(tx, ref, row);
    }
  }

  /** What viewers can choose, per episode. An episode without published tracks is missing. */
  async published(episodeIds: readonly string[]): Promise<Map<string, PublishedTracks>> {
    if (episodeIds.length === 0) return new Map();
    const result = new Map<string, PublishedTracks>();
    const of = (episodeId: string) => {
      const tracks = result.get(episodeId) ?? { audio: [], subtitles: [] };
      result.set(episodeId, tracks);
      return tracks;
    };
    const args = {
      where: { episodeId: { in: [...episodeIds] }, state: 'PUBLISHED' as const },
      include: {
        videoAsset: { select: { contentHash: true } },
        episode: { select: { currentVideoAsset: { select: { contentHash: true } } } },
      },
      orderBy: { languageCode: 'asc' as const },
    };
    const [audio, subtitles] = await Promise.all([
      this.prisma.audioTrack.findMany(args),
      this.prisma.subtitleTrack.findMany(args),
    ]);
    // A track of an older cut is not in the playlist of the current one, so nobody can choose it.
    const fits = (track: (typeof audio)[number] | (typeof subtitles)[number]) =>
      track.videoAsset !== null &&
      track.videoAsset.contentHash === track.episode.currentVideoAsset?.contentHash;
    for (const { episodeId, languageCode, kind, isAiVoice } of audio.filter(fits)) {
      of(episodeId).audio.push({ languageCode, kind, isAiVoice });
    }
    for (const { episodeId, languageCode, kind, isMachineTranslated, autoApproved } of subtitles.filter(
      fits,
    )) {
      of(episodeId).subtitles.push({ languageCode, kind, isMachineTranslated, autoApproved });
    }
    return result;
  }

  /** The package of a track could not be made. */
  async generationFailed(tx: Tx, track: TrackRef): Promise<void> {
    const row = await this.lock(tx, track);
    if (row?.state === 'GENERATING') await this.write(tx, track, { state: 'QC_FAILED' });
  }

  private async requirePublishable(tx: Tx, row: Row, type: TrackRef['type']): Promise<void> {
    if (!row.playlistPath) throw new AppError('INVALID_STATE', { currentState: 'NOT_PACKAGED' });
    if (this.config.isProduction && row.sourceId !== null) {
      const source = await tx.mediaAsset.findUnique({
        where: { id: row.sourceId },
        select: { isTest: true },
      });
      if (source?.isTest) throw new AppError('INVALID_STATE', { currentState: 'TEST_MEDIA' });
    }
    const episode = (await this.episodes.find(row.episodeId, tx))!;
    const cut = await this.currentCut(tx, row.episodeId);
    const own = row.videoAssetId
      ? await tx.videoAsset.findUnique({ where: { id: row.videoAssetId }, select: { contentHash: true } })
      : null;
    if (!cut || own?.contentHash !== cut)
      throw new AppError('INVALID_STATE', { currentState: 'MADE_FOR_ANOTHER_CUT' });
    // BR-1104: no language goes live before the original.
    const isOriginal =
      row.languageCode === episode.originalLanguageCode && (type === 'SUBTITLE' || row.kind === 'ORIGINAL');
    if (isOriginal) return;
    const original = await tx.audioTrack.count({
      where: {
        episodeId: row.episodeId,
        kind: 'ORIGINAL',
        state: 'PUBLISHED',
        videoAsset: { contentHash: cut },
      },
    });
    if (original === 0) throw new AppError('INVALID_STATE', { currentState: 'ORIGINAL_NOT_PUBLISHED' });
  }

  private async goLive(tx: Tx, track: TrackRef, row: Row): Promise<void> {
    const { episodeId, languageCode, kind, version } = row;
    const older = {
      episodeId,
      languageCode,
      id: { not: row.id },
      version: { lt: version },
      state: { not: 'SUPERSEDED' as const },
    };
    const live = { episodeId, languageCode, id: { not: row.id }, state: 'PUBLISHED' as const };
    if (track.type === 'AUDIO') {
      const same = { kind: kind as AudioTrackKind };
      await tx.audioTrack.updateMany({
        where: {
          OR: [
            { ...older, ...same },
            { ...live, ...same },
          ],
        },
        data: { state: 'SUPERSEDED' },
      });
      // One default per episode. The newest one that asks for it wins.
      if (row.isDefault) {
        await tx.audioTrack.updateMany({
          where: { episodeId, id: { not: row.id }, isDefault: true, state: 'PUBLISHED' },
          data: { isDefault: false },
        });
      }
    } else {
      const same = { kind: kind as SubtitleKind };
      await tx.subtitleTrack.updateMany({
        where: {
          OR: [
            { ...older, ...same },
            { ...live, ...same },
          ],
        },
        data: { state: 'SUPERSEDED' },
      });
    }
    await this.write(tx, track, { state: 'PUBLISHED', publishedAt: this.clock.now(), unpublishedAt: null });
  }

  /** The current cut, or the one that is being encoded when the episode has none yet. */
  private async newestCut(tx: Tx, episode: EpisodeMediaFacts): Promise<string | null> {
    const pending = await tx.videoAsset.findFirst({
      where: { episodeId: episode.episodeId, status: { in: ['PENDING', 'PROCESSING', 'READY'] } },
      orderBy: { encodeVersion: 'desc' },
      select: { id: true },
    });
    return pending?.id ?? episode.currentVideoAssetId;
  }

  private async currentCut(tx: Tx, episodeId: string): Promise<string | null> {
    const row = await tx.episode.findUnique({
      where: { id: episodeId },
      select: { currentVideoAsset: { select: { contentHash: true } } },
    });
    return row?.currentVideoAsset?.contentHash ?? null;
  }

  private async lock(tx: Tx, { type, id }: TrackRef): Promise<Row | null> {
    if (type === 'AUDIO') {
      await tx.$queryRaw`SELECT id FROM audio_tracks WHERE id = ${id}::uuid FOR UPDATE`;
      const audio = await tx.audioTrack.findUnique({ where: { id } });
      return audio && { ...audio, sourceId: audio.sourceAssetId };
    }
    await tx.$queryRaw`SELECT id FROM subtitle_tracks WHERE id = ${id}::uuid FOR UPDATE`;
    const row: SubtitleTrack | null = await tx.subtitleTrack.findUnique({ where: { id } });
    return row && { ...row, isDefault: false, sourceId: row.assetId };
  }

  private async write(tx: Tx, { type, id }: TrackRef, data: Change): Promise<void> {
    if (type === 'AUDIO') await tx.audioTrack.update({ where: { id }, data });
    else await tx.subtitleTrack.update({ where: { id }, data });
  }

  private get episodes(): EpisodeDirectoryPort {
    return this.ports.require<EpisodeDirectoryPort>(EPISODE_DIRECTORY);
  }
}
