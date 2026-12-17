import type { Metadata } from 'next';
import { SettingsIndex } from '@/features/settings/SettingsIndex';
import { privateMetadata } from '@/features/auth/page';

export const generateMetadata = ({ params }: PageProps<'/[locale]/settings'>): Promise<Metadata> =>
  privateMetadata(params, '/settings', 'nav.settings');

export default function SettingsIndexPage() {
  return <SettingsIndex />;
}
