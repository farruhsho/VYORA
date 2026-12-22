'use client';

import type { CatalogGenre, CatalogLanguageCount } from '@platform/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { History, Search, Tag, X } from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useState, useSyncExternalStore } from 'react';
import { MediaImage } from '@/components/media/MediaImage';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { SearchBar } from '@/components/ui/SearchBar';
import { routes } from '@/config/routes';
import { GenreLinks } from '@/features/browse/links';
import { browseApi } from '@/features/browse/useBrowse';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { useSession } from '@/lib/session/provider';
import { addRecent, clearRecent, readRecent, removeRecent, subscribeRecent } from './recent';
import { SearchResults } from './SearchResults';

const NONE: readonly string[] = [];
const LONGEST = 100;

/** V06. Suggestions while typing, results after Enter, and the address always names what is on the screen. */
export function SearchScreen({
  genres,
  languages,
}: {
  genres: readonly CatalogGenre[];
  languages: readonly CatalogLanguageCount[];
}) {
  const { t, path, locale } = useI18n();
  const { ready } = useSession();
  const asked = (useSearchParams().get('q') ?? '').trim().slice(0, LONGEST);
  const [typed, setTyped] = useState(asked);
  const recent = useSyncExternalStore(subscribeRecent, readRecent, () => NONE);
  const [known, setKnown] = useState(asked);
  if (known !== asked) {
    // Back and forward in the history.
    setKnown(asked);
    setTyped(asked);
  }

  const submit = (text: string) => {
    const query = text.trim().slice(0, LONGEST);
    setTyped(query);
    if (query) addRecent(query);
    const params = new URLSearchParams(window.location.search);
    if (query) params.set('q', query);
    else params.delete('q');
    window.history.pushState(null, '', `${path(routes.search())}${params.size > 0 ? `?${params}` : ''}`);
  };

  const text = typed.trim().slice(0, LONGEST);
  const suggesting = text !== '' && text !== asked;
  // `typed` comes from the search bar 250 ms after the last key (SCREENS V06), so this asks once per pause.
  const { data: suggestions } = useQuery({
    queryKey: ['search', 'suggest', text, locale.code],
    queryFn: ({ signal }) =>
      browseApi.catalog.suggestSearch({ query: { q: text, locale: locale.code } }, { signal }),
    enabled: ready && suggesting,
    placeholderData: keepPreviousData,
    // An extra below the field: the search itself says when something is wrong.
    retry: false,
  });
  const row =
    'flex min-h-13 w-full items-center gap-4 rounded-control px-2 text-start text-body-lg hover:bg-hover';

  return (
    <div className="px-4 pt-3 pb-10 md:px-8 md:pt-6">
      <h1 className={clsx(asked ? 'sr-only' : 'mb-3 type-display-md')}>
        {asked ? t('viewer.resultsFor', { query: asked }) : t('nav.search')}
      </h1>
      <div className="md:max-w-2xl">
        <SearchBar
          value={typed}
          onChange={setTyped}
          onSubmit={submit}
          placeholder={t('viewer.searchPlaceholder')}
          autoFocus={!asked}
        />
      </div>

      {suggesting ? (
        <ul className="mt-3 md:max-w-2xl" data-testid="app-suggestions" aria-label={t('viewer.suggestions')}>
          <li>
            <button type="button" onClick={() => submit(text)} className={row}>
              <Search size={20} strokeWidth={1.75} className="shrink-0 text-fg-muted" aria-hidden />
              <span className="truncate">{t('viewer.searchFor', { query: text })}</span>
            </button>
          </li>
          {suggestions?.genres.map((genre) => (
            <li key={genre.slug}>
              <Link href={path(routes.genre(genre.slug))} className={row}>
                <Tag size={20} strokeWidth={1.75} className="shrink-0 text-fg-muted" aria-hidden />
                {genre.name}
              </Link>
            </li>
          ))}
          {suggestions?.series.map((series, position) => (
            <li key={series.id}>
              <Link
                href={path(routes.series(series))}
                onClick={() => track('search_result_click', { seriesId: series.id, position })}
                className={clsx(row, 'py-2')}
              >
                <span className="relative block aspect-poster w-9 shrink-0 overflow-hidden rounded-frame bg-surface-2">
                  <MediaImage image={series.poster} alt="" sizes="36px" />
                </span>
                <span className="min-w-0">
                  <span className="block truncate" dir="auto">
                    {series.title}
                  </span>
                  {series.isAiGenerated && (
                    <span className="block text-caption text-ai">{t('common.aiGenerated')}</span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : asked ? (
        <SearchResults key={asked} text={asked} languages={languages} genres={genres} onSearch={submit} />
      ) : (
        <div className="mt-7 grid gap-9">
          {recent.length > 0 && (
            <section className="md:max-w-2xl">
              <div className="flex items-center justify-between gap-4">
                <h2 className="type-title-md">{t('viewer.recentSearches')}</h2>
                <Button variant="link" label={t('viewer.clearRecent')} onClick={clearRecent} />
              </div>
              <ul className="mt-1">
                {recent.map((item) => (
                  <li key={item} className="flex items-center">
                    <button
                      type="button"
                      onClick={() => submit(item)}
                      className={clsx(row, 'min-w-0 flex-1')}
                    >
                      <History size={20} strokeWidth={1.75} className="shrink-0 text-fg-muted" aria-hidden />
                      <span className="truncate" dir="auto">
                        {item}
                      </span>
                    </button>
                    <IconButton
                      icon={X}
                      label={t('common.remove', { name: item })}
                      onClick={() => removeRecent(item)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {genres.length > 0 && (
            <section>
              <h2 className="mb-3 type-title-md">{t('viewer.genres')}</h2>
              <GenreLinks genres={genres} />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
