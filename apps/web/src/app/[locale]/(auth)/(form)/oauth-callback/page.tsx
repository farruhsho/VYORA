import { OAuthCallback } from '@/features/auth/OAuthCallback';
import { pageLocale, privateMetadata } from '@/features/auth/page';

/** Typed by hand: the generated route types follow the next build. */
type Props = { params: Promise<{ locale: string }> };

export const generateMetadata = ({ params }: Props) => privateMetadata(params, '/oauth-callback', 'auth.signIn');

/** Back from Google or Apple. The token is in the fragment and only the script of the page reads it. */
export default async function OAuthCallbackPage({ params }: Props) {
  await pageLocale(params);
  return <OAuthCallback />;
}
