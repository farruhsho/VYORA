import type { RenderFilm, RenderJob } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type { PrismaService, Tx } from '../../../prisma/prisma.service';
import { MIN_SOURCE_WIDTH } from '../../media/episode-media.service';
import { WITH_RENDER_TITLES, renderJobView } from '../../media/media-views';
import type { RenderOutput } from '../../media/media.types';
import { StoryViews } from '../story/story-views';
import { filmHash, filmParamsOf, nameOf, planFilm, type FilmPlan, type MissingPart } from './film-plan';
import { FilmPlans } from './film-plans.service';

type Db = Tx | PrismaService;
type JobRow = Prisma.RenderJobGetPayload<{ include: typeof WITH_RENDER_TITLES }>;

/** Render jobs as the contract shows them, films with what the board says about them now. */
@Injectable()
export class FilmViews {
  constructor(
    private readonly people: StoryViews,
    private readonly plans: FilmPlans,
  ) {}

  async one(db: Db, renderJobId: string): Promise<RenderJob> {
    const job = await db.renderJob.findUniqueOrThrow({
      where: { id: renderJobId },
      include: WITH_RENDER_TITLES,
    });
    return (await this.of(db, [job]))[0]!;
  }

  async of(db: Db, jobs: readonly JobRow[]): Promise<RenderJob[]> {
    const films = jobs.filter(({ kind }) => kind === 'EPISODE_ASSEMBLY');
    const [staff, boards, existing] = await Promise.all([
      this.people.staff(jobs.map(({ requestedById }) => requestedById)),
      this.plans.boardsOf([...new Set(films.flatMap(({ episodeId }) => episodeId ?? []))], db),
      existingFiles(
        db,
        films.flatMap(({ outputs }) => assetIdsOf(outputs)),
      ),
    ]);
    const plans = new Map([...boards].map(([episodeId, board]) => [episodeId, planFilm(board)]));
    return jobs.map((job) => {
      const requestedBy = staff(job.requestedById);
      if (job.kind !== 'EPISODE_ASSEMBLY') return renderJobView(job, requestedBy);
      // A film that was removed to save space has nothing to play or to download any more.
      const hasFile = assetIdsOf(job.outputs).some((id) => existing.has(id));
      const film = filmView(job, hasFile, plans.get(job.episodeId ?? '') ?? null);
      return { ...renderJobView(job, requestedBy, film), ...(hasFile ? {} : { outputs: [] }) };
    });
  }
}

export const assetIdsOf = (outputs: Prisma.JsonValue): string[] =>
  ((outputs ?? []) as unknown as RenderOutput[]).map(({ assetId }) => assetId);

export async function existingFiles(db: Db, assetIds: readonly string[]): Promise<Set<string>> {
  if (assetIds.length === 0) return new Set();
  const rows = await db.mediaAsset.findMany({
    where: { id: { in: [...assetIds] }, status: 'READY', deletedAt: null },
    select: { id: true },
  });
  return new Set(rows.map(({ id }) => id));
}

/** `now` is what the episode would be joined from today. */
function filmView(job: JobRow, hasFile: boolean, now: FilmPlan | null): RenderFilm | null {
  const film = filmParamsOf(job.params);
  if (!film) return null;
  const { takes, skipped, missing, width, height, report } = film;
  const isSame =
    now !== null &&
    filmHash({ ...film, width: now.size.width, height: now.size.height, takes: now.takes }) ===
      job.inputHash &&
    // A new shot without a take changes no take of the film, but the film is no longer whole.
    gapsOf(now) === gapsOf(film);
  return {
    takes: takes.map(({ shotId, resultId }) => ({ shotId, resultId })),
    skippedShotIds: skipped.map(({ shotId }) => shotId),
    missing,
    width,
    height,
    durationMs: report ? Math.round((report.frames * 1000) / film.fps) : null,
    canBeEpisodeVideo:
      job.status === 'SUCCEEDED' &&
      hasFile &&
      skipped.length === 0 &&
      missing.length === 0 &&
      width >= MIN_SOURCE_WIDTH &&
      report?.hasSound === true,
    isOutdated: !isSame,
    notes: report?.notes ?? [],
  };
}

const gapsOf = ({ skipped, missing }: { skipped: readonly { shotId: string }[]; missing: MissingPart[] }) =>
  [...skipped.map(({ shotId }) => shotId), ...missing.map(nameOf)].join();
