'use client';

import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import { useQuery } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField, useField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { useInsightsText } from '@/features/insights/text';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { copyText } from '@/lib/clipboard';
import { CLIP_PLACES, clipLink, shortIdOf, type ClipPlace } from '@/lib/links/short';

const api = apiFor({ catalog: catalogRoutes });

/** The link to post under a clip: it opens the episode at once and tells the funnel which clip it was. */
export function ClipLinks() {
  const r = useInsightsText();
  const { locale } = useI18n();
  const toast = useToast();
  const [seriesId, setSeriesId] = useState('');
  const [episode, setEpisode] = useState('1');
  const [place, setPlace] = useState<ClipPlace>('tiktok');
  const [clip, setClip] = useState('');
  // The public list: only what people can open already.
  const list = useQuery({
    queryKey: ['admin', 'clip-links', locale.code],
    queryFn: ({ signal }) =>
      api.catalog.listSeries({ query: { locale: locale.code, limit: 100 } }, { signal }),
    staleTime: 60_000,
  });
  const titles = list.data?.items ?? [];
  const chosen = titles.find((title) => title.id === seriesId);
  const shortId = chosen && shortIdOf(chosen.slug);
  const isFilm = chosen?.contentType === 'FILM';
  const link =
    shortId && typeof window !== 'undefined'
      ? clipLink({
          origin: window.location.origin,
          shortId,
          episode: isFilm ? 1 : Number(episode),
          place,
          clip,
        })
      : null;

  const copy = async () => {
    if (!link) return;
    try {
      await copyText(link);
      toast.show({ variant: 'success', message: r('clipCopied') });
    } catch {
      toast.show({ variant: 'error', message: r('clipCopyFailed') });
    }
  };

  return (
    <Card title={r('clipTitle')} meta={r('clipBody')}>
      {list.isError ? (
        <ErrorState compact error={list.error} onRetry={() => void list.refetch()} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <FormField label={r('clipSeries')}>
            <Select
              value={seriesId}
              placeholder={r('clipPick')}
              onChange={(id) => {
                setSeriesId(id);
                setEpisode('1');
              }}
              options={titles.map(({ id, title }) => ({ value: id, label: title }))}
            />
          </FormField>
          {!isFilm && (
            <FormField label={r('clipEpisode')}>
              <Select
                value={episode}
                disabled={!chosen}
                onChange={setEpisode}
                options={Array.from({ length: Math.max(1, chosen?.episodeCount ?? 1) }, (_, index) => ({
                  value: String(index + 1),
                  label: String(index + 1),
                }))}
              />
            </FormField>
          )}
          <FormField label={r('clipPlace')}>
            <Select
              value={place}
              onChange={(next) => setPlace(next as ClipPlace)}
              options={CLIP_PLACES.map((value) => ({ value, label: r(`clipPlace_${value}`) }))}
            />
          </FormField>
          <FormField label={r('clipName')} helper={r('clipNameHint')}>
            <Input value={clip} onChange={setClip} maxLength={64} autoComplete="off" />
          </FormField>
          {link && (
            <div className="grid gap-3 md:col-span-2">
              <FormField label={r('clipLink')}>
                <LinkBox value={link} />
              </FormField>
              <div>
                <Button iconStart={Copy} label={r('clipCopy')} onClick={() => void copy()} />
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

/** Shows the whole link and selects it at a touch: copying by hand is the only way on a plain http address. */
function LinkBox({ value }: { value: string }) {
  const { id } = useField();
  return (
    <textarea
      id={id}
      readOnly
      value={value}
      rows={3}
      dir="ltr"
      onFocus={(event) => event.currentTarget.select()}
      className="w-full resize-none rounded-control border border-line bg-surface-1 px-3 py-2 text-body-md break-all"
    />
  );
}
