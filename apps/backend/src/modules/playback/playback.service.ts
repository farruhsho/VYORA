import type {
  PlaybackGrant,
  PlaybackHeartbeatResult,
  PlaybackPreviewRequest,
  PlaybackStoppedStreams,
  PlaybackStreamList,
  PlaybackTokenRequest,
} from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { AppError, notFound } from '../../common/errors/app-error';
import { PrismaService, type Tx } from '../../prisma/prisma.service';
import { AuditService } from '../../kernel/audit/audit.service';
import { Clock } from '../../kernel/clock/clock';
import { requireScope, type UserActor } from '../../kernel/context/actor';
import { ContextService } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { PROJECT_SCOPE, PortsService, type ProjectScopePort } from '../../kernel/ports/ports';
import { MINUTE, SECOND, addMs, iso } from '../../kernel/util/time';
import { AccessService } from '../access/access.service';
import { CatalogReadService } from '../catalog/catalog-read.service';
import {
  EPISODE_DIRECTORY,
  type EpisodeDirectoryPort,
  type PlaybackClaims,
  type PlaybackHeight,
  type VideoAssetView,
} from '../media/media.types';
import { StreamService } from '../media/stream.service';
import type { ViewerContext } from '../users/users.types';
import { isWatcher, ownerOf, type Watcher } from './owner';
import { PlaybackReads } from './playback-reads.service';
import { startPosition } from './progress-rules';
import { StreamsService } from './streams.service';
import { chooseAudio, chooseSubtitle, pictureOf, type SubtitlePreference } from './track-choice';

/** PLAY-001. The database refuses a longer one. */
const TOKEN_LIFE_MS = 10 * MINUTE;
const BEST_HEIGHT: PlaybackHeight = 1080;

/** One token of one session, already decided. */
interface Ticket {
  actor: Watcher;
  sessionId: string;
  video: VideoAssetView;
  height: PlaybackHeight;
  expiresAt: Date;
  isPreview: boolean;
}

