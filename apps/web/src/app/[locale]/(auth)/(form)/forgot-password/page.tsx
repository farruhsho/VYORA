import { ForgotPassword } from '@/features/auth/ForgotPassword';
import { pageLocale, privateMetadata } from '@/features/auth/page';

type Props = PageProps<'/[locale]/forgot-password'>;

export const generateMetadata = ({ params }: Props) =>
  privateMetadata(params, '/forgot-password', 'auth.forgotTitle');

/** V27. Also for somebody who is signed in and does not remember the password any more. */
export default async function ForgotPasswordPage({ params }: Props) {
  await pageLocale(params);
  return <ForgotPassword />;
}
