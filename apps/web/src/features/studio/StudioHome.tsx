'use client';

/**
 * «Мои сериалы» at /studio (docs/design/SIMPLE_UI.md, «Home»): what a person can start, and the series that go on. The table
 * with its columns stays behind «Таблицей» (`?view=table`).
 */
import type { ProjectSummary, StudioEpisode } from '@platform/contracts';
import { studioRoutes } from '@platform/contracts/dist/routes/studio.routes';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronRight, Clapperboard, FileText, Table2, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { CursorPager } from '@/components/ui/Pagination';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Spinner } from '@/components/ui/Spinner';
import { PageHeader } from '@/components/shell/StaffShell';
import { useEpisodes, useFilmCounts, useFoundSandbox } from '@/features/studio-board/hooks';
import { currentEpisode } from '@/features/studio-board/logic';
import { useFilmStep } from '@/features/studio-board/useFilm';
import { useScreensI18n, type ScreensKey } from '@/features/studio-board/messages';
import { FIX_CONNECT } from '@/features/video-studio/cloud';
import { useModelViews } from '@/features/video-studio/hooks';
import { isBeingMade, isMock, isUnfinished } from '@/features/video-studio/logic';
import { useTakeJobs } from '@/features/video-studio/TakesGrid';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { NewProjectDialog } from './NewProjectDialog';
import { ProjectList } from './ProjectList';
import { SeriesFromScript } from './SeriesFromScript';

const api = apiFor({ studio: studioRoutes });
const PAGE_SIZE = 12;

const START =
  'flex min-h-28 w-full items-center gap-4 rounded-card border border-line bg-surface-1 p-5 text-start hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-focus';

function StartWords({ icon: Icon, title, hint }: { icon: LucideIcon; title: string; hint: string }) {
  return (
    <>
      <Icon size={32} strokeWidth={1.5} aria-hidden className="shrink-0 text-fg-muted" />
      <span className="grid min-w-0 flex-1 gap-1">
        <span className="type-title-md">{title}</span>
        <span className="text-body-sm text-fg-muted">{hint}</span>
      </span>
      <ChevronRight size={20} aria-hidden className="shrink-0 text-fg-subtle rtl:rotate-180" />
    </>
  );
}

/** The one thing that is missing before anything can be shot. Nothing while the list of models is not known. */
function ConnectLine() {
  const { x } = useScreensI18n();
  const { can } = useSession();
  const { views, loading, error } = useModelViews('VIDEO_GENERATION');
  const canShoot = views.some((view) => view.available && !isMock(view));
  // With a key only the limit or the price is missing. The form of the clip says so.
  const hasKey = views.some((view) => view.cloud && !view.reasons.includes('model.reason.noKey'));
  if (!can('studio.generate') || loading || error || canShoot || hasKey) return null;
  return can('platform.integration.manage') ? (
    <Banner
      variant="info"
      live={false}
      body={x('home.connect')}
      action={{ label: x('home.connectAction'), href: FIX_CONNECT.href, variant: 'primary', size: 'sm' }}
    />
  ) : (
    <Banner variant="info" live={false} body={x('home.connectAsk')} />
  );
}

/** The last clip that belongs to no series: he closed the page while it was being made, and here he sees what became of it. */
function LastClip() {
  const { can } = useSession();
  const sandbox = useFoundSandbox(can('studio.generate')).data;
  return sandbox ? <LastClipOf projectId={sandbox.id} /> : null;
}
function LastClipOf({ projectId }: { projectId: string }) {
  const { x } = useScreensI18n();
  const jobs = useTakeJobs({ kind: 'sandbox', projectId }).data?.items;
  const last = jobs?.find(
    ({ status, taskType }) => status !== 'CANCELLED' && taskType === 'VIDEO_GENERATION',
  );
  if (!last) return null;
  const isReady = last.status === 'SUCCEEDED';
  const isRunning = isBeingMade(last.status);
  /** The rest has its reason and its buttons in the list. */
  const isWatched = isReady || isRunning;
  let state: ScreensKey = 'home.lastFailed';
  if (isReady) state = 'home.lastReady';
  else if (isRunning) state = 'home.lastRunning';
  // The answer of the seller was lost: nobody can say that it is being filmed.
  else if (isUnfinished(last.status)) state = 'home.lastUnknown';
  return (
    <Link
      href={`/studio/generate?show=${isWatched ? 'takes' : 'list'}`}
      className="-mt-3 flex min-h-14 items-center gap-3 rounded-card border border-line bg-surface-1 px-5 hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-focus"
      data-testid="home-last-clip"
      data-status={last.status}
    >
      {isRunning && <Spinner size={18} />}
      <span className="min-w-0 flex-1 text-title-sm">{x(state)}</span>
      <span className="text-label-lg text-link">{x(isWatched ? 'home.lastWatch' : 'home.lastWhy')}</span>
    </Link>
  );
}

const STATE: Partial<Record<NonNullable<StudioEpisode['scriptStatus']>, ScreensKey>> = {
  IN_REVIEW: 'home.state.review',
  APPROVED: 'home.state.noShots',
};

function ShotProgress({ episode, isOnly }: { episode: StudioEpisode; isOnly: boolean }) {
  const { x } = useScreensI18n();
  const { counts, isPending } = useFilmCounts(episode.id);
  if (isPending) return <span className="text-fg-subtle">…</span>;
  if (!counts?.shots)
    return x((episode.scriptStatus && STATE[episode.scriptStatus]) ?? 'home.state.noScript');
  const values = { done: counts.takes, total: counts.shots };
  return isOnly ? x('home.shot', values) : x('home.shotOfEpisode', { ...values, n: episode.episodeNumber });
}