/** The right to play (BR-200): a token exists only after the resolver said ALLOW, and it is asked again at each renewal. */
@Injectable()
export class PlaybackService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
    private readonly context: ContextService,
    private readonly crypto: CryptoService,
    private readonly audit: AuditService,
    private readonly ports: PortsService,
    private readonly access: AccessService,
    private readonly titles: CatalogReadService,
    private readonly streaming: StreamService,
    private readonly reads: PlaybackReads,
    private readonly leases: StreamsService,
  ) {}

  async grant(
    viewer: ViewerContext,
    episodeId: string,
    { playbackSessionId, networkMode, maxHeight: ownLimit }: PlaybackTokenRequest,
  ): Promise<PlaybackGrant> {
    const { actor } = viewer;
    if (!isWatcher(actor)) throw new AppError('UNAUTHORIZED');
    const { decision, facts, maxHeight: planHeight } = await this.access.resolve(viewer, episodeId);
    if (decision.status !== 'ALLOW') throw this.access.toError(decision);
    const [video] = await Promise.all([
      facts.videoAssetId === null ? null : this.streaming.video(facts.videoAssetId),
      playbackSessionId === undefined
        ? this.leases.requireRoom(actor)
        : this.requireOpen(actor, playbackSessionId, episodeId),
    ]);
    if (!video) throw new AppError('NOT_PUBLISHED');
    const now = this.clock.now();
    const { allowed, maxHeight } = pictureOf(video.heights, { planHeight, networkMode, ownLimit });
    const sessionId = playbackSessionId ?? this.crypto.newId();
    const ticket: Ticket = {
      actor,
      sessionId,
      video,
      height: allowed,
      expiresAt: endOfToken(now, decision.until),
      isPreview: false,
    };
    const [{ claims, source }, subtitles, progress, views, creditsStartMs] = await Promise.all([
      this.sign(ticket, episodeId, now),
      this.reads.subtitles(actor),
      this.prisma.watchProgress.findFirst({
        where: { ...ownerOf(actor), episodeId },
        select: { positionMs: true },
      }),
      this.titles.episodesByIds([episodeId], viewer.uiLocale),
      this.reads.creditsStart(episodeId),
    ]);
    const tracks = choose(source, subtitles, viewer.contentLanguages);
    const token = {
      tokenJti: claims.jti,
      accessSource: decision.source,
      networkMode,
      maxHeight: allowed,
      videoAssetId: video.id,
      issuedAt: now,
      tokenExpiresAt: ticket.expiresAt,
    };
    if (playbackSessionId === undefined) {
      await this.prisma.playbackSession.create({
        data: {
          ...this.sessionOf(ticket, episodeId, now),
          ...token,
          audioLanguageCode: tracks.audioLanguage,
          countryCode: viewer.countryCode,
        },
      });
    } else {
      // "Stop other streams" can come between the check and this moment.
      const { count } = await this.prisma.playbackSession.updateMany({
        where: { id: playbackSessionId, endedAt: null, ...ownerOf(actor) },
        data: token,
      });
      if (count === 0) throw await this.leases.refusal(actor, await this.leases.limitOf(actor));
    }
    return {
      ...grantOf(ticket, source, tracks),
      episodeId,
      seriesId: facts.seriesId,
      accessSource: decision.source,
      maxHeight,
      qualities: video.heights.map((height) => ({ height, requiresPremium: height > planHeight })),
      startPositionMs: startPosition(progress, { durationMs: video.durationMs, creditsStartMs }),
      creditsStartMs,
      poster: views.get(episodeId)?.thumbnail ?? null,
    };
  }

  /** BR-206: plays an episode in any state for the team. Never counts as a view or a stream. */
  async preview(
    actor: UserActor,
    episodeId: string,
    { videoAssetId }: PlaybackPreviewRequest,
  ): Promise<PlaybackGrant> {
    const episode = await this.ports.require<EpisodeDirectoryPort>(EPISODE_DIRECTORY).find(episodeId);
    if (!episode) throw notFound('episode');
    requireScope(actor, 'content.preview', await this.isOwn(actor, episode));
    const wanted = videoAssetId ?? episode.currentVideoAssetId;
    const video = wanted === null ? null : await this.streaming.video(wanted);
    if (video && video.episodeId !== episodeId) throw notFound('video_asset');
    if (!video) throw new AppError('INVALID_STATE', { currentState: episode.status });
    const now = this.clock.now();
    const sessionId = this.crypto.newId();
    const ticket: Ticket = {
      actor,
      sessionId,
      video,
      height: BEST_HEIGHT,
      expiresAt: endOfToken(now, null),
      isPreview: true,
    };
    const [{ claims, source }, subtitles, creditsStartMs] = await Promise.all([
      this.sign(ticket, episodeId, now),
      this.reads.subtitles(actor),
      this.reads.creditsStart(episodeId),
    ]);
    const tracks = choose(source, subtitles, [episode.originalLanguageCode]);
    await this.prisma.inTransaction(async (tx) => {
      await tx.playbackSession.create({
        data: {
          ...this.sessionOf(ticket, episodeId, now),
          tokenJti: claims.jti,
          accessSource: 'STAFF_PREVIEW',
          maxHeight: BEST_HEIGHT,
          videoAssetId: video.id,
          audioLanguageCode: tracks.audioLanguage,
        },
      });
      this.recordPreview(tx, episodeId, video.id, sessionId);
    });
    return {
      ...grantOf(ticket, source, tracks),
      episodeId,
      seriesId: episode.seriesId,
      accessSource: 'STAFF_PREVIEW',
      maxHeight: Math.max(...video.heights),
      qualities: video.heights.map((height) => ({ height, requiresPremium: false })),
      startPositionMs: 0,
      creditsStartMs,
      poster: null,
    };
  }

  heartbeat(actor: Watcher, sessionId: string): Promise<PlaybackHeartbeatResult> {
    return this.leases.heartbeat(actor, sessionId);
  }

  end(actor: Watcher, sessionId: string): Promise<void> {
    return this.leases.end(actor, sessionId);
  }

  streams(user: UserActor): Promise<PlaybackStreamList> {
    return this.leases.list(user);
  }

  stopOthers(user: UserActor): Promise<PlaybackStoppedStreams> {
    return this.leases.stopOthers(user);
  }

  /** A renewal needs the running session of the same person and episode. One that another device stopped is over. */
  private async requireOpen(actor: Watcher, sessionId: string, episodeId: string): Promise<void> {
    const session = await this.prisma.playbackSession.findFirst({
      where: { id: sessionId, episodeId, isStaffPreview: false, ...ownerOf(actor) },
      select: { endedAt: true, leaseExpiresAt: true },
    });
    if (!session) throw notFound('playback_session');
    if (session.endedAt) throw await this.leases.refusal(actor, await this.leases.limitOf(actor));
    if (session.leaseExpiresAt <= this.clock.now()) await this.leases.requireRoom(actor);
  }

  private async isOwn(
    actor: UserActor,
    { ownerUserId, projectId }: { ownerUserId: string | null; projectId: string | null },
  ): Promise<boolean> {
    if (ownerUserId === actor.userId) return true;
    if (projectId === null) return false;
    const projects = this.ports.find<ProjectScopePort>(PROJECT_SCOPE);
    return projects !== null && (await projects.memberProjectIds(actor.userId)).includes(projectId);
  }

  private async sign(ticket: Ticket, episodeId: string, now: Date) {
    const { actor, video } = ticket;
    const claims: PlaybackClaims = {
      jti: this.crypto.newId(),
      sid: ticket.sessionId,
      sub: actor.kind === 'user' ? `u:${actor.userId}` : `g:${actor.guestSessionId}`,
      ep: episodeId,
      va: video.id,
      h: ticket.height,
      ...(ticket.isPreview ? { pv: true as const } : {}),
      iat: Math.floor(now.getTime() / SECOND),
      exp: Math.floor(ticket.expiresAt.getTime() / SECOND),
    };
    return { claims, source: await this.streaming.source(video, claims) };
  }

  /** A new session has no lease yet: the next episode is loaded in advance and is not a stream. */
  private sessionOf({ actor, sessionId, expiresAt, isPreview }: Ticket, episodeId: string, now: Date) {
    return {
      id: sessionId,
      ...ownerOf(actor),
      ...this.leases.place(actor),
      episodeId,
      isStaffPreview: isPreview,
      issuedAt: now,
      tokenExpiresAt: expiresAt,
      leaseExpiresAt: now,
      createdAt: now,
    };
  }

  private recordPreview(tx: Tx, episodeId: string, videoAssetId: string, playbackSessionId: string): void {
    this.audit.record(tx, {
      action: 'playback.preview',
      entityType: 'episode',
      entityId: episodeId,
      after: { videoAssetId, playbackSessionId },
    });
  }
}

