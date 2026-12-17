'use client';

import type { HomeHero } from '@platform/contracts';
import { ChevronRight, Play } from 'lucide-react';
import { useState } from 'react';
import { KeyArt } from '@/components/media/KeyArt';
import { Rating } from '@/components/media/Rating';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';

/** The picks of the editors, one at a time. Nothing moves by itself: the next one comes on a tap. */
export function HomeHeroes({ heroes }: { heroes: readonly HomeHero[] }) {
  const { t, path } = useI18n();
  const [index, setIndex] = useState(0);
  const position = index % heroes.length;
  const { series, tagline } = heroes[position]!;
  const film = series.contentType === 'FILM';
  const click = () => track('home_item_click', { seriesId: series.id, railId: 'hero', position });

  return (
    <section aria-label={t('viewer.featured')} aria-live="polite" data-testid="app-home-hero">
      <KeyArt
        key={series.id}
        poster={series.poster}
        cover={series.cover}
        tall
        corner={
          heroes.length > 1 && (
            <IconButton
              icon={ChevronRight}
              variant="media"
              directional
              label={t('viewer.nextPick')}
              onClick={() => setIndex(position + 1)}
            />
          )
        }
      >
        <h2 className="type-display-lg text-balance [overflow-wrap:anywhere]" dir="auto">
          {series.title}
        </h2>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-body-md text-fg-muted">
          <Rating rating={series.rating} />
          {series.genres[0] && <span>{series.genres[0].name}</span>}
          <span>{film ? t('access.film') : t('access.episodeCount', { n: series.episodeCount })}</span>
          {series.isAiGenerated && <Badge variant="ai" label={t('common.aiGenerated')} />}
        </div>
        {tagline && (
          <p className="mt-3 line-clamp-2 max-w-reading text-body-lg lg:line-clamp-4" dir="auto">
            {tagline}
          </p>
        )}
        {/* Side by side while both labels fit on one line, as in English; a longer label puts "Details" below. */}
        <div className="mt-4 flex flex-wrap gap-3 max-sm:*:grow">
          <Button
            label={film ? t('viewer.playFilm') : t('viewer.playEpisode', { n: 1 })}
            variant="primary"
            size="lg"
            iconStart={Play}
            href={path(routes.episode(series, 1))}
            onClick={click}
            testId="app-hero-watch"
          />
          <Button label={t('viewer.details')} size="lg" href={path(routes.series(series))} onClick={click} />
        </div>
      </KeyArt>
    </section>
  );
}
