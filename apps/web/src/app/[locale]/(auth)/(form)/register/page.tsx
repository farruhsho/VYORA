import { nextOf, onlyForGuests, pageLocale, privateMetadata } from '@/features/auth/page';
import { parseReason } from '@/features/auth/reason';
import { RegisterForm } from '@/features/auth/RegisterForm';

type Props = PageProps<'/[locale]/register'>;

export const generateMetadata = ({ params }: Props) =>
  privateMetadata(params, '/register', 'auth.createAccount');

/** V26. */
export default async function RegisterPage({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const { next, reason } = await searchParams;
  const target = nextOf(next, locale);
  await onlyForGuests(target);
  return <RegisterForm next={target} reason={parseReason(reason)} />;
}
