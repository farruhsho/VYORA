'use client';

import type { AdminEpisodeDetail, MediaEpisode } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CalendarDays, Send } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, ReasonDialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Failure, reasonOptions, Section, useOwnerChange } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import type { MessageKey } from '@/i18n/messages';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import {
  api,
  episodeCode,
  Fact,
  keys,
  StateBadge,
  Thumb,
  useLabel,
  useLanguageName,
  wholeSeconds,
} from './parts';

/** The video is still being prepared: the page looks again by itself, so the next step appears without a reload. */
const lookAgain = (...states: (AdminEpisodeDetail['processing'] | undefined)[]) =>
  states.some((state) => state === 'PENDING' || state === 'PROCESSING') && 5000;

/** A06 detail: metadata, encode, quality checks, audio and subtitle tracks, files and publication of one episode. */
export function EpisodeDetail({ episodeId }: { episodeId: string }) {
  const { t } = useI18n();
  const { can } = useSession();
  const query = useQuery({
    queryKey: keys.episodeOne(episodeId),
    queryFn: ({ signal }) => api.admin.getEpisode({ params: { episodeId } }, { signal }),
    refetchInterval: ({ state }) => lookAgain(state.data?.processing),
  });
  const canSeeMedia = can(['content.preview', 'content.edit', 'studio.project.read']);
  const media = useQuery({
    queryKey: [...keys.episodeOne(episodeId), 'media'],
    queryFn: ({ signal }) => api.media.getEpisodeMedia({ params: { episodeId } }, { signal }),
    enabled: canSeeMedia,
    refetchInterval: ({ state }) => lookAgain(...(state.data?.videoAssets ?? []).map(({ status }) => status)),
  });
  const back = (
    <Button variant="link" iconStart={ArrowLeft} label={t('content.backToEpisodes')} href="/admin/episodes" />
  );
  if (query.isError && !query.data) {
    return (
      <>
        {back}
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </>
    );
  }
  if (!query.data) {
    return (
      <LoadingRegion className="grid gap-3">
        <Skeleton shape="row" />
        <Skeleton shape="row" />
      </LoadingRegion>
    );
  }
  const episode = query.data;
  return (
    <>
      {back}
      <PageHeader
        title={episode.title}
        body={`${episode.seriesTitle} · ${episode.kind === 'TRAILER' ? t('content.trailer') : episodeCode(episode)}`}
        bodyVisible
        actions={<Actions episode={episode} />}
      />
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <StateBadge group="episodeStatus" value={episode.status} />
        {episode.processing && <StateBadge group="processing" value={episode.processing} />}
        <Button
          size="sm"
          variant="secondary"
          label={t('content.openSeries')}
          href={`/admin/series/${episode.seriesId}`}
        />
      </div>
      <div className="grid grid-cols-1 gap-10">
        <Details episode={episode} />
        <Quality episode={episode} />
        {canSeeMedia &&
          (media.isError && !media.data ? (
            <ErrorState error={media.error} onRetry={() => void media.refetch()} />
          ) : !media.data ? (
            <Skeleton shape="row" />
          ) : (
            <Media media={media.data} />
          ))}
      </div>
    </>
  );
}

function Actions({ episode }: { episode: AdminEpisodeDetail }) {
  const { t } = useI18n();
  const e = useEconomyText();
  const { can } = useSession();
  const [asking, setAsking] = useState<'submit' | 'unpublish' | null>(null);
  const submit = useOwnerChange({
    run: () => api.admin.submitEpisode({ params: { episodeId: episode.id } }),
    invalidate: keys.episodes,
    also: keys.queue,
    done: () => t('content.episodeSubmitted'),
  });
  const unpublish = useOwnerChange({
    run: (reason: { code: string; text: string }) =>
      api.admin.unpublishEpisode({
        params: { episodeId: episode.id },
        body: { reasonCode: reason.code as never, reasonText: reason.text },
      }),
    invalidate: keys.episodes,
    done: () => t('content.episodeUnpublished'),
  });
  const canSubmit =
    (episode.status === 'DRAFT' || episode.status === 'UNPUBLISHED') &&
    can(['studio.publication.submit', 'content.edit']);
  const inQueue = ['READY_FOR_REVIEW', 'APPROVED', 'SCHEDULED', 'SCHEDULE_FAILED'].includes(episode.status);
  // Only a public episode can be taken down; a scheduled one is stopped by cancelling its schedule in the queue.
  const canUnpublish = episode.status === 'PUBLISHED' && can('content.unpublish');
  return (
    <>
      {canSubmit && (
        <Button
          // The next step of a finished episode; without a ready video the check would refuse it.
          variant={episode.status === 'DRAFT' && episode.processing === 'READY' ? 'primary' : 'secondary'}
          iconStart={Send}
          label={t('content.submitToQueue')}
          onClick={() => setAsking('submit')}
        />
      )}
      {inQueue && can('content.publish') && (
        <Button
          variant="secondary"
          iconStart={CalendarDays}
          label={t('content.openInQueue')}
          href={`/admin/publishing?review=${episode.id}`}
        />
      )}
      {canUnpublish && (
        <Button variant="secondary" label={t('content.unpublish')} onClick={() => setAsking('unpublish')} />
      )}
      <div className="w-full">
        <Failure
          error={submit.failure ?? unpublish.failure}
          explain={{ GATE_NOT_PASSED: t('content.submitGate') }}
        />
      </div>
      <ConfirmDialog
        open={asking === 'submit'}
        onClose={() => setAsking(null)}
        onConfirm={() => submit.mutation.mutate(undefined, { onSuccess: () => setAsking(null) })}
        loading={submit.mutation.isPending}
        title={t('content.submitTitle')}
        body={t('content.submitBody')}
        confirmLabel={t('content.submitToQueue')}
      />
      <ReasonDialog
        open={asking === 'unpublish'}
        onClose={() => setAsking(null)}
        onConfirm={(reason) => unpublish.mutation.mutate(reason, { onSuccess: () => setAsking(null) })}
        loading={unpublish.mutation.isPending}
        danger
        title={t('content.unpublishEpisodeTitle')}
        body={t('content.unpublishEpisodeBody')}
        confirmLabel={t('content.unpublish')}
        reasons={reasonOptions(e)}
      />
      {submit.dialog}
      {unpublish.dialog}
    </>
  );
}

