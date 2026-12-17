import type { Metadata } from 'next';
import { RegionNotServed } from '@/components/shell/RegionNotServed';
import { pageI18n } from '@/i18n/page';
import { pageMetadata } from '@/lib/seo/metadata';

type Props = PageProps<'/[locale]/unavailable'>;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale, t } = await pageI18n(params);
  return pageMetadata({ locale, path: '/unavailable', title: t('viewer.regionTitle'), index: false });
}

export default function UnavailablePage() {
  return <RegionNotServed />;
}
