import { Injectable } from '@nestjs/common';
import type {
  AudioTrack,
  Prisma,
  SubtitleTrack,
  TrackState,
  VideoAsset,
  VideoRendition,
} from '@prisma/client';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';
import { masterPlaylist } from './master-playlist';
import { signPlaybackToken } from './gate/playback-token';
import type { PlaybackClaims, StreamSource, VideoAssetView } from './media.types';

/** States of a track that staff can listen to in a preview: it is finished, and nothing newer replaced it. */
const PREVIEWABLE: TrackState[] = [
  'QC_FAILED',
  'IN_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'PUBLISHED',
  'UNPUBLISHED',
];
/** A viewer may be in the middle of a package that was replaced a minute ago. */
const PLAYABLE = ['READY', 'SUPERSEDED'] as const;

type Track = AudioTrack | SubtitleTrack;

@Injectable()
export class StreamService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  /** A cut that can be played. Null when it does not exist or is not READY. */
  async video(videoAssetId: string): Promise<VideoAssetView | null> {
    const row = await this.prisma.videoAsset.findUnique({
      // Nothing is left of a cut whose source was deleted.
      where: { id: videoAssetId, source: { deletedAt: null } },
      include: { renditions: { select: { height: true } } },
    });
    if (!row || row.status !== 'READY') return null;
    return {
      id: row.id,
      episodeId: row.episodeId,
      driver: row.streamDriver,
      status: row.status,
      durationMs: row.durationMs!,
      heights: row.renditions.map(({ height }) => height).sort((a, b) => b - a),
      contentHash: row.contentHash!,
    };
  }

  /**
   * Addresses for an allowed viewer. Signs the claims, so `playback` needs no key of its own. `claims.pv` lists finished
   * tracks that are not published.
   */
  async source(video: VideoAssetView, claims: PlaybackClaims): Promise<StreamSource> {
    if (video.driver === 'CLOUDFLARE_STREAM') {
      throw new AppError('INTEGRATION_AWAITING_CONFIGURATION', { integration: 'cloudflare-stream' });
    }
    if (claims.va !== video.id || claims.ep !== video.episodeId) {
      throw new Error('The claims name another video than the source');
    }
    const token = await signPlaybackToken(claims, this.config.get('PLAYBACK_TOKEN_SECRET'));
    const base = `${this.config.get('PUBLIC_MEDIA_URL')}/v1/${token}`;
    const [{ audio, subtitles }, thumbnails] = await Promise.all([
      this.tracks(video, claims.pv === true),
      this.prisma.episodeAsset.count({ where: { videoAssetId: video.id, role: 'THUMBNAIL_VTT' } }),
    ]);
    const audioNames = uniqueNames(audio);
    const subtitleNames = uniqueNames(subtitles);
    const defaultId = defaultOf(audio);
    return {
      manifestUrl: `${base}/master.m3u8`,
      token,
      audioTracks: audio.map((track) => ({
        id: track.id,
        languageCode: track.languageCode,
        kind: track.kind,
        label: audioNames.get(track.id)!,
        isDefault: track.id === defaultId,
        isAiVoice: track.isAiVoice,
      })),
      subtitles: subtitles.map((track) => ({
        id: track.id,
        languageCode: track.languageCode,
        kind: track.kind,
        label: subtitleNames.get(track.id)!,
        isMachineTranslated: track.isMachineTranslated,
        autoApproved: track.autoApproved,
        url: `${base}/s/${track.id}/subtitles.vtt`,
      })),
      thumbnailsUrl: thumbnails > 0 ? `${base}/t/${video.id}/thumbs.vtt` : null,
    };
  }

  /** Master playlist for a token that the gate accepted. Null when the package is gone. Never cached. */
  async master(claims: PlaybackClaims): Promise<string | null> {
    const video = await this.prisma.videoAsset.findUnique({
      where: { id: claims.va, source: { deletedAt: null } },
      include: { renditions: { orderBy: { height: 'desc' } } },
    });
    if (!video || video.episodeId !== claims.ep || !(PLAYABLE as readonly string[]).includes(video.status)) {
      return null;
    }
    const renditions = video.renditions.filter(({ height }) => height <= claims.h);
    if (renditions.length === 0) return null;
    const { audio, subtitles } = await this.tracks(
      { episodeId: video.episodeId, contentHash: video.contentHash! },
      claims.pv === true,
    );
    const audioNames = uniqueNames(audio);
    const subtitleNames = uniqueNames(subtitles);
    const defaultId = defaultOf(audio);
    return masterPlaylist({
      renditions: renditions.map((rendition) => ({
        ...shapeOf(video, rendition),
        uri: uriOf(rendition.playlistPath),
      })),
      audio: audio.map((track) => ({
        uri: uriOf(track.playlistPath!),
        name: audioNames.get(track.id)!,
        languageCode: track.languageCode,
        kind: track.kind,
        isDefault: track.id === defaultId,
        channels: track.channels ?? 2,
        codec: track.codec ?? 'mp4a.40.2',
        bandwidth: (track.bitrateKbps ?? 0) * 1000,
      })),
      subtitles: subtitles.map((track) => ({
        uri: uriOf(track.playlistPath!),
        name: subtitleNames.get(track.id)!,
        languageCode: track.languageCode,
        kind: track.kind,
      })),
    });
  }

  /**
   * Tracks that fit the cut. They are compared by the hash of the cut and not by the video asset, because packaging the
   * same cut again makes a new video asset and changes nothing for the tracks.
   */
  private async tracks(
    cut: { episodeId: string; contentHash: string },
    isPreview: boolean,
  ): Promise<{ audio: AudioTrack[]; subtitles: SubtitleTrack[] }> {
    const where = {
      episodeId: cut.episodeId,
      state: isPreview ? { in: PREVIEWABLE } : ('PUBLISHED' as const),
      playlistPath: { not: null },
      videoAsset: { contentHash: cut.contentHash },
    } satisfies Prisma.AudioTrackWhereInput & Prisma.SubtitleTrackWhereInput;
    const orderBy = [
      { languageCode: 'asc' },
      { kind: 'asc' },
      { version: 'desc' },
    ] satisfies Prisma.AudioTrackOrderByWithRelationInput[] & Prisma.SubtitleTrackOrderByWithRelationInput[];
    const [audio, subtitles] = await Promise.all([
      this.prisma.audioTrack.findMany({ where, orderBy }),
      this.prisma.subtitleTrack.findMany({ where, orderBy }),
    ]);
    // The sound of the original comes first: a player without a choice takes the first one.
    return {
      audio: newest(audio).sort((a, b) => Number(b.kind === 'ORIGINAL') - Number(a.kind === 'ORIGINAL')),
      subtitles: newest(subtitles),
    };
  }
}

