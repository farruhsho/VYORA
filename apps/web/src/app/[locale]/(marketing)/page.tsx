import type { CatalogLanding } from '@platform/contracts';
import { catalogRoutes } from '@platform/contracts/dist/routes/catalog.routes';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { RefreshState } from '@/components/ui/RefreshState';
import { routes } from '@/config/routes';
import { Hero } from '@/features/discover/Hero';
import { HomeRails } from '@/features/discover/HomeRails';
import { LOCALES, localeFromSegment, localizePath, type Locale } from '@/i18n/locales';
import { getI18n } from '@/i18n/server';
import { ApiError } from '@/lib/api/errors';
import { cached, publicApi } from '@/lib/api/server';
import { JsonLd, organization } from '@/lib/seo/JsonLd';
import { pageMetadata } from '@/lib/seo/metadata';

type Props = PageProps<'/[locale]'>;

async function localeOf(params: Props['params']): Promise<Locale> {
  const locale = localeFromSegment((await params).locale);
  if (!locale) notFound();
  return locale;
}

/** Null when the catalog does not answer. The page still says what the product is and offers another try. */
async function loadLanding(locale: Locale): Promise<CatalogLanding | null> {
  const api = await publicApi({ catalog: catalogRoutes });
  try {
    return await api.catalog.getLanding({ query: { locale: locale.code } }, cached());
  } catch (error) {
    console.error(`[landing] catalog is not available: ${error instanceof ApiError ? error.code : error}`);
    return null;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = await localeOf(params);
  const { t } = getI18n(locale);
  return {
    ...pageMetadata({
      locale,
      path: '/',
      title: t('viewer.landingTitle'),
      description: t('viewer.landingDescription', { n: LOCALES.length }),
      index: true,
    }),
  };
}

/** V01. Everything on it comes from the catalog: an empty catalog is said openly. */
export default async function LandingPage({ params }: Props) {
  const locale = await localeOf(params);
  const { t } = getI18n(locale);
  const landing = await loadLanding(locale);
  const path = (to: string) => localizePath(to, locale);
  const hasRails = landing?.rails.some((rail) => rail.items.length > 0) ?? false;

  return (
    <>
      <JsonLd data={organization()} />
      <Hero hero={landing?.hero ?? null}>
        <h1 className="max-w-[16ch] type-display-xl text-balance">{t('viewer.landingTitle')}</h1>
        <p className="mt-4 max-w-reading text-body-lg text-media-fg-muted">
          {t('viewer.landingLead')}{' '}
          {landing &&
            landing.freeEpisodeCount > 0 &&
            t('viewer.landingFree', { n: landing.freeEpisodeCount })}
        </p>
        {hasRails && (
          <div className="mt-8">
            <Button
              label={t('viewer.startWatching')}
              variant="primary"
              size="lg"
              href={path(routes.discover)}
            />
          </div>
        )}
        {landing?.hero && (
          <p className="mt-10 type-title-md" dir="auto">
            {landing.hero.series.title}
          </p>
        )}
      </Hero>

      {!landing && (
        <RefreshState title={t('common.errorTitle')} body={t('viewer.catalogErrorBody')} variant="error" />
      )}
      {landing && !hasRails && (
        <RefreshState title={t('viewer.catalogEmptyTitle')} body={t('viewer.catalogEmptyBody')} />
      )}
      {landing && hasRails && <HomeRails rails={landing.rails} />}

      {landing && landing.languages.length > 0 && (
        <section className="px-4 py-12 md:px-8 md:py-16">
          <h2 className="type-headline-lg">{t('viewer.landingLanguages')}</h2>
          <ul className="mt-6 grid grid-cols-2 gap-x-8 gap-y-5 md:grid-cols-3 lg:grid-cols-5">
            {landing.languages.map((language) => (
              <li key={language.code}>
                <p className="type-title-md">
                  {/* The name has its own direction, the column keeps the one of the page. */}
                  <bdi lang={language.code}>{language.nativeName}</bdi>
                </p>
                <p className="mt-1 text-body-sm text-fg-muted">
                  {t('viewer.audioCount', { n: language.audioSeriesCount })}
                </p>
                <p className="text-body-sm text-fg-muted">
                  {t('viewer.subtitleCount', { n: language.subtitleSeriesCount })}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
