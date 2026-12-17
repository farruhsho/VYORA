import type { Metadata } from 'next';
import { RestoreAccount } from '@/features/account/RestoreAccount';
import { pageLocale, privateMetadata } from '@/features/auth/page';
import { DeleteAccount } from '@/features/settings/DeleteAccount';
import { AccountGate } from '@/lib/session/gates';
import { readSession } from '@/lib/session/server';

type Props = PageProps<'/[locale]/settings/delete-account'>;

export const generateMetadata = ({ params }: Props): Promise<Metadata> =>
  privateMetadata(params, '/settings/delete-account', 'account.deleteTitle');

/** Outside of the other groups, because a suspended account can be deleted too. */
export default async function DeleteAccountPage({ params }: Props) {
  const session = await readSession();
  return (
    <AccountGate locale={await pageLocale(params)}>
      {session.status === 'user' && session.me.status === 'PENDING_DELETION' ? (
        <RestoreAccount scheduledFor={session.me.deletionScheduledFor} />
      ) : (
        <DeleteAccount />
      )}
    </AccountGate>
  );
}
