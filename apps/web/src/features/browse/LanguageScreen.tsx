'use client';

import type { CatalogLanguagePage } from '@platform/contracts';
import { useRouter } from 'next/navigation';
import { Breadcrumbs } from '@/components/shell/Breadcrumbs';
import { switchLanguage } from '@/components/shell/LanguageMenu';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { routes } from '@/config/routes';
import { HomeRails } from '@/features/discover/HomeRails';
import { localeFromCode } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';
import { usePreferences } from '@/lib/session/preferences';
import { GenreLinks, Intro, type IntroText } from './links';
import { PageHead } from './SeriesGrid';

/** V34: everything that has sound or subtitles in one language. */
export function LanguageScreen({ page, intro }: { page: CatalogLanguagePage; intro: IntroText | null }) {
  const { t, locale, path } = useI18n();
  const router = useRouter();
  const { preferences, update } = usePreferences();
  const { language, rails, genres } = page;
  const own = localeFromCode(language.code);
  const empty = rails.every((rail) => rail.items.length === 0);

  const watch = () => {
    const others = (preferences?.contentLanguages ?? []).filter((code) => code !== language.code);
    update({ contentLanguages: [language.code, ...others].slice(0, 16) });
    router.push(path(routes.feed()));
  };

  return (
    <div className="pb-10">
      <div className="px-4 md:px-8">
        <PageHead
          title={t.rich(
            'viewer.languageTitle',
            { name: language.nativeName },
            {
              name: (children, index) => (
                <bdi key={index} lang={language.code}>
                  {children}
                </bdi>
              ),
            },
          )}
        >
          {!empty && (
            <p className="mt-1 text-body-md text-fg-muted">
              {t('viewer.languageCounts', {
                audio: language.audioSeriesCount,
                subtitles: language.subtitleSeriesCount,
              })}
            </p>
          )}
        </PageHead>
        {intro && <Intro {...intro} />}
        {!empty && (
          <div className="mt-5 flex flex-wrap gap-3">
            <Button
              variant="primary"
              size="lg"
              label={t('viewer.watchIn', { name: language.nativeName })}
              onClick={watch}
            />
            {language.isUiLanguage && own && own.code !== locale.code && (
              <Button
                size="lg"
                label={t('viewer.useSiteIn', { name: language.nativeName })}
                onClick={() => void switchLanguage(own, window.location.pathname)}
              />
            )}
          </div>
        )}
      </div>
      {empty ? (
        <EmptyState
          variant="no-results"
          title={t('viewer.noTitlesHere')}
          body={t('viewer.noTitlesInLanguage')}
          action={{ label: t('viewer.tabExplore'), href: path(routes.explore) }}
        />
      ) : (
        <div className="mt-9 grid grid-cols-1 gap-9 md:gap-11">
          <HomeRails rails={rails} />
        </div>
      )}
      <div className="mt-11 grid gap-9 px-4 md:px-8">
        {genres.length > 0 && (
          <section>
            <h2 className="mb-4 type-headline-md">{t('viewer.genres')}</h2>
            <GenreLinks genres={genres} audio={language.code} />
          </section>
        )}
        {!empty && (
          <section className="max-w-reading">
            <h2 className="type-headline-md">{t('viewer.languagesWork')}</h2>
            <p className="mt-2 text-body-lg text-fg-muted">{t('viewer.languagesWorkBody')}</p>
          </section>
        )}
        <Breadcrumbs
          label={t('viewer.breadcrumbs')}
          items={[
            { label: t('viewer.discoverTitle'), href: path(routes.discover) },
            { label: t('viewer.tabExplore'), href: path(routes.explore) },
            { label: language.nativeName },
          ]}
        />
      </div>
    </div>
  );
}
