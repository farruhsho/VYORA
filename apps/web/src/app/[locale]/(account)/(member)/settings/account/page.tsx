import type { Metadata } from 'next';
import { AccountSettings } from '@/features/settings/AccountSettings';
import { privateMetadata } from '@/features/auth/page';

export const generateMetadata = ({ params }: PageProps<'/[locale]/settings/account'>): Promise<Metadata> =>
  privateMetadata(params, '/settings/account', 'account.title');

export default function AccountPage() {
  return <AccountSettings />;
}
