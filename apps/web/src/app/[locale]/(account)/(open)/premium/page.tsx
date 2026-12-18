import { parseReturn } from '@/features/access/paths';
import { privateMetadata } from '@/features/auth/page';
import { PremiumScreen } from '@/features/premium/PremiumScreen';

type Props = PageProps<'/[locale]/premium'>;

export const generateMetadata = ({ params }: Props) => privateMetadata(params, '/premium', 'nav.premium');

/** V16. Guests see the plans and sign in to buy one. */
export default async function PremiumPage({ searchParams }: Props) {
  const query = await searchParams;
  const plan = typeof query.plan === 'string' && /^[\w-]{1,64}$/.test(query.plan) ? query.plan : undefined;
  return <PremiumScreen returnTo={parseReturn(query.return)} planHint={plan} />;
}
