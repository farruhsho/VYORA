'use client';

import type { AdminPublicationReview, AdminPublishingItem } from '@platform/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Choice';
import { DataTable, type Column } from '@/components/ui/DataTable';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { CursorPager } from '@/components/ui/Pagination';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Tabs } from '@/components/ui/Tabs';
import { Failure, useOwnerChange } from '@/features/economy/parts';
import type { MessageKey } from '@/i18n/messages';
import { useI18n } from '@/i18n/provider';
import { useCursorPages } from '@/lib/utils/useCursorPages';
import { useUrlFilters } from '@/lib/utils/useUrlFilters';
import {
  api,
  CardList,
  episodeCode,
  keys,
  LanguageList,
  StateBadge,
  useLabel,
  useLanguageName,
} from './parts';

const STATES = ['TO_REVIEW', 'SCHEDULED', 'SCHEDULE_FAILED'] as const;
type QueueState = (typeof STATES)[number];
const isState = (value: string): value is QueueState => (STATES as readonly string[]).includes(value);

/** A34: what waits for review, what is scheduled and what failed to go out. Every decision is per episode (G8). */
/**
 * The server explains each blocker in English only, so the screen says what is missing per gate in the reader's
 * language: one line per gate, in the server's order.
 */
const BLOCKER_TEXT: Partial<Record<string, MessageKey>> = {
  G4_SCENE_OUTPUT: 'content.blocker_G4_SCENE_OUTPUT',
  G5_AUTOMATED_QC: 'content.blocker_G5_AUTOMATED_QC',
  G6_RIGHTS: 'content.blocker_G6_RIGHTS',
  G7_LANGUAGE_VERSION: 'content.blocker_G7_LANGUAGE_VERSION',
  G8_PUBLICATION: 'content.blocker_G8_PUBLICATION',
};
const blockerLines = (blockers: AdminPublicationReview['blockers']) => [
  ...new Set(blockers.map(({ gate }) => gate)),
];

