import { IdSchema } from '@platform/contracts/dist/common';
import { notFound } from 'next/navigation';
import { privateMetadata } from '@/features/auth/page';
import { PaymentDetail } from '@/features/store/PaymentDetail';

type Props = PageProps<'/[locale]/wallet/payments/[paymentId]'>;

export const generateMetadata = async ({ params }: Props) =>
  privateMetadata(params, `/wallet/payments/${(await params).paymentId}`, 'access.receiptTitle');

/** The receipt of one payment. */
export default async function PaymentPage({ params }: Props) {
  const parsed = IdSchema.safeParse((await params).paymentId);
  if (!parsed.success) notFound();
  return <PaymentDetail paymentId={parsed.data} />;
}
