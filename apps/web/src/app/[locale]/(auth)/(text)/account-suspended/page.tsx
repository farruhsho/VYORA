import { redirect } from 'next/navigation';
import { routes } from '@/config/routes';
import { Suspended } from '@/features/account/Suspended';
import { pageLocale, privateMetadata } from '@/features/auth/page';
import { localizePath } from '@/i18n/locales';
import { AccountGate } from '@/lib/session/gates';
import { readSession } from '@/lib/session/server';

type Props = PageProps<'/[locale]/account-suspended'>;

export const generateMetadata = ({ params }: Props) =>
  privateMetadata(params, '/account-suspended', 'account.suspendedTitle');

/** AUTH-008. */
export default async function SuspendedPage({ params }: Props) {
  const locale = await pageLocale(params);
  const session = await readSession();
  if (session.status === 'user' && session.me.status !== 'SUSPENDED') {
    redirect(localizePath(routes.discover, locale));
  }
  return (
    <AccountGate locale={locale}>
      <Suspended suspension={session.status === 'user' ? session.me.suspension : null} />
    </AccountGate>
  );
}
