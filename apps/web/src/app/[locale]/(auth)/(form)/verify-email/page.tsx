import { pageLocale, privateMetadata } from '@/features/auth/page';
import { VerifyEmail } from '@/features/auth/VerifyEmail';

type Props = PageProps<'/[locale]/verify-email'>;

export const generateMetadata = ({ params }: Props) =>
  privateMetadata(params, '/verify-email', 'auth.verifyPageTitle');

/** The links of "confirm your address" and "confirm your new address". */
export default async function VerifyEmailPage({ params, searchParams }: Props) {
  await pageLocale(params);
  const { token, purpose } = await searchParams;
  return (
    <VerifyEmail
      token={typeof token === 'string' ? token : undefined}
      purpose={purpose === 'email-change' ? 'email-change' : 'verify'}
    />
  );
}