export function PublishingQueue() {
  const { t, format } = useI18n();
  const { values, set } = useUrlFilters(['state', 'review']);
  const state: QueueState = isState(values.state) ? values.state : 'TO_REVIEW';
  const pages = useCursorPages(state);
  const query = useQuery({
    queryKey: [...keys.queue, state, pages.cursor],
    queryFn: ({ signal }) =>
      api.admin.listPublishingQueue({ query: { state, cursor: pages.cursor } }, { signal }),
    placeholderData: keepPreviousData,
  });
  const rows = query.data?.items;
  const open = (row: AdminPublishingItem) => set({ review: row.episode.id });

  const columns: Column<AdminPublishingItem>[] = [
    {
      id: 'episode',
      header: t('content.episode'),
      width: '18rem',
      cell: (row) => (
        <span className="grid">
          <span className="text-caption text-fg-subtle">
            <bdi>{row.episode.seriesTitle}</bdi> · {episodeCode(row.episode)}
          </span>
          <bdi className="line-clamp-1">{row.episode.title}</bdi>
        </span>
      ),
    },
    {
      id: 'kind',
      header: t('content.queueKind'),
      cell: (row) => (row.kind === 'EPISODE' ? t('content.queueKindEpisode') : t('content.queueKindTracks')),
    },
    {
      id: 'languages',
      header: t('content.languages'),
      cell: (row) => <LanguageList codes={row.languages} />,
    },
    { id: 'producer', header: t('content.producer'), cell: (row) => row.producer?.displayName ?? null },
    {
      id: 'when',
      header: state === 'TO_REVIEW' ? t('content.submittedAt') : t('content.scheduledAt'),
      cell: (row) => {
        const when = state === 'TO_REVIEW' ? row.submittedAt : row.publishAt;
        return when ? <span className="whitespace-nowrap">{format.date(when, 'dateTime')}</span> : null;
      },
    },
    {
      id: 'blockers',
      header: t('content.blockers'),
      cell: (row) =>
        // The stored reason is the server's own English text; the review lists what is missing now, translated.
        row.failure ? (
          <span className="text-caption text-danger">{t('content.scheduleFailedNote')}</span>
        ) : row.blockers > 0 ? (
          <Badge variant="warning" label={t('content.blockersCount', { n: row.blockers })} />
        ) : (
          <Badge variant="success" label={t('content.readyToPublish')} />
        ),
    },
  ];

  const pager = (
    <CursorPager
      page={pages.page}
      hasPrevious={pages.hasPrevious}
      hasNext={Boolean(query.data?.nextCursor)}
      loading={query.isFetching}
      onPrevious={pages.previous}
      onNext={() => pages.next(query.data?.nextCursor)}
    />
  );

  return (
    <>
      <PageHeader title={t('content.queueTitle')} body={t('content.queueBody')} />
      <div className="mb-4 overflow-x-auto">
        <Tabs
          label={t('content.queueTitle')}
          variant="pill"
          value={state}
          onChange={(next) => set({ state: next === 'TO_REVIEW' ? '' : next })}
          items={STATES.map((id) => ({ id, label: t(`content.queue_${id}`) }))}
        />
      </div>
      <div className={rows && rows.length > 0 ? 'hidden md:block' : undefined}>
        <DataTable
          caption={t('content.queueTitle')}
          columns={columns}
          rows={rows}
          rowKey={(row) => `${row.episode.id}-${row.kind}`}
          rowLabel={(row) => `${row.episode.seriesTitle} ${episodeCode(row.episode)}`}
          onRowOpen={open}
          loading={query.isFetching}
          error={query.isError ? query.error : undefined}
          onRetry={() => void query.refetch()}
          empty={{
            title: t(`content.queueEmpty_${state}`),
            body: t('content.queueEmptyBody'),
            variant: 'cleared',
          }}
          footer={pager}
        />
      </div>
      <CardList
        rows={rows}
        rowKey={(row) => `${row.episode.id}-${row.kind}`}
        render={(row) => (
          <button
            type="button"
            onClick={() => open(row)}
            className="grid w-full gap-1 rounded-card border border-line-subtle bg-surface-1 p-3 text-start hover:bg-surface-2"
          >
            <span className="text-caption text-fg-subtle">
              <bdi>{row.episode.seriesTitle}</bdi> · {episodeCode(row.episode)}
            </span>
            <bdi className="text-label-lg">{row.episode.title}</bdi>
            <span className="flex flex-wrap gap-1">
              <Badge
                variant="neutral"
                label={row.kind === 'EPISODE' ? t('content.queueKindEpisode') : t('content.queueKindTracks')}
              />
              {row.blockers > 0 ? (
                <Badge variant="warning" label={t('content.blockersCount', { n: row.blockers })} />
              ) : (
                <Badge variant="success" label={t('content.readyToPublish')} />
              )}
            </span>
            {row.failure && (
              <span className="text-caption text-danger">{t('content.scheduleFailedNote')}</span>
            )}
          </button>
        )}
      />
      {rows && rows.length > 0 && <div className="mt-3 md:hidden">{pager}</div>}
      {values.review && <Review episodeId={values.review} onClose={() => set({ review: '' })} />}
    </>
  );
}

