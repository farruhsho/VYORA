import type { Metadata } from 'next';
import { PlaybackSettings } from '@/features/settings/PlaybackSettings';
import { privateMetadata } from '@/features/auth/page';

export const generateMetadata = ({ params }: PageProps<'/[locale]/settings/playback'>): Promise<Metadata> =>
  privateMetadata(params, '/settings/playback', 'account.playbackTitle');

export default function PlaybackPage() {
  return <PlaybackSettings />;
}
