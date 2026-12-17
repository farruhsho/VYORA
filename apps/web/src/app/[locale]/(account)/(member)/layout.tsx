import { ActiveGate } from '@/features/account/ActiveGate';
import { pageLocale } from '@/features/auth/page';

/** G-ACCOUNT: a guest is sent to the sign-in. */
export default async function MemberLayout({ children, params }: LayoutProps<'/[locale]'>) {
  return <ActiveGate locale={await pageLocale(params)}>{children}</ActiveGate>;
}
