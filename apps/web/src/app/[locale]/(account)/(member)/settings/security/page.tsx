import type { Metadata } from 'next';
import { SecuritySettings } from '@/features/account/SecuritySettings';
import { privateMetadata } from '@/features/auth/page';

export const generateMetadata = ({ params }: PageProps<'/[locale]/settings/security'>): Promise<Metadata> =>
  privateMetadata(params, '/settings/security', 'account.securityTitle');

export default function SecurityPage() {
  return <SecuritySettings />;
}
