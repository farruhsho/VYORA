import type { CatalogLanguagePage } from '@platform/contracts';
import type { Metadata } from 'next';
import { cache } from 'react';
import { routes } from '@/config/routes';
import { LanguageScreen } from '@/features/browse/LanguageScreen';
import { catalog, loadIntro } from '@/features/browse/load';
import { localizePath } from '@/i18n/locales';
import { pageI18n } from '@/i18n/page';
import { cached } from '@/lib/api/server';
import { breadcrumbList, JsonLd } from '@/lib/seo/JsonLd';
import { catalogMetadata, loadSeoPage, orNotFound, requireSlug } from '@/lib/seo/catalogPage';

type Props = PageProps<'/[locale]/discover/language/[code]'>;

const load = cache(async (languageCode: string, locale: string): Promise<CatalogLanguagePage> => {
  const api = await catalog();
  return orNotFound(api.getLanguage({ params: { languageCode }, query: { locale } }, cached()));
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, t } = await pageI18n(params);
  const { language } = await load((await params).code, locale.code);
  return catalogMetadata({
    locale,
    path: routes.language(language.code),
    title: t('viewer.languagePageTitle', { name: language.nativeName }),
    description: t('viewer.languageCounts', {
      audio: language.audioSeriesCount,
      subtitles: language.subtitleSeriesCount,
    }),
    seo: await loadSeoPage('LANGUAGE', language.code, locale.code),
  });
}

export default async function LanguagePage({ params }: Props) {
  const { locale, t } = await pageI18n(params);
  const { code } = await params;
  const page = await load(code, locale.code);
  requireSlug(code, page.language.code, locale, routes.language(page.language.code));
  const path = (to: string) => localizePath(to, locale);
  return (
    <>
      <JsonLd
        data={breadcrumbList([
          { label: t('viewer.discoverTitle'), href: path(routes.discover) },
          { label: t('viewer.tabExplore'), href: path(routes.explore) },
          { label: page.language.nativeName },
        ])}
      />
      <LanguageScreen page={page} intro={await loadIntro('LANGUAGE', page.language.code, locale.code)} />
    </>
  );
}
