import { nextOf, onlyForGuests, pageLocale, privateMetadata } from '@/features/auth/page';
import { LoginForm } from '@/features/auth/LoginForm';
import { parseReason } from '@/features/auth/reason';

type Props = PageProps<'/[locale]/login'>;

export const generateMetadata = ({ params }: Props) => privateMetadata(params, '/login', 'auth.signIn');

/** V25. `next` brings the person back to the page that asked for the account. */
export default async function LoginPage({ params, searchParams }: Props) {
  const locale = await pageLocale(params);
  const { next, reason } = await searchParams;
  const target = nextOf(next, locale);
  await onlyForGuests(target);
  return <LoginForm next={target} reason={parseReason(reason)} />;
}
