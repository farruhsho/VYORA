import type { Metadata } from 'next';
import { routes } from '@/config/routes';
import { loadGenres, loadLanguages } from '@/features/browse/load';
import { SearchScreen } from '@/features/search/SearchScreen';
import { pageI18n } from '@/i18n/page';
import { pageMetadata } from '@/lib/seo/metadata';

type Props = PageProps<'/[locale]/search'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, t } = await pageI18n(params);
  return pageMetadata({ locale, path: routes.search(), title: t('nav.search'), index: false });
}

export default async function SearchPage({ params }: Props) {
  const { locale } = await pageI18n(params);
  const [genres, languages] = await Promise.all([loadGenres(locale.code), loadLanguages()]);
  return <SearchScreen genres={genres} languages={languages} />;
}