function Details({ episode }: { episode: AdminEpisodeDetail }) {
  const { t, format } = useI18n();
  const label = useLabel();
  const language = useLanguageName();
  return (
    <Section id="details" title={t('content.details')}>
      <div className="flex flex-wrap gap-6">
        <Thumb url={episode.poster?.url} alt="" size="lg" />
        <dl className="grid min-w-0 flex-1 grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Fact label={t('content.duration')}>
            {episode.durationMs ? format.duration(wholeSeconds(episode.durationMs)) : null}
          </Fact>
          <Fact label={t('content.originalLanguage')}>{language(episode.originalLanguageCode)}</Fact>
          <Fact label={t('content.rating')}>
            {episode.ratingOverride ? label('rating', episode.ratingOverride) : t('content.ratingOfSeries')}
          </Fact>
          <Fact label={t('content.access')}>
            {label('effectiveAccess', episode.access.effectiveAccess)}
            {episode.access.effectivePrice !== null &&
              ` · ${t('content.coins', { n: episode.access.effectivePrice })}`}
          </Fact>
          <Fact label={t('content.aiGenerated')}>
            {episode.isAiGenerated ? t('content.yes') : t('content.no')}
          </Fact>
          <Fact label={t('content.rights')}>
            {episode.hasRightsRecord
              ? episode.rightsChecklistStatus
                ? label('rightsStatus', episode.rightsChecklistStatus)
                : t('content.rightsRecorded')
              : t('content.rightsMissing')}
          </Fact>
          <Fact label={t('content.scheduledAt')}>
            {episode.publishAt && format.date(episode.publishAt, 'dateTime')}
          </Fact>
          <Fact label={t('content.publishedAt')}>
            {episode.publishedAt && format.date(episode.publishedAt, 'dateTime')}
          </Fact>
          <Fact label={t('content.unlocks')}>{format.number(episode.unlockCount)}</Fact>
          <Fact label={t('content.translations')}>
            {episode.translations.map((tr) => tr.languageCode.toUpperCase()).join(' · ')}
          </Fact>
        </dl>
      </div>
    </Section>
  );
}

/** The automated checks the media pipeline writes today (media/render/*.handler.ts); each has a name and a hint in ru and en. */
const KNOWN_CHECKS = new Set([
  'video_decodes',
  'video_aspect_ratio',
  'video_resolution',
  'video_black',
  'video_frozen',
  'audio_video_offset',
  'audio_silent',
  'audio_loudness',
  'audio_true_peak',
  'audio_duration',
  'subtitle_overlap',
  'subtitle_end',
  'subtitle_reading_speed',
]);

