'use client';

import type {
  AdminSeriesDetail,
  AdminSeriesTranslation,
  AdminUpdateSeriesRequest,
  ContentRating,
  SeriesCompletion,
} from '@platform/contracts';
import { LAUNCH_LOCALES } from '@platform/contracts/dist/common';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Check, ListVideo, Pencil, Plus } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Checkbox, Switch } from '@/components/ui/Choice';
import { ConfirmDialog, Dialog, ReasonDialog } from '@/components/ui/Dialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Failure, reasonOptions, Section, useOwnerChange } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';
import { ApiError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { ImagePicker } from './ImagePicker';
import {
  api,
  Fact,
  keys,
  LanguageList,
  RATINGS,
  StateBadge,
  Thumb,
  useLabel,
  useLanguageName,
} from './parts';

/** A05 detail: metadata, pictures, genres, rating, AI disclosure, translations and publication of one series. */
export function SeriesDetail({ seriesId }: { seriesId: string }) {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: keys.seriesOne(seriesId),
    queryFn: ({ signal }) => api.admin.getSeries({ params: { seriesId } }, { signal }),
  });
  const back = (
    <Button variant="link" iconStart={ArrowLeft} label={t('content.backToSeries')} href="/admin/series" />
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
        <Skeleton shape="row" />
      </LoadingRegion>
    );
  }
  const series = query.data;
  return (
    <>
      {back}
      <PageHeader title={series.title} actions={<Publication series={series} />} />
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <StateBadge group="seriesStatus" value={series.status} />
        <Button
          size="sm"
          variant="secondary"
          iconStart={ListVideo}
          label={t('content.openEpisodes', { n: series.episodeCount })}
          href={`/admin/episodes?seriesId=${series.id}`}
        />
      </div>
      <div className="grid grid-cols-1 gap-10">
        <Pictures series={series} />
        <Details series={series} />
        <Translations series={series} />
        <Access series={series} />
      </div>
    </>
  );
}

/**
 * The publish dialog has no fields, so a VALIDATION_FAILED names what the title still lacks (a poster, a synopsis)
 * instead of the general "check the marked fields".
 */
function missingForPublication(t: ReturnType<typeof useI18n>['t'], error: unknown): string {
  const issues = error instanceof ApiError && Array.isArray(error.details) ? error.details : [];
  const parts = issues
    .map((issue: unknown) => (issue as { path?: unknown } | null)?.path)
    .filter((path): path is 'posterAssetId' | 'synopsis' => path === 'posterAssetId' || path === 'synopsis')
    .map((path) => t(`content.publishMissing_${path}`));
  return parts.length > 0
    ? t('content.publishMissing', { list: [...new Set(parts)].join(', ') })
    : t('content.publishGate');
}

function Publication({ series }: { series: AdminSeriesDetail }) {
  const { t } = useI18n();
  const e = useEconomyText();
  const { can } = useSession();
  const [asking, setAsking] = useState<'publish' | 'unpublish' | null>(null);
  const publish = useOwnerChange({
    run: () => api.admin.publishSeries({ params: { seriesId: series.id } }),
    invalidate: keys.series,
    done: () => t('content.seriesPublished'),
  });
  const unpublish = useOwnerChange({
    run: (reason: { code: string; text: string }) =>
      api.admin.unpublishSeries({
        params: { seriesId: series.id },
        body: { reasonCode: reason.code as never, reasonText: reason.text },
      }),
    invalidate: keys.series,
    done: () => t('content.seriesUnpublished'),
  });
  const published = series.status === 'PUBLISHED';
  // The server publishes only a draft or a title taken down before (INVALID_STATE otherwise).
  const canPublish = (series.status === 'DRAFT' || series.status === 'UNPUBLISHED') && can('content.publish');
  const canUnpublish = published && can('content.unpublish');
  return (
    <>
      {canPublish && (
        <Button label={t('content.publish')} iconStart={Check} onClick={() => setAsking('publish')} />
      )}
      {canUnpublish && (
        <Button variant="secondary" label={t('content.unpublish')} onClick={() => setAsking('unpublish')} />
      )}
      <div className="w-full">
        <Failure
          error={publish.failure ?? unpublish.failure}
          explain={
            publish.failure
              ? {
                  GATE_NOT_PASSED: t('content.publishGate'),
                  VALIDATION_FAILED: missingForPublication(t, publish.failure),
                }
              : undefined
          }
        />
      </div>
      <ConfirmDialog
        open={asking === 'publish'}
        onClose={() => setAsking(null)}
        onConfirm={() => publish.mutation.mutate(undefined, { onSuccess: () => setAsking(null) })}
        loading={publish.mutation.isPending}
        title={t('content.publishSeriesTitle', { title: series.title })}
        body={t('content.publishSeriesBody')}
        confirmLabel={t('content.publish')}
      />
      <ReasonDialog
        open={asking === 'unpublish'}
        onClose={() => setAsking(null)}
        onConfirm={(reason) => unpublish.mutation.mutate(reason, { onSuccess: () => setAsking(null) })}
        loading={unpublish.mutation.isPending}
        danger
        title={t('content.unpublishSeriesTitle', { title: series.title })}
        body={t('content.unpublishSeriesBody')}
        confirmLabel={t('content.unpublish')}
        reasons={reasonOptions(e)}
      />
      {publish.dialog}
      {unpublish.dialog}
    </>
  );
}

