import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { privateMetadata } from '@/features/auth/page';
import { Library } from '@/features/library/Library';
import { parseLibraryTab } from '@/features/library/tabs';
import { UnlockedLibrary } from '@/features/wallet/UnlockedLibrary';

type Props = PageProps<'/[locale]/my-list/[[...tab]]'>;

export const generateMetadata = ({ params }: Props): Promise<Metadata> =>
  privateMetadata(params, '/my-list', 'nav.myList');

export default async function MyListPage({ params }: Props) {
  const rest = (await params).tab;
  // The tab of the unlocks lives with the wallet (V19).
  if (rest?.length === 1 && rest[0] === 'unlocked') return <UnlockedLibrary />;
  const tab = parseLibraryTab(rest);
  if (!tab) notFound();
  return <Library tab={tab} />;
}
