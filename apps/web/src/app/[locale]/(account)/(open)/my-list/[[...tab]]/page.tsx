import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { privateMetadata } from '@/features/auth/page';
import { Library } from '@/features/library/Library';
import { parseLibraryTab } from '@/features/library/tabs';

type Props = PageProps<'/[locale]/my-list/[[...tab]]'>;

export const generateMetadata = ({ params }: Props): Promise<Metadata> =>
  privateMetadata(params, '/my-list', 'nav.myList');

export default async function MyListPage({ params }: Props) {
  const tab = parseLibraryTab((await params).tab);
  if (!tab) notFound();
  return <Library tab={tab} />;
}
