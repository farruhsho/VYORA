import { Injectable } from '@nestjs/common';
import type { AudioTrack, RenderJobKind, SubtitleTrack, VideoAsset } from '@prisma/client';
import type { Tx } from '../../../prisma/prisma.service';
import { contentHash } from '../../../kernel/util/canonical-json';
import type { RenderParams } from '../media.types';
import { RenderService } from '../render.service';

/** Raise one when a change of its settings must produce new results for the same input. */
const PIPELINE = {
  HLS_VIDEO_PACKAGE: 1,
  HLS_AUDIO_PACKAGE: 1,
  SUBTITLE_PACKAGE: 1,
  QC_ANALYSIS: 1,
  // 2: also takes the picture of the episode.
  THUMBNAILS: 2,
  PREVIEW_CLIP: 1,
} as const satisfies Partial<Record<RenderJobKind, number>>;
/** What a viewer waits for comes first (0 = first). */
const PRIORITY = {
  HLS_VIDEO_PACKAGE: 1,
  HLS_AUDIO_PACKAGE: 2,
  SUBTITLE_PACKAGE: 2,
  QC_ANALYSIS: 3,
  THUMBNAILS: 4,
  PREVIEW_CLIP: 5,
} as const satisfies Partial<Record<RenderJobKind, number>>;

interface Target {
  id: string;
  episodeId: string;
  /** Hash of what goes in. */
  input: string | null;
  projectId: string | null;
  videoAssetId: string | null;
  localizationJobId?: string | null;
}

/** The render jobs of this module, each with the hash that makes equal work run once. */
@Injectable()
export class RenderRequests {
  constructor(private readonly renders: RenderService) {}

  video(tx: Tx, video: VideoAsset, projectId: string | null): Promise<string> {
    return this.add(tx, 'HLS_VIDEO_PACKAGE', ofVideo(video, projectId));
  }

  /** What is made from a finished package: pictures for the timeline, a clip without sound, and the measured check. */
  async followUps(tx: Tx, video: VideoAsset, projectId: string | null): Promise<void> {
    for (const kind of ['QC_ANALYSIS', 'THUMBNAILS', 'PREVIEW_CLIP'] as const) {
      await this.add(tx, kind, ofVideo(video, projectId));
    }
  }

  audio(tx: Tx, track: AudioTrack, projectId: string | null): Promise<string> {
    return this.add(tx, 'HLS_AUDIO_PACKAGE', { ...track, input: track.contentHash, projectId });
  }

  subtitles(tx: Tx, track: SubtitleTrack, projectId: string | null): Promise<string> {
    return this.add(tx, 'SUBTITLE_PACKAGE', { ...track, input: track.contentHash, projectId });
  }

  private async add(tx: Tx, kind: keyof typeof PRIORITY, target: Target): Promise<string> {
    const pipeline = PIPELINE[kind];
    const params: RenderParams = { targetId: target.id, pipeline };
    const { renderJobId } = await this.renders.enqueue(tx, {
      kind,
      targetId: target.id,
      inputHash: contentHash({ input: target.input, pipeline }),
      params,
      priority: PRIORITY[kind],
      episodeId: target.episodeId,
      ...(target.projectId ? { projectId: target.projectId } : {}),
      ...(target.videoAssetId ? { videoAssetId: target.videoAssetId } : {}),
      ...(target.localizationJobId ? { localizationJobId: target.localizationJobId } : {}),
    });
    return renderJobId;
  }
}

const ofVideo = ({ id, episodeId, contentHash: input }: VideoAsset, projectId: string | null): Target => ({
  id,
  episodeId,
  input,
  projectId,
  videoAssetId: id,
});

/** The row a job works for. Every job of this module names it. */
export function targetOf(params: RenderParams | { targetId?: unknown }): string {
  const { targetId } = params;
  if (typeof targetId !== 'string') throw new Error('The render job names no target');
  return targetId;
}