/** Saves a part of the series with the version it was opened with, so a colleague's change is never overwritten. */
function useSeriesSave(series: AdminSeriesDetail) {
  const { t } = useI18n();
  return useOwnerChange({
    run: (body: AdminUpdateSeriesRequest) =>
      api.admin.updateSeries({
        params: { seriesId: series.id },
        body: { ...body, expectedVersion: series.version },
      }),
    invalidate: keys.series,
    done: () => t('content.saved'),
  });
}

function Pictures({ series }: { series: AdminSeriesDetail }) {
  const { t } = useI18n();
  const { can } = useSession();
  const [picking, setPicking] = useState<'poster' | 'cover' | null>(null);
  const save = useSeriesSave(series);
  const editable = can('content.edit');
  return (
    <Section id="pictures" title={t('content.pictures')} body={t('content.picturesBody')}>
      <div className="flex flex-wrap gap-8">
        <figure className="grid gap-2">
          <Thumb url={series.poster?.url} alt={t('content.posterOf', { title: series.title })} size="lg" />
          <figcaption className="flex items-center justify-between gap-2 text-label-md">
            {t('content.poster')}
            {editable && (
              <Button
                size="sm"
                variant="ghost"
                iconStart={Pencil}
                label={t('content.change')}
                ariaLabel={t('content.changePoster')}
                onClick={() => setPicking('poster')}
              />
            )}
          </figcaption>
        </figure>
        {/* Below 16 rem of its own the cover goes under the poster instead of off the screen. */}
        <figure className="grid min-w-0 flex-[1_1_16rem] grid-cols-1 content-start gap-2">
          <Thumb
            url={series.cover?.url}
            alt={t('content.coverOf', { title: series.title })}
            shape="wide"
            size="lg"
          />
          <figcaption className="flex max-w-sm items-center justify-between gap-2 text-label-md">
            {t('content.cover')}
            {editable && (
              <Button
                size="sm"
                variant="ghost"
                iconStart={Pencil}
                label={t('content.change')}
                ariaLabel={t('content.changeCover')}
                onClick={() => setPicking('cover')}
              />
            )}
          </figcaption>
        </figure>
      </div>
      <Failure error={save.failure} explain={{ VERSION_CONFLICT: t('content.versionConflict') }} />
      {picking && (
        <ImagePicker
          seriesId={series.id}
          title={picking === 'poster' ? t('content.changePoster') : t('content.changeCover')}
          saving={save.mutation.isPending}
          onClose={() => setPicking(null)}
          onPick={(assetId) =>
            save.mutation.mutate(
              picking === 'poster' ? { posterAssetId: assetId } : { coverAssetId: assetId },
              {
                onSuccess: () => setPicking(null),
              },
            )
          }
        />
      )}
      {save.dialog}
    </Section>
  );
}

