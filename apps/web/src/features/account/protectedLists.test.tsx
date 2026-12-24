import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { AdsScreen } from '@/features/economy/AdsScreen';
import { Expenses } from '@/features/finance/Expenses';
import { OwnerOverview } from '@/features/finance/OwnerOverview';
import { RevenueReport } from '@/features/finance/RevenueReport';
import { Integrations } from '@/features/integrations/Integrations';
import { RoleMatrix } from '@/features/people/RoleMatrix';
import { StaffList } from '@/features/people/StaffList';
import { FlagList } from '@/features/settings/platform/Flags';
import { PaymentProviders } from '@/features/settings/platform/PaymentProviders';
import { RefundRequests } from '@/features/trust/RefundRequests';
import { person, renderAs } from './testing';

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => undefined, push: () => undefined }),
}));

const owner = person({
  roles: ['owner'],
  permissions: [
    'platform.flags.edit',
    'platform.payment_provider.manage',
    'platform.ads.edit',
    'finance.report.read',
    'roles.manage',
    'finance.refund.manage',
  ],
});

/** Lists that the API shows only within 15 minutes after a password (access-policy.guard.ts). */
const LISTS: [name: string, list: ReactElement][] = [
  ['the emergency switches', <FlagList key="1" killSwitches />],
  ['the keys of the outside services', <Integrations key="2" />],
  ['the payment providers', <PaymentProviders key="3" environment="PRODUCTION" />],
  ['the ad networks', <AdsScreen key="4" environment="PRODUCTION" />],
  ['the staff', <StaffList key="5" />],
  ['the roles', <RoleMatrix key="6" />],
  ['the refund requests', <RefundRequests key="7" />],
  ['the owner panel', <OwnerOverview key="8" />],
  ['the revenue', <RevenueReport key="9" />],
  ['the expenses', <Expenses key="10" />],
];

describe('a list that needs a fresh password', () => {
  it.each(LISTS)('opens the window by itself, once, and loads after it: %s (ru)', async (_, list) => {
    const refused = new Set<string>();
    const loaded = new Set<string>();
    let isConfirmed = false;
    stubApi(({ route }) => {
      if (route === 'POST /api/v1/auth/reauth') {
        isConfirmed = true;
        return json({ validUntil: '2026-12-18T09:15:00.000Z' });
      }
      if (!isConfirmed) {
        refused.add(route);
        return apiError('REAUTH_REQUIRED', 403);
      }
      loaded.add(route);
      // What a list looks like with its rows is the matter of its own test.
      return apiError('NOT_FOUND', 404);
    });
    renderAs(owner, list, 'ru');
    const dialog = await screen.findByRole('dialog', { name: 'Подтвердите, что это вы' });
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    fireEvent.change(within(dialog).getByLabelText('Пароль'), { target: { value: 'a test password' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Продолжить' }));
    await waitFor(() => expect(loaded.size).toBeGreaterThan(0));
    expect(screen.queryByRole('dialog')).toBeNull();
    // Only what was refused is asked for again.
    expect([...loaded].filter((route) => !refused.has(route))).toEqual([]);
  });
});
