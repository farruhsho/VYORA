'use client';

import type { SeriesDetails } from '@platform/contracts';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Choice';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { EpisodesPanel } from './EpisodesPanel';
import { denialOf } from './SeriesScreen';
import { useEpisodes } from './useEpisodes';
import { useSeriesState } from './useSeriesActions';

/** From here a long series needs a way to jump. */
const LONG = 30;

/** V09 as a page: every episode, a way to jump to one, and a switch for the watched ones. */
export function EpisodesScreen({ series }: { series: SeriesDetails }) {
  const { t, path } = useI18n();
  const state = useSeriesState(series.id);
  const query = useEpisodes(series.id, series.episodeCount > 0);
  const [hideWatched, setHideWatched] = useState(false);
  const [wanted, setWanted] = useState('');
  const [missing, setMissing] = useState(false);
  const denied = denialOf(query.error);
  const { id } = series;
  useEffect(() => track('episode_list_open', { seriesId: id, source: 'page' }), [id]);

  const jump = (event: FormEvent) => {
    event.preventDefault();
    const tile = document.querySelector<HTMLElement>(`[data-testid="app-episode-${Number(wanted)}"]`);
    setMissing(!tile);
    tile?.scrollIntoView({ block: 'center' });
    tile?.focus({ preventScroll: true });
  };

  return (
    <div className="pb-10">
      <header className="px-4 pt-4 md:px-8 md:pt-8">
        <Button
          variant="link"
          iconStart={ArrowLeft}
          label={series.title}
          href={path(routes.series(series))}
        />
        <h1 className="type-display-md">{t('viewer.allEpisodes')}</h1>
        <p className="mt-1 text-body-md text-fg-muted">
          {t('viewer.episodesFree', { n: series.episodeCount, free: series.freeEpisodeCount })}
        </p>
        {denied && (
          <p className="mt-5 text-body-md" role="status">
            {t(`errors.${denied}`)}
          </p>
        )}
        {!denied && (
          <div className="mt-4 flex flex-wrap items-end gap-x-8 gap-y-3">
            {series.episodeCount > LONG && (
              <form onSubmit={jump} className="flex items-end gap-2" noValidate>
                <FormField
                  label={t('viewer.goToEpisode')}
                  error={missing ? t('viewer.noSuchEpisode') : undefined}
                >
                  <Input
                    value={wanted}
                    onChange={(text) => setWanted(text.replace(/\D/g, '').slice(0, 5))}
                    type="number"
                  />
                </FormField>
                <Button type="submit" label={t('viewer.go')} disabled={!wanted} />
              </form>
            )}
            <Switch checked={hideWatched} onChange={setHideWatched} label={t('viewer.hideWatched')} />
          </div>
        )}
      </header>
      <div className="mt-2">
        <EpisodesPanel
          key={String(hideWatched)}
          series={series}
          query={query}
          resume={state.data?.resume ?? null}
          denied={denied}
          everything={!hideWatched}
        />
      </div>
    </div>
  );
}
