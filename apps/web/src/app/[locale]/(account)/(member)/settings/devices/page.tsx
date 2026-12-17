import { redirect } from 'next/navigation';
import { pageLocale } from '@/features/auth/page';
import { localizePath } from '@/i18n/locales';

/** The address that mails about a new device use. The list is a part of the security page. */
export default async function DevicesPage({ params }: PageProps<'/[locale]/settings/devices'>) {
  redirect(`${localizePath('/settings/security', await pageLocale(params))}#devices`);
}
