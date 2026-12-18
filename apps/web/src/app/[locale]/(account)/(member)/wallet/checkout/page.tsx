import { IdSchema } from '@platform/contracts/dist/common';
import { privateMetadata } from '@/features/auth/page';
import { CheckoutReturn } from '@/features/store/CheckoutReturn';

type Props = PageProps<'/[locale]/wallet/checkout'>;

export const generateMetadata = ({ params }: Props) =>
  privateMetadata(params, '/wallet/checkout', 'access.checkoutWaitingTitle');

/** Where the bank sends the buyer back, with `?checkout={id}`. */
export default async function CheckoutReturnPage({ searchParams }: Props) {
  const parsed = IdSchema.safeParse((await searchParams).checkout);
  return <CheckoutReturn checkoutId={parsed.success ? parsed.data : null} />;
}