function Quality({ episode }: { episode: AdminEpisodeDetail }) {
  const { t, format } = useI18n();
  const qc = episode.qc;
  return (
    <Section
      id="quality"
      title={t('content.qcTitle')}
      body={qc ? t('content.qcCheckedAt', { when: format.date(qc.createdAt, 'dateTime') }) : undefined}
      bodyVisible
    >
      {!qc ? (
        <EmptyState compact title={t('content.qcEmptyTitle')} body={t('content.qcEmptyBody')} />
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <StateBadge group="qc" value={qc.result} />
            {qc.blockingFailures > 0 && (
              <Badge variant="danger" label={t('content.blockingFailures', { n: qc.blockingFailures })} />
            )}
            {qc.warnings > 0 && <Badge variant="warning" label={t('content.warnings', { n: qc.warnings })} />}
          </div>
          <ul className="divide-y divide-line-subtle border-y border-line-subtle">
            {qc.checks.map((check) => (
              <li key={check.check} className="flex flex-wrap items-start gap-x-4 gap-y-1 py-2">
                <StateBadge group="qc" value={check.result} />
                <span className="min-w-0 flex-1">
                  {KNOWN_CHECKS.has(check.check) ? (
                    <span className="block" title={check.check}>
                      {t(`content.qcCheck_${check.check}` as MessageKey)}
                    </span>
                  ) : (
                    <span className="type-mono-md">{check.check}</span>
                  )}
                  {KNOWN_CHECKS.has(check.check) && (
                    <span className="block text-caption text-fg-muted">
                      {t(`content.qcHint_${check.check}` as MessageKey)}
                    </span>
                  )}
                  {(check.value || check.threshold) && (
                    <span className="block text-caption text-fg-muted">
                      {[check.value, check.threshold && t('content.threshold', { value: check.threshold })]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                  {/* The server words the detail in English: shown only for a check this screen cannot name. */}
                  {check.detail && !KNOWN_CHECKS.has(check.check) && (
                    <span className="block text-caption text-fg-muted">{check.detail}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Section>
  );
}

function Media({ media }: { media: MediaEpisode }) {
  const { t, format } = useI18n();
  const label = useLabel();
  const language = useLanguageName();
  const video = media.videoAssets.find((asset) => asset.isCurrent) ?? media.videoAssets[0];
  return (
    <>
      <Section id="video" title={t('content.videoTitle')} body={t('content.videoBody')}>
        {media.videoAssets.length === 0 ? (
          <EmptyState compact title={t('content.noVideoTitle')} body={t('content.noVideoBody')} />
        ) : (
          <ul className="divide-y divide-line-subtle border-y border-line-subtle">
            {media.videoAssets.map((asset) => (
              <li key={asset.id} className="grid gap-1 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-body-md">{t('content.encodeVersion', { n: asset.encodeVersion })}</p>
                  <StateBadge group="processing" value={asset.status} />
                  {asset === video && asset.isCurrent && (
                    <Badge variant="info" label={t('content.current')} />
                  )}
                </div>
                <p className="text-caption text-fg-muted">
                  {[
                    asset.width && asset.height && `${asset.width}×${asset.height}`,
                    asset.durationMs && format.duration(wholeSeconds(asset.durationMs)),
                    asset.renditions.length > 0 &&
                      t('content.renditions', {
                        list: asset.renditions.map((r) => `${r.height}p ${r.bitrateKbps} kbps`).join(', '),
                      }),
                    asset.readyAt && t('content.readyAt', { when: format.date(asset.readyAt, 'dateTime') }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {asset.failedReason && <p className="text-caption text-danger">{asset.failedReason}</p>}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="tracks" title={t('content.tracksTitle')} body={t('content.tracksBody')}>
        {media.audioTracks.length + media.subtitleTracks.length === 0 ? (
          <EmptyState compact title={t('content.noTracksTitle')} body={t('content.noTracksBody')} />
        ) : (
          <ul className="divide-y divide-line-subtle border-y border-line-subtle">
            {media.audioTracks.map((track) => (
              <li key={track.id} className="flex flex-wrap items-center gap-2 py-2">
                <Badge variant="neutral" label={t('content.audio')} />
                <span className="text-body-sm">
                  {language(track.languageCode)} · {label('audioKind', track.kind)}
                </span>
                <StateBadge group="trackState" value={track.state} />
                {track.isDefault && <Badge variant="info" label={t('content.default')} />}
                {track.isAiVoice && <Badge variant="ai" label={t('content.aiVoice')} />}
              </li>
            ))}
            {media.subtitleTracks.map((track) => (
              <li key={track.id} className="flex flex-wrap items-center gap-2 py-2">
                <Badge variant="neutral" label={t('content.subtitles')} />
                <span className="text-body-sm">
                  {language(track.languageCode)} · {label('subtitleKind', track.kind)}
                </span>
                <StateBadge group="trackState" value={track.state} />
                {track.isMachineTranslated && <Badge variant="ai" label={t('content.machineTranslated')} />}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section id="files" title={t('content.filesTitle')}>
        {media.files.length === 0 ? (
          <EmptyState compact title={t('content.noFilesTitle')} body={t('content.noFilesBody')} />
        ) : (
          <ul className="divide-y divide-line-subtle border-y border-line-subtle">
            {media.files.map((file) => (
              <li key={`${file.role}-${file.asset.id}`} className="flex flex-wrap items-center gap-2 py-2">
                <span className="text-body-sm">{label('role', file.role)}</span>
                {file.languageCode && <Badge variant="neutral" label={file.languageCode.toUpperCase()} />}
                <StateBadge group="mediaStatus" value={file.asset.status} />
                {!file.isCurrent && <Badge variant="neutral" label={t('content.previous')} />}
                <span className="min-w-0 truncate text-caption text-fg-muted">
                  {file.asset.originalFilename}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
