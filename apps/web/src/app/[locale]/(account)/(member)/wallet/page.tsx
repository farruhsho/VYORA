import { privateMetadata } from '@/features/auth/page';
import { WalletScreen } from '@/features/wallet/WalletScreen';

type Props = PageProps<'/[locale]/wallet'>;

export const generateMetadata = ({ params }: Props) =>
  privateMetadata(params, '/wallet', 'access.walletTitle');

/** V12. */
export default function WalletPage() {
  return <WalletScreen />;
}
