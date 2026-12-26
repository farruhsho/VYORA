'use client';

import type { ProjectSummary } from '@platform/contracts';
import { studioRoutes } from '@platform/contracts/dist/routes/studio.routes';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { LayoutGrid, Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { CursorPager } from '@/components/ui/Pagination';
import { PageHeader } from '@/components/shell/StaffShell';
import { useScreensI18n } from '@/features/studio-board/messages';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { useSession } from '@/lib/session/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import { NewProjectDialog } from './NewProjectDialog';

const api = apiFor({ studio: studioRoutes });

type Gate = NonNullable<ProjectSummary['nextGate']>;
const GATE_VARIANT: Record<Gate['state'], BadgeVariant> = {
  NOT_REQUIRED: 'neutral',
  NOT_READY: 'neutral',
  READY: 'info',
  IN_REVIEW: 'info',
  CHANGES_REQUESTED: 'warning',
  REJECTED: 'danger',
  APPROVED: 'success',
  INVALIDATED: 'warning',
};

/** Episodes of one project and how many have an approved script (G1). One small request per row of the page. */
function EpisodeProgress({ projectId }: { projectId: string }) {
  const { x } = useScreensI18n();
  const episodes = useQuery({
    queryKey: ['video-studio', 'screens', 'episodes', projectId],
    queryFn: ({ signal }) =>
      api.studio.listEpisodes({ params: { projectId }, query: { limit: 100 } }, { signal }),
    staleTime: 30_000,
  });
  if (!episodes.data) return <span className="text-fg-subtle">…</span>;
  const items = episodes.data.items;
  if (items.length === 0) return <span className="text-fg-subtle">{x('projects.episodesNone')}</span>;
  const approved = items.filter((episode) => episode.scriptStatus === 'APPROVED').length;
  return <span>{x('projects.episodesValue', { n: items.length, approved })}</span>;
}

/**
 * S01 as a table, with each project's episodes and «Новый проект». A row opens the series page. `onCards` goes back to the
 * cards of the home screen.
 */
export function ProjectList({ onCards }: { onCards?: () => void } = {}) {
  const { t, format } = useI18n();
  const { x } = useScreensI18n();
  const { can } = useSession();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const { values, set } = useUrlFilters(['sort']);
  const sort = ['title', '-title', 'updatedAt'].find((value) => value === values.sort) as
    'title' | '-title' | 'updatedAt' | undefined;
  const pages = useCursorPages(values.sort);
  const query = useQuery({
    queryKey: ['studio', 'projects', sort, pages.cursor],
    queryFn: ({ signal }) => api.studio.listProjects({ query: { sort, cursor: pages.cursor } }, { signal }),
    placeholderData: keepPreviousData,
  });

  const columns: Column<ProjectSummary>[] = [
    {
      id: 'project',
      header: t('staff.project'),
      sortKey: 'title',
      cell: (row) => (
        <>
          <span className="type-title-sm" dir="auto">
            {row.title}
          </span>
          <span className="block text-caption text-fg-subtle">
            <bdi>{row.owner.displayName}</bdi>
          </span>
        </>
      ),
    },
    { id: 'stage', header: t('staff.stage'), cell: (row) => t(`staff.stage${row.column}`) },
    { id: 'episodes', header: x('projects.episodes'), cell: (row) => <EpisodeProgress projectId={row.id} /> },
    {
      id: 'progress',
      header: t('staff.progress'),
      align: 'end',
      cell: (row) =>
        row.targetEpisodeCount === null
          ? format.number(row.publishedEpisodeCount)
          : t('staff.progressValue', { done: row.publishedEpisodeCount, total: row.targetEpisodeCount }),
    },
    {
      id: 'gate',
      header: t('staff.nextGate'),
      cell: (row) =>
        row.nextGate && (
          <Badge variant={GATE_VARIANT[row.nextGate.state]} label={t(`staff.gate${row.nextGate.gate}`)} />
        ),
    },
    {
      id: 'budget',
      header: t('staff.budget'),
      align: 'end',
      cell: (row) =>
        // No limit, or one of 0, is none that anybody set, and it blocks nothing: only the limits of the platform do.
        !row.budget || row.budget.limitMicrosUsd === 0
          ? t('staff.budgetSpent', { spent: format.usdMicros(row.budget?.spentMicrosUsd ?? 0) })
          : t('staff.budgetValue', {
              spent: format.usdMicros(row.budget.spentMicrosUsd),
              limit: format.usdMicros(row.budget.limitMicrosUsd),
            }),
    },
    {
      id: 'blockers',
      header: t('staff.blockersTitle'),
      cell: (row) => (
        <span className={row.blockerCount > 0 ? 'text-warning' : 'text-fg-subtle'}>
          {t('staff.blockers', { n: row.blockerCount })}
        </span>
      ),
    },
    {
      id: 'updated',
      header: t('staff.updated'),
      sortKey: 'updatedAt',
      cell: (row) => format.relative(row.updatedAt),
    },
  ];
  return (
    <>
      <PageHeader
        title={x('title.home')}
        body={t('staff.projectsBody')}
        actions={
          <>
            {onCards && (
              <Button variant="ghost" iconStart={LayoutGrid} label={x('home.cards')} onClick={onCards} />
            )}
            {can('studio.project.create') && (
              <Button
                variant="primary"
                iconStart={Plus}
                label={x('projects.new')}
                onClick={() => setCreating(true)}
                testId="projects-new"
              />
            )}
          </>
        }
      />
      <DataTable
        caption={t('staff.projectsTitle')}
        columns={columns}
        rows={query.data?.items}
        rowKey={(row) => row.id}
        rowLabel={(row) => x('projects.open', { title: row.title })}
        onRowOpen={(row) => router.push(`/studio/p/${row.id}`)}
        sort={sort ?? '-updatedAt'}
        onSortChange={(next) => set({ sort: next === '-updatedAt' ? '' : next })}
        loading={query.isFetching}
        error={query.isError ? query.error : undefined}
        onRetry={() => void query.refetch()}
        empty={{ title: t('staff.projectsEmptyTitle'), body: t('staff.projectsEmptyBody') }}
        footer={
          <CursorPager
            page={pages.page}
            hasPrevious={pages.hasPrevious}
            hasNext={Boolean(query.data?.nextCursor)}
            loading={query.isFetching}
            onPrevious={pages.previous}
            onNext={() => pages.next(query.data?.nextCursor)}
          />
        }
      />
      {creating && <NewProjectDialog onClose={() => setCreating(false)} />}
    </>
  );
}