/** Local time for the `datetime-local` field, one hour from now. */
const inAnHour = () => {
  const date = new Date(Date.now() + 3_600_000);
  date.setSeconds(0, 0);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

function Review({ episodeId, onClose }: { episodeId: string; onClose: () => void }) {
  const { t, format } = useI18n();
  const label = useLabel();
  const language = useLanguageName();
  const query = useQuery({
    queryKey: [...keys.queue, 'review', episodeId],
    queryFn: ({ signal }) => api.admin.getPublicationReview({ params: { episodeId } }, { signal }),
  });
  const review = query.data;
  const [mode, setMode] = useState<'decide' | 'schedule' | 'changes'>('decide');
  const [when, setWhen] = useState(inAnHour);
  const [comment, setComment] = useState('');
  const [trackIds, setTrackIds] = useState<string[] | null>(null);

  const approvedTracks = review
    ? [
        ...review.media.audioTracks.map((track) => ({ ...track, type: 'audio' as const })),
        ...review.media.subtitleTracks.map((track) => ({ ...track, type: 'subtitles' as const })),
      ].filter((track) => track.state === 'APPROVED')
    : [];
  const chosen = trackIds ?? approvedTracks.map((track) => track.id);

  const decide = useOwnerChange({
    run: (action: 'publish' | 'schedule' | 'unschedule' | 'changes') => {
      const r = review as AdminPublicationReview;
      const params = { episodeId };
      const note = comment.trim() || undefined;
      if (action === 'publish')
        return api.admin.publishEpisode({
          params,
          body: { contentHash: r.contentHash, trackIds: chosen, comment: note },
        });
      if (action === 'schedule')
        return api.admin.scheduleEpisode({
          params,
          body: {
            contentHash: r.contentHash,
            trackIds: chosen,
            comment: note,
            publishAt: new Date(when).toISOString(),
          },
        });
      if (action === 'unschedule') return api.admin.unscheduleEpisode({ params });
      return api.admin.requestEpisodeChanges({
        params,
        body: { contentHash: r.contentHash, comment: comment.trim() },
      });
    },
    invalidate: keys.queue,
    also: keys.episodes,
    done: (_, action) => t(`content.decided_${action}`),
  });
  const run = (action: 'publish' | 'schedule' | 'unschedule' | 'changes') =>
    decide.mutation.mutate(action, { onSuccess: onClose });

  const blocked = !review || review.blockers.length > 0 || review.selfApproval === 'FORBIDDEN';
  const busy = decide.mutation.isPending;
  const scheduled = review?.episode.status === 'SCHEDULED';

  const actions =
    mode === 'schedule'
      ? {
          primary: {
            label: t('content.schedule'),
            disabled: blocked || !when || Number.isNaN(Date.parse(when)),
            loading: busy,
            onClick: () => run('schedule'),
          },
          secondary: { label: t('content.back'), onClick: () => setMode('decide') },
        }
      : mode === 'changes'
        ? {
            primary: {
              label: t('content.sendBack'),
              variant: 'danger' as const,
              disabled: !review || comment.trim().length < 10,
              loading: busy,
              onClick: () => run('changes'),
            },
            secondary: { label: t('content.back'), onClick: () => setMode('decide') },
          }
        : {
            primary: {
              label: t('content.publishNow'),
              disabled: blocked,
              loading: busy,
              onClick: () => run('publish'),
            },
            secondary: { label: t('common.close'), onClick: onClose },
          };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      dismissible={!busy}
      title={
        review ? `${review.episode.seriesTitle} · ${episodeCode(review.episode)}` : t('content.reviewTitle')
      }
      description={review?.episode.title}
      primaryAction={actions.primary}
      secondaryAction={actions.secondary}
      testId="app-publication-review"
    >
      {query.isError && !review ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : !review ? (
        <LoadingRegion className="grid gap-2">
          <Skeleton shape="row" />
          <Skeleton shape="row" />
        </LoadingRegion>
      ) : (
        <div className="grid gap-5">
          {review.selfApproval === 'FORBIDDEN' && (
            <Banner variant="danger" body={t('content.selfForbidden')} />
          )}
          {review.selfApproval === 'FLAGGED' && <Banner variant="warning" body={t('content.selfFlagged')} />}
          {review.blockers.length > 0 && (
            <Banner
              variant="warning"
              title={t('content.blockersTitle')}
              body={
                <ul className="list-disc ps-5">
                  {blockerLines(review.blockers).map((gate) => (
                    <li key={gate ?? 'other'}>
                      {gate
                        ? `${label('gate', gate)}: ${t(BLOCKER_TEXT[gate] ?? 'content.blocker_other')}`
                        : t('content.blocker_other')}
                    </li>
                  ))}
                </ul>
              }
            />
          )}
          <div>
            <h3 className="mb-2 text-label-lg">{t('content.gatesTitle')}</h3>
            <ul className="grid gap-1">
              {review.gates.map((gate) => (
                <li
                  key={`${gate.gate}-${gate.languageCode ?? ''}`}
                  className="flex flex-wrap items-center gap-2"
                >
                  <Badge
                    variant={
                      gate.state === 'APPROVED' || gate.state === 'NOT_REQUIRED'
                        ? 'success'
                        : gate.state === 'REJECTED'
                          ? 'danger'
                          : 'warning'
                    }
                    label={label('gateState', gate.state)}
                  />
                  <span className="text-body-sm">
                    {label('gate', gate.gate)}
                    {gate.languageCode && ` · ${language(gate.languageCode)}`}
                  </span>
                  {gate.decidedBy && (
                    <span className="text-caption text-fg-muted">
                      {gate.decidedBy.displayName}
                      {gate.decidedAt && `, ${format.date(gate.decidedAt, 'dateTime')}`}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
          {review.episode.qc && (
            <p className="flex flex-wrap items-center gap-2 text-body-sm">
              {t('content.qcTitle')}: <StateBadge group="qc" value={review.episode.qc.result} />
            </p>
          )}
          {review.cost && (
            <p className="text-body-sm">
              {t('content.cost', { amount: format.usdMicros(review.cost.totalMicrosUsd) })}
            </p>
          )}
          {mode !== 'changes' && (
            <fieldset className="grid gap-1">
              <legend className="mb-1 text-label-lg">{t('content.tracksToPublish')}</legend>
              {approvedTracks.length === 0 ? (
                <p className="text-body-sm text-fg-muted">{t('content.noApprovedTracks')}</p>
              ) : (
                approvedTracks.map((track) => (
                  <Checkbox
                    key={track.id}
                    label={`${track.type === 'audio' ? t('content.audio') : t('content.subtitles')}: ${language(track.languageCode)} (${track.label})`}
                    checked={chosen.includes(track.id)}
                    onChange={(on) =>
                      setTrackIds(on ? [...chosen, track.id] : chosen.filter((id) => id !== track.id))
                    }
                  />
                ))
              )}
            </fieldset>
          )}
          {mode === 'schedule' && (
            <FormField label={t('content.publishAt')} helper={t('content.publishAtHelp')}>
              <input
                type="datetime-local"
                value={when}
                onChange={(event) => setWhen(event.target.value)}
                className="min-h-11 w-full rounded-control border border-line bg-surface-1 px-3 text-body-md"
              />
            </FormField>
          )}
          <FormField
            label={mode === 'changes' ? t('content.changesComment') : t('content.comment')}
            helper={mode === 'changes' ? t('content.changesCommentHelp') : undefined}
            required={mode === 'changes'}
          >
            <Input
              value={comment}
              onChange={setComment}
              multiline
              maxLength={mode === 'changes' ? 4000 : 1000}
            />
          </FormField>
          {mode === 'decide' && (
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                label={scheduled ? t('content.moveSchedule') : t('content.scheduleLater')}
                disabled={blocked}
                onClick={() => setMode('schedule')}
              />
              {scheduled && (
                <Button
                  size="sm"
                  variant="secondary"
                  label={t('content.unschedule')}
                  loading={busy}
                  onClick={() => run('unschedule')}
                />
              )}
              <Button
                size="sm"
                variant="ghost"
                label={t('content.requestChanges')}
                onClick={() => setMode('changes')}
              />
            </div>
          )}
          <Failure
            error={decide.failure}
            explain={{
              APPROVAL_VOID: t('content.approvalVoid'),
              SELF_APPROVAL_FORBIDDEN: t('content.selfForbidden'),
              GATE_NOT_PASSED: t('content.publishGate'),
            }}
          />
        </div>
      )}
      {decide.dialog}
    </Dialog>
  );
}
