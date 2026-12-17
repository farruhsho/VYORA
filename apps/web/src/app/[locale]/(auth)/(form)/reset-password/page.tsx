import { nextOf, pageLocale, privateMetadata } from '@/features/auth/page';
import { ResetPassword } from '@/features/auth/ResetPassword';

type Props = PageProps<'/[locale]/reset-password'>;

export const generateMetadata = ({ params }: Props) =>
  privateMetadata(params, '/reset-password', 'auth.resetTitle');

/** V27, second half: the link of the mail. */
export default async function ResetPasswordPage({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const { token } = await searchParams;
  return (
    <ResetPassword token={typeof token === 'string' ? token : undefined} next={nextOf(undefined, locale)} />
  );
}
