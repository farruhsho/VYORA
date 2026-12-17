import { redirect } from 'next/navigation';
import { nextOf, pageLocale, privateMetadata } from '@/features/auth/page';
import { AcceptDocuments } from '@/features/legal/AcceptDocuments';
import { AccountGate } from '@/lib/session/gates';
import { readSession } from '@/lib/session/server';

type Props = PageProps<'/[locale]/legal/accept'>;

export const generateMetadata = ({ params }: Props) =>
  privateMetadata(params, '/legal/accept', 'account.acceptTitle');

/** G-LEGAL: a major new version needs a new yes before money, rewards and unlocks (BR-1411). */
export default async function AcceptPage({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const next = nextOf((await searchParams).next, locale);
  const session = await readSession();
  if (session.status === 'user' && session.me.pendingDocuments.length === 0) redirect(next);
  return (
    <AccountGate locale={locale}>
      <AcceptDocuments next={next} documents={session.status === 'user' ? session.me.pendingDocuments : []} />
    </AccountGate>
  );
}