/** One per language and kind. Rows come with the newest version first. */
function newest<T extends Track>(rows: readonly T[]): T[] {
  const seen = new Set<string>();
  return rows.filter(({ languageCode, kind }) => {
    const key = `${languageCode}:${kind}`;
    return !seen.has(key) && seen.add(key);
  });
}

/** Names a player shows. HLS wants them unique in a group, and the web player finds a track by its name. */
function uniqueNames(tracks: readonly Track[]): Map<string, string> {
  const names = new Map<string, string>();
  const used = new Set<string>();
  for (const { id, label, kind, languageCode } of tracks) {
    const readable = kind.toLowerCase().replaceAll('_', ' ');
    const name = [label, `${label} (${readable})`, `${label} (${readable}, ${languageCode})`].find(
      (candidate) => !used.has(candidate),
    );
    used.add(name ?? id);
    names.set(id, name ?? id);
  }
  return names;
}

const defaultOf = (audio: readonly AudioTrack[]): string | undefined =>
  (audio.find(({ isDefault }) => isDefault) ?? audio[0])?.id;

/** `e/{episodeId}/v/…` as an address next to the master playlist. */
const uriOf = (playlistPath: string) => playlistPath.split('/').slice(2).join('/');

/** `height` of a rendition is its quality step (1080 = 1080 pixels across). The picture is always 9:16. */
const shapeOf = (video: VideoAsset, rendition: VideoRendition) => ({
  width: rendition.width,
  height: Math.round((rendition.width * video.height!) / video.width! / 2) * 2,
  bandwidth: rendition.bandwidth,
  averageBandwidth: rendition.averageBandwidth,
  codecs: rendition.codecs,
  frameRate: rendition.frameRate.toNumber(),
});