/** The one button of a series: «Продолжить», and once every shot has a take the way to the film. It only opens the board. */
function NextButton({
  project,
  episode,
  page,
}: {
  project: ProjectSummary;
  episode: StudioEpisode | null;
  page: string;
}) {
  const { x } = useScreensI18n();
  const film = useFilmStep(episode?.id ?? '');
  const label = x(film === 'watch' ? 'film.watch' : film === 'go' ? 'film.go' : 'home.continue');
  const board = episode ? `${page}/episodes/${episode.id}` : page;
  return (
    <Button
      size="sm"
      variant="secondary"
      label={label}
      ariaLabel={`${label}: ${project.title}`}
      href={film === 'watch' ? `${board}?film=1` : board}
    />
  );
}

function ProjectCard({ project }: { project: ProjectSummary }) {
  const { x } = useScreensI18n();
  const episodes = useEpisodes(project.id);
  const [failedPoster, setFailedPoster] = useState<string | null>(null);
  const items = episodes.data?.items ?? [];
  const episode = currentEpisode(project, items);
  const url = project.posterUrl !== failedPoster ? project.posterUrl : null;
  const page = `/studio/p/${project.id}`;
  return (
    <article
      aria-labelledby={`project-${project.id}`}
      className="flex gap-4 rounded-card border border-line-subtle bg-surface-1 p-3"
      data-testid="home-project"
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a signed media URL, never optimised by Next
        <img
          src={url}
          alt=""
          loading="lazy"
          onError={() => setFailedPoster(url)}
          className="aspect-[9/16] w-20 shrink-0 rounded-frame object-cover"
        />
      ) : (
        <span
          aria-hidden
          className="grid aspect-[9/16] w-20 shrink-0 place-items-center rounded-frame bg-surface-3 type-headline-lg text-fg-muted"
        >
          {[...project.title.trim()][0]?.toUpperCase()}
        </span>
      )}
      <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
        <h3 id={`project-${project.id}`} className="line-clamp-2 max-w-full type-title-sm" dir="auto">
          <Link href={page} className="hover:underline">
            {project.title}
          </Link>
        </h3>
        <p className="text-body-sm text-fg-muted">
          {episodes.isPending ? (
            <span className="text-fg-subtle">…</span>
          ) : episode ? (
            <ShotProgress episode={episode} isOnly={items.length === 1} />
          ) : (
            !episodes.isError && x('home.state.noScript')
          )}
        </p>
        <span className="mt-auto pt-2">
          <NextButton project={project} episode={episode} page={page} />
        </span>
      </div>
    </article>
  );
}

function Projects() {
  const { x } = useScreensI18n();
  const pages = useCursorPages('cards');
  const query = useQuery({
    queryKey: ['studio', 'projects', 'cards', pages.cursor],
    queryFn: ({ signal }) =>
      api.studio.listProjects({ query: { limit: PAGE_SIZE, cursor: pages.cursor } }, { signal }),
    placeholderData: keepPreviousData,
  });
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data)
    return (
      <LoadingRegion className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {[0, 1, 2].map((n) => (
          <Skeleton key={n} shape="stat" />
        ))}
      </LoadingRegion>
    );
  if (query.data.items.length === 0) return <p className="text-body-md text-fg-muted">{x('home.empty')}</p>;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {query.data.items.map((project) => (
          <ProjectCard key={project.id} project={project} />
        ))}
      </div>
      {(pages.hasPrevious || query.data.nextCursor) && (
        <CursorPager
          page={pages.page}
          hasPrevious={pages.hasPrevious}
          hasNext={Boolean(query.data.nextCursor)}
          loading={query.isFetching}
          onPrevious={pages.previous}
          onNext={() => pages.next(query.data.nextCursor)}
        />
      )}
    </>
  );
}

export function StudioHome() {
  const { x } = useScreensI18n();
  const { can } = useSession();
  const { values, set } = useUrlFilters(['view', 'sort']);
  const [dialog, setDialog] = useState<'script' | 'empty' | null>(null);
  if (values.view === 'table') return <ProjectList onCards={() => set({ view: '', sort: '' })} />;
  const mayMake = can('studio.project.create') && can('studio.project.edit');
  return (
    <div className="grid gap-6" data-testid="studio-home">
      <div className="-mb-6">
        <PageHeader title={x('title.home')} />
      </div>
      <ConnectLine />
      {(mayMake || can('studio.generate')) && (
        <div className="grid gap-3 md:grid-cols-2">
          {mayMake && (
            <button
              type="button"
              className={START}
              onClick={() => setDialog('script')}
              data-testid="home-from-script"
            >
              <StartWords icon={FileText} title={x('home.fromScript')} hint={x('home.fromScriptHint')} />
            </button>
          )}
          {can('studio.generate') && (
            <Link href="/studio/generate" className={START} data-testid="home-clip">
              <StartWords icon={Clapperboard} title={x('home.clip')} hint={x('home.clipHint')} />
            </Link>
          )}
        </div>
      )}
      <LastClip />
      <section className="grid gap-3" aria-labelledby="home-projects">
        <header className="flex items-center justify-between gap-3">
          <h2 id="home-projects" className="type-title-lg">
            {x('home.projects')}
          </h2>
          <Button
            size="sm"
            variant="ghost"
            iconStart={Table2}
            label={x('home.table')}
            onClick={() => set({ view: 'table' })}
            testId="home-table"
          />
        </header>
        <Projects />
      </section>
      {dialog === 'script' && (
        <SeriesFromScript onClose={() => setDialog(null)} onEmptyProject={() => setDialog('empty')} />
      )}
      {dialog === 'empty' && <NewProjectDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
