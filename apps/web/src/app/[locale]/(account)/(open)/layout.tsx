import { ActiveGate } from '@/features/account/ActiveGate';
import { pageLocale } from '@/features/auth/page';

/** G-GUEST: everybody, except an account that is suspended or about to be deleted. */
export default async function OpenLayout({ children, params }: LayoutProps<'/[locale]'>) {
  return (
    <ActiveGate locale={await pageLocale(params)} allowGuests>
      {children}
    </ActiveGate>
  );
}
