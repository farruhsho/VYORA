import { privateMetadata } from '@/features/auth/page';
import { PaymentsScreen } from '@/features/store/PaymentsScreen';

type Props = PageProps<'/[locale]/wallet/payments'>;

export const generateMetadata = ({ params }: Props) =>
  privateMetadata(params, '/wallet/payments', 'access.paymentsTitle');

export default function PaymentsPage() {
  return <PaymentsScreen />;
}
