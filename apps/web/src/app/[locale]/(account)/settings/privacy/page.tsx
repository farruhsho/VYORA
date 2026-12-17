import type { Metadata } from 'next';
import { PrivacySettings } from '@/features/settings/PrivacySettings';
import { privateMetadata } from '@/features/auth/page';

export const generateMetadata = ({ params }: PageProps<'/[locale]/settings/privacy'>): Promise<Metadata> =>
  privateMetadata(params, '/settings/privacy', 'account.privacyTitle');

export default function PrivacyPage() {
  return <PrivacySettings />;
}
