import { privateMetadata } from '@/features/auth/page';
import { HistoryScreen } from '@/features/wallet/HistoryScreen';
import { parseLedgerFilter } from '@/features/wallet/ledger';

type Props = PageProps<'/[locale]/wallet/history'>;

export const generateMetadata = ({ params }: Props) =>
  privateMetadata(params, '/wallet/history', 'access.historyTitle');

/** V12b. `?type=` is the tab; an unknown one shows every row. */
export default async function WalletHistoryPage({ searchParams }: Props) {
  return <HistoryScreen filter={parseLedgerFilter((await searchParams).type)} />;
}