function Details({ series }: { series: AdminSeriesDetail }) {
  const { t, format } = useI18n();
  const label = useLabel();
  const language = useLanguageName();
  const { can } = useSession();
  const [editing, setEditing] = useState(false);
  const disclosure = series.aiDisclosure;
  return (
    <Section
      id="details"
      title={t('content.details')}
      action={
        can('content.edit') ? (
          <Button
            variant="secondary"
            iconStart={Pencil}
            label={t('content.edit')}
            onClick={() => setEditing(true)}
          />
        ) : undefined
      }
    >
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Fact label={t('content.type')}>{label('contentType', series.contentType)}</Fact>
        <Fact label={t('content.rating')}>{label('rating', series.rating)}</Fact>
        <Fact label={t('content.completion')}>{label('completion', series.completion)}</Fact>
        <Fact label={t('content.originalLanguage')}>{language(series.originalLanguageCode)}</Fact>
        <Fact label={t('content.genres')}>{series.genres.map((genre) => genre.name).join(', ')}</Fact>
        <Fact label={t('content.origin')}>{label('origin', series.origin)}</Fact>
        <Fact label={t('content.aiGenerated')}>
          {series.isAiGenerated ? t('content.yes') : t('content.no')}
        </Fact>
        <Fact label={t('content.aiDisclosure')}>
          {disclosure &&
            [
              disclosure.aiVideo && t('content.aiVideo'),
              disclosure.aiAudio && t('content.aiAudio'),
              disclosure.aiTranslation && t('content.aiTranslation'),
              disclosure.labelText,
            ]
              .filter(Boolean)
              .join(', ')}
        </Fact>
        <Fact label={t('content.languages')}>
          <LanguageList codes={series.languages} />
        </Fact>
        <Fact label={t('content.seasons')}>
          {series.seasons
            .map((season) =>
              t('content.seasonLine', { number: season.seasonNumber, episodes: season.episodeCount }),
            )
            .join(', ')}
        </Fact>
        <Fact label={t('content.publishedAt')}>
          {series.publishedAt && format.date(series.publishedAt, 'dateTime')}
        </Fact>
        <Fact label={t('content.slug')}>
          <span className="type-mono-md">{series.slug}</span>
        </Fact>
      </dl>
      {editing && <DetailsDialog series={series} onClose={() => setEditing(false)} />}
    </Section>
  );
}

function DetailsDialog({ series, onClose }: { series: AdminSeriesDetail; onClose: () => void }) {
  const { t } = useI18n();
  const label = useLabel();
  const genres = useQuery({
    queryKey: keys.genres,
    queryFn: ({ signal }) => api.admin.listGenres(undefined, { signal }),
  });
  const save = useSeriesSave(series);
  const [rating, setRating] = useState<ContentRating>(series.rating);
  const [completion, setCompletion] = useState<SeriesCompletion>(series.completion);
  const [genreIds, setGenreIds] = useState<string[]>(series.genres.map((genre) => genre.id));
  const [aiGenerated, setAiGenerated] = useState(series.isAiGenerated);
  const [aiVideo, setAiVideo] = useState(series.aiDisclosure?.aiVideo ?? false);
  const [aiAudio, setAiAudio] = useState(series.aiDisclosure?.aiAudio ?? false);
  const [aiTranslation, setAiTranslation] = useState(series.aiDisclosure?.aiTranslation ?? false);
  const labelText = series.aiDisclosure?.labelText ?? null;
  const { locale } = useI18n();
  const genreName = (names: { languageCode: string; name: string }[]) =>
    names.find((n) => locale.code.startsWith(n.languageCode))?.name ?? names[0]?.name ?? '';
  const submit = () =>
    save.mutation.mutate(
      {
        rating,
        completion,
        genreIds,
        isAiGenerated: aiGenerated,
        // The viewer label cannot be edited here, so it survives with all three boxes off; it is cleared only
        // when there is neither a box nor a label left.
        aiDisclosure:
          aiVideo || aiAudio || aiTranslation || labelText
            ? { aiVideo, aiAudio, aiTranslation, labelText }
            : null,
      },
      { onSuccess: onClose },
    );
  return (
    <Dialog
      open
      onClose={onClose}
      title={t('content.editDetails')}
      size="md"
      dismissible={!save.mutation.isPending}
      secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
      primaryAction={{ label: t('content.save'), onClick: submit, loading: save.mutation.isPending }}
    >
      <div className="grid gap-5">
        <FormField label={t('content.rating')}>
          <Select
            value={rating}
            onChange={(value) => setRating(value as ContentRating)}
            options={RATINGS.map((value) => ({ value, label: label('rating', value) }))}
          />
        </FormField>
        <FormField label={t('content.completion')}>
          <Select
            value={completion}
            onChange={(value) => setCompletion(value as SeriesCompletion)}
            options={(['ONGOING', 'COMPLETED'] as const).map((value) => ({
              value,
              label: label('completion', value),
            }))}
          />
        </FormField>
        <fieldset className="grid gap-1">
          <legend className="mb-1 text-label-md">{t('content.genresPick')}</legend>
          {genres.isError ? (
            <ErrorState error={genres.error} onRetry={() => void genres.refetch()} />
          ) : !genres.data ? (
            <Skeleton shape="row" />
          ) : (
            genres.data.items
              .filter((genre) => genre.isActive || genreIds.includes(genre.id))
              .map((genre) => (
                <Checkbox
                  key={genre.id}
                  label={genreName(genre.names) || genre.slug}
                  checked={genreIds.includes(genre.id)}
                  disabled={!genreIds.includes(genre.id) && genreIds.length >= 5}
                  onChange={(on) =>
                    setGenreIds(on ? [...genreIds, genre.id] : genreIds.filter((id) => id !== genre.id))
                  }
                />
              ))
          )}
        </fieldset>
        <Switch label={t('content.aiGenerated')} checked={aiGenerated} onChange={setAiGenerated} />
        <fieldset className="grid gap-1">
          <legend className="mb-1 text-label-md">{t('content.aiDisclosure')}</legend>
          <Checkbox label={t('content.aiVideo')} checked={aiVideo} onChange={setAiVideo} />
          <Checkbox label={t('content.aiAudio')} checked={aiAudio} onChange={setAiAudio} />
          <Checkbox label={t('content.aiTranslation')} checked={aiTranslation} onChange={setAiTranslation} />
        </fieldset>
        <Failure error={save.failure} explain={{ VERSION_CONFLICT: t('content.versionConflict') }} />
      </div>
      {save.dialog}
    </Dialog>
  );
}

