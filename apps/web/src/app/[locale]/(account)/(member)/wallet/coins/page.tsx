import { parseReturn, parseShortfall } from '@/features/access/paths';
import { privateMetadata } from '@/features/auth/page';
import { CoinStore } from '@/features/store/CoinStore';

type Props = PageProps<'/[locale]/wallet/coins'>;

export const generateMetadata = ({ params }: Props) =>
  privateMetadata(params, '/wallet/coins', 'access.storeTitle');

/** V17. From a locked episode it knows how many coins are missing and the way back to it. */
export default async function CoinStorePage({ searchParams }: Props) {
  const query = await searchParams;
  return <CoinStore shortfall={parseShortfall(query.shortfall)} returnTo={parseReturn(query.return)} />;
}
