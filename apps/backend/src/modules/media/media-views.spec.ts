import { RenderJobSchema, type RenderFilm } from '@platform/contracts';
import type { RenderJob, RenderJobKind } from '@prisma/client';
import { renderJobView } from './media-views';

const at = new Date('2026-12-24T10:00:00.000Z');
const id = '0199a000-0000-7000-8000-000000000000';

const job = (kind: RenderJobKind): Parameters<typeof renderJobView>[0] => ({
  ...({
    id,
    kind,
    status: 'QUEUED',
    priority: 6,
    idempotencyKey: 'key',
    projectId: id,
    episodeId: id,
    videoAssetId: null,
    localizationJobId: null,
    stageRunId: null,
    params: { quality: kind === 'EPISODE_ASSEMBLY' ? 'PREVIEW' : undefined },
    inputHash: 'a'.repeat(64),
    outputs: null,
    progressPct: 0,
    attempts: 0,
    maxAttempts: 2,
    workerId: null,
    logObjectKey: null,
    errorCode: null,
    errorMessage: null,
    computeSeconds: null,
    requestedById: null,
    queuedAt: at,
    startedAt: null,
    finishedAt: null,
    cancelRequestedAt: null,
    cancelRequestedById: null,
    createdAt: at,
    updatedAt: at,
  } as unknown as RenderJob),
  project: { title: 'Завтра тебя хоронят' },
  episode: { episodeNumber: 1 },
});
const film: RenderFilm = {
  takes: [{ shotId: id, resultId: id }],
  skippedShotIds: [],
  missing: [{ sceneNumber: 2, shotNumber: null }],
  width: 720,
  height: 1280,
  durationMs: null,
  canBeEpisodeVideo: false,
  isOutdated: false,
  notes: [{ code: 'NO_SOUND', shotId: id }],
};

describe('a render job for clients', () => {
  it('has a film only when it joins an episode', () => {
    expect(renderJobView(job('EPISODE_ASSEMBLY'), null, film)).toMatchObject({ quality: 'PREVIEW', film });
    expect(renderJobView(job('EPISODE_ASSEMBLY'), null).film).toBeNull();
    for (const kind of ['HLS_VIDEO_PACKAGE', 'THUMBNAILS', 'QC_ANALYSIS', 'AUDIO_MIX'] as const) {
      const view = renderJobView(job(kind), null, film);
      expect(view).toMatchObject({ kind, film: null, quality: null });
      expect(RenderJobSchema.safeParse(view).success).toBe(true);
    }
  });

  it('is also read from an answer that was stored before films existed', () => {
    const { film: _, ...old } = renderJobView(job('THUMBNAILS'), null);
    expect(RenderJobSchema.parse(old).film).toBeNull();
  });
});
