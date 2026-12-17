import type { Metadata } from 'next';
import { Suspense } from 'react';
import { routes } from '@/config/routes';
import { FeedScreen } from '@/features/feed/FeedScreen';
import { pageI18n } from '@/i18n/page';
import { pageMetadata } from '@/lib/seo/metadata';

type Props = PageProps<'/[locale]/feed'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, t } = await pageI18n(params);
  // Different for every person, so there is nothing to find here for a search engine.
  return pageMetadata({ locale, path: routes.feed(), title: t('nav.forYou'), index: false });
}

export default function FeedPage() {
  return (
    <Suspense>
      <FeedScreen />
    </Suspense>
  );
}
