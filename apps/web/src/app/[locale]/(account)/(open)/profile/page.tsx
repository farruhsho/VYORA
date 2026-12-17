import type { Metadata } from 'next';
import { Profile } from '@/features/account/Profile';
import { privateMetadata } from '@/features/auth/page';

export const generateMetadata = ({ params }: PageProps<'/[locale]/profile'>): Promise<Metadata> =>
  privateMetadata(params, '/profile', 'nav.profile');

export default function ProfilePage() {
  return <Profile />;
}
