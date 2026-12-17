import type { Metadata } from 'next';
import { LanguageSettings } from '@/features/settings/LanguageSettings';
import { privateMetadata } from '@/features/auth/page';

export const generateMetadata = ({ params }: PageProps<'/[locale]/settings/language'>): Promise<Metadata> =>
  privateMetadata(params, '/settings/language', 'account.languageTitle');

export default function LanguagePage() {
  return <LanguageSettings />;
}