function Translations({ series }: { series: AdminSeriesDetail }) {
  const { t } = useI18n();
  const label = useLabel();
  const language = useLanguageName();
  const { can } = useSession();
  const [editing, setEditing] = useState<{ code: string; current?: AdminSeriesTranslation } | null>(null);
  const [adding, setAdding] = useState('');
  const missing = LAUNCH_LOCALES.map((l) => l.code as string).filter(
    (code) => !series.translations.some((tr) => tr.languageCode === code),
  );
  const editable = can('content.edit');
  return (
    <Section id="translations" title={t('content.translations')} body={t('content.translationsBody')}>
      {series.translations.length === 0 ? (
        <EmptyState
          compact
          title={t('content.translationsEmptyTitle')}
          body={t('content.translationsEmptyBody')}
        />
      ) : (
        <ul className="divide-y divide-line-subtle border-y border-line-subtle">
          {series.translations.map((tr) => (
            <li key={tr.languageCode} className="flex flex-wrap items-start gap-x-6 gap-y-2 py-3">
              <div className="min-w-0 flex-[1_1_16rem]">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-body-md">{language(tr.languageCode)}</p>
                  <Badge variant="neutral" label={label('review', tr.reviewState)} />
                  {tr.isMachineTranslated && <Badge variant="ai" label={t('content.machineTranslated')} />}
                </div>
                <p className="line-clamp-1 text-body-sm">
                  <bdi>{tr.title}</bdi>
                </p>
                {tr.synopsis && <p className="line-clamp-2 text-caption text-fg-muted">{tr.synopsis}</p>}
              </div>
              {editable && (
                <Button
                  size="sm"
                  variant="secondary"
                  iconStart={Pencil}
                  label={t('content.edit')}
                  ariaLabel={t('content.editTranslation', { language: language(tr.languageCode) })}
                  onClick={() => setEditing({ code: tr.languageCode, current: tr })}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && missing.length > 0 && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-64">
            <Select
              ariaLabel={t('content.addLanguage')}
              placeholder={t('content.addLanguage')}
              value={adding}
              onChange={setAdding}
              options={missing.map((code) => ({ value: code, label: language(code) }))}
            />
          </div>
          <Button
            variant="secondary"
            iconStart={Plus}
            label={t('content.addTranslation')}
            disabled={!adding}
            onClick={() => setEditing({ code: adding })}
          />
        </div>
      )}
      {editing && (
        <TranslationDialog
          series={series}
          languageCode={editing.code}
          current={editing.current}
          onClose={() => {
            setEditing(null);
            setAdding('');
          }}
        />
      )}
    </Section>
  );
}

function TranslationDialog({
  series,
  languageCode,
  current,
  onClose,
}: {
  series: AdminSeriesDetail;
  languageCode: string;
  current?: AdminSeriesTranslation;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const label = useLabel();
  const language = useLanguageName();
  const [title, setTitle] = useState(current?.title ?? '');
  const [synopsis, setSynopsis] = useState(current?.synopsis ?? '');
  const [tagline, setTagline] = useState(current?.tagline ?? '');
  const initialReview = current?.reviewState;
  const [review, setReview] = useState<'DRAFT' | 'IN_REVIEW' | 'APPROVED'>(
    initialReview === 'IN_REVIEW' || initialReview === 'APPROVED' || initialReview === 'PUBLISHED'
      ? initialReview === 'PUBLISHED'
        ? 'APPROVED'
        : initialReview
      : 'DRAFT',
  );
  const save = useOwnerChange({
    run: () =>
      api.admin.putSeriesTranslation({
        params: { seriesId: series.id, languageCode },
        body: {
          title: title.trim(),
          synopsis: synopsis.trim() || null,
          tagline: tagline.trim() || null,
          reviewState: review,
        },
      }),
    invalidate: keys.series,
    done: () => t('content.saved'),
  });
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      dismissible={!save.mutation.isPending}
      title={t('content.translationIn', { language: language(languageCode) })}
      secondaryAction={{ label: t('common.cancel'), onClick: onClose }}
      primaryAction={{
        label: t('content.save'),
        disabled: title.trim().length === 0,
        loading: save.mutation.isPending,
        onClick: () => save.mutation.mutate(undefined, { onSuccess: onClose }),
      }}
    >
      <div className="grid gap-5">
        <FormField label={t('content.title')} required>
          <Input value={title} onChange={setTitle} maxLength={200} />
        </FormField>
        <FormField label={t('content.tagline')}>
          <Input value={tagline} onChange={setTagline} maxLength={300} />
        </FormField>
        <FormField label={t('content.synopsis')}>
          <Input value={synopsis} onChange={setSynopsis} multiline maxLength={5000} />
        </FormField>
        <FormField label={t('content.reviewState')}>
          <Select
            value={review}
            onChange={(value) => setReview(value as typeof review)}
            options={(['DRAFT', 'IN_REVIEW', 'APPROVED'] as const).map((value) => ({
              value,
              label: label('review', value),
            }))}
          />
        </FormField>
        <Failure error={save.failure} />
      </div>
      {save.dialog}
    </Dialog>
  );
}

/** Read here; prices and unlock methods are the owner's and change in Economy with a fresh sign-in. */
function Access({ series }: { series: AdminSeriesDetail }) {
  const { t, format } = useI18n();
  const label = useLabel();
  const access = series.access;
  const yes = (on: boolean) => (on ? t('content.yes') : t('content.no'));
  return (
    <Section id="access" title={t('content.access')} body={t('content.accessBody')}>
      <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Fact label={t('content.accessTier')}>{label('accessTier', access.accessTier)}</Fact>
        <Fact label={t('content.freeEpisodes')}>{format.number(access.freeEpisodeCount)}</Fact>
        <Fact label={t('content.price')}>
          {t('content.coins', { n: access.coinPriceDefault ?? access.platformDefaultPrice })}
          {access.coinPriceDefault === null && ` (${t('content.platformDefault')})`}
        </Fact>
        <Fact label={t('content.coinUnlock')}>{yes(access.coinUnlockEnabled)}</Fact>
        <Fact label={t('content.adUnlock')}>{yes(access.adUnlockEnabled)}</Fact>
        <Fact label={t('content.premiumEligible')}>{yes(access.premiumEligible)}</Fact>
      </dl>
    </Section>
  );
}
