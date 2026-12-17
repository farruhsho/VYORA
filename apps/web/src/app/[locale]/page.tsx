import { redirect } from 'next/navigation';
import { routes } from '@/config/routes';
import { localizePath } from '@/i18n/locales';
import { pageI18n } from '@/i18n/page';

/** The front door is the catalog until there is a page that introduces the product (V01, plan W5-3). */
export default async function FrontDoor({ params }: PageProps<'/[locale]'>) {
  const { locale } = await pageI18n(params);
  redirect(localizePath(routes.discover, locale));
}