/** Ten minutes, or the end of the grant when that comes first. At least a second, because tokens count in seconds. */
const endOfToken = (now: Date, until: string | null): Date => {
  const end = Math.min(now.getTime() + TOKEN_LIFE_MS, until === null ? Infinity : Date.parse(until));
  return addMs(now, Math.max(SECOND, end - now.getTime()));
};

type Source = Awaited<ReturnType<StreamService['source']>>;

function choose(source: Source, subtitles: SubtitlePreference, languages: readonly string[]) {
  const audio = chooseAudio(source.audioTracks, languages);
  return {
    selectedAudioTrackId: audio.track?.id ?? null,
    selectedSubtitleTrackId: chooseSubtitle(source.subtitles, subtitles, languages)?.id ?? null,
    missingAudioLanguage: audio.missingLanguage,
    audioLanguage: audio.track?.languageCode ?? null,
  };
}

const grantOf = (
  { sessionId, video, expiresAt }: Ticket,
  source: Source,
  { audioLanguage: _, ...selected }: ReturnType<typeof choose>,
) => ({
  playbackSessionId: sessionId,
  manifestUrl: source.manifestUrl,
  token: source.token,
  expiresAt: iso(expiresAt),
  audioTracks: source.audioTracks.map(({ id, languageCode, kind, label, isDefault, isAiVoice }) => ({
    id,
    languageCode,
    kind,
    label,
    isDefault,
    isAiVoice,
  })),
  subtitleTracks: source.subtitles.map(({ id, languageCode, kind, label, isMachineTranslated, url }) => ({
    id,
    languageCode,
    kind,
    label,
    isMachineTranslated,
    url,
  })),
  ...selected,
  durationMs: video.durationMs,
  thumbnailsUrl: source.thumbnailsUrl,
});
