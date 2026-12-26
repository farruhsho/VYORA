import type {
  AdminGuestSession,
  AdminUserDetail,
  AdminUserListItem,
  AdminUserSessionList,
} from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { GuestDetail, GuestLookup } from './GuestDetail';
import { SessionsTab } from './SessionsTab';
import { UserDetail } from './UserDetail';
import { UserList } from './UserList';

let search = new URLSearchParams();
const push = vi.fn();
const replace = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/users',
  useSearchParams: () => search,
  useRouter: () => ({ replace, push }),
}));

const USER_ID = '0192f0c1-0000-7000-8000-0000000000a1';
const row: AdminUserListItem = {
  id: USER_ID,
  displayName: 'Aigerim',
  isTestAccount: true,
  email: 'a***@example.com',
  isEmailMasked: true,
  status: 'ACTIVE',
  roles: [],
  isPremium: true,
  coinBalance: null,
  countryCode: 'KG',
  createdAt: '2026-12-01T08:00:00.000Z',
  lastActiveAt: null,
};
const detail: AdminUserDetail = {
  ...row,
  isTestAccount: false,
  emailVerified: true,
  suspension: null,
  deletionScheduledFor: null,
  ageBand: 'ADULT',
  uiLocale: 'ru',
  contentLanguages: ['ru'],
  linkedProviders: ['GOOGLE'],
  mfaEnabled: false,
  lastLoginAt: null,
  consents: [{ purpose: 'ANALYTICS', granted: true, updatedAt: '2026-12-01T08:00:00.000Z' }],
  legalAcceptances: [{ docType: 'TERMS', version: '1.0', acceptedAt: '2026-12-01T08:00:00.000Z' }],
  mergedGuestSessions: [],
  premium: { isActive: true, state: 'ACTIVE', accessUntil: '2027-01-01T00:00:00.000Z' },
  wallet: null,
  counts: {
    activeSessions: 2,
    unlocks: 7,
    reportsAgainst: 1,
    activeStrikes: 0,
    openTickets: 3,
    openRiskFlags: 0,
  },
};
const moderator = () =>
  person({
    id: '0192f0c1-0000-7000-8000-0000000000ff',
    roles: ['moderator'],
    permissions: ['users.read', 'users.suspend'],
  });

describe('UserList', () => {
  beforeEach(() => {
    search = new URLSearchParams();
    push.mockReset();
    replace.mockReset();
  });

  it('shows the accounts from the API with the filters of the address', async () => {
    search = new URLSearchParams('q=Aig&status=ACTIVE&kind=test');
    const calls = stubApi(({ route }) =>
      route.includes('/admin/users') ? json({ items: [row], nextCursor: null }) : apiError('NOT_FOUND', 404),
    );
    renderAs(moderator(), <UserList />);
    const table = await screen.findByRole('table');
    expect(table).toHaveTextContent('Aigerim');
    expect(table).toHaveTextContent('a***@example.com');
    expect(table).toHaveTextContent('Test account');
    expect(table).toHaveTextContent('Paid plan');
    expect(screen.getByText(/full address is for support/)).toBeInTheDocument();
    const route = decodeURIComponent(calls[0]!.route);
    expect(route).toContain('q=Aig');
    expect(route).toContain('status=ACTIVE');
    expect(route).toContain('isTestAccount=true');
    expect(route).toContain('sort=-createdAt');
    fireEvent.click(screen.getByRole('button', { name: /Aigerim/ }));
    expect(push).toHaveBeenCalledWith(`/admin/users/${USER_ID}`);
  });

  it('searches by an e-mail address without putting it into the address bar', async () => {
    const calls = stubApi(() => json({ items: [row], nextCursor: null }));
    renderAs(moderator(), <UserList />);
    await screen.findByRole('table');
    const box = screen.getByRole('searchbox');
    fireEvent.change(box, { target: { value: 'person@example.com' } });
    fireEvent.submit(box.closest('form')!);
    await waitFor(() =>
      expect(calls.some(({ route }) => decodeURIComponent(route).includes('q=person@example.com'))).toBe(
        true,
      ),
    );
    expect(replace.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('person'))).toEqual(
      [],
    );
    // A name still goes into the address, so the list can be shared.
    fireEvent.change(box, { target: { value: 'Aigerim' } });
    fireEvent.submit(box.closest('form')!);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/admin/users?q=Aigerim', { scroll: false }));
  });

  it('says honestly that nothing matches', async () => {
    search = new URLSearchParams('q=nobody');
    stubApi(() => json({ items: [], nextCursor: null }));
    renderAs(moderator(), <UserList />);
    expect(await screen.findByText('Nothing found')).toBeInTheDocument();
  });

  it('shows the Russian texts', async () => {
    stubApi(() => json({ items: [], nextCursor: null }));
    renderAs(moderator(), <UserList />, 'ru');
    expect(await screen.findByText('Аккаунтов нет')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Пользователи' })).toBeInTheDocument();
  });
});

describe('UserDetail', () => {
  beforeEach(() => {
    search = new URLSearchParams();
  });

  it('suspends only with a message and a reason, and sends what the API wants', async () => {
    const calls = stubApi(({ route }) => {
      if (route.startsWith('POST') && route.includes('/suspend')) {
        return json({ id: USER_ID, status: 'SUSPENDED', suspendedUntil: null, isTestAccount: false });
      }
      if (route.includes(`/admin/users/${USER_ID}`)) return json(detail);
      return apiError('NOT_FOUND', 404);
    });
    renderAs(moderator(), <UserDetail userId={USER_ID} />);
    expect(await screen.findByRole('heading', { name: 'Aigerim' })).toBeInTheDocument();
    // A moderator cannot send reset links or mark test accounts.
    expect(screen.queryByRole('button', { name: 'Send password reset' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mark as test account' })).toBeNull();
    fireEvent.click(screen.getByTestId('app-people-action-suspend'));
    const dialog = await screen.findByTestId('app-people-suspend');
    const confirm = within(dialog).getByRole('button', { name: 'Suspend' });
    expect(confirm).toBeDisabled();
    const [message, explanation] = within(dialog).getAllByRole('textbox');
    fireEvent.change(message!, { target: { value: 'Your comments broke the rules.' } });
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Reason for the audit log' }));
    fireEvent.click(within(dialog).getByRole('option', { name: 'Other' }));
    expect(confirm).toBeDisabled();
    fireEvent.change(explanation!, { target: { value: 'Repeated spam in comments' } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(calls.filter(({ route }) => route.startsWith('POST')).map(({ body }) => body)).toEqual([
        {
          duration: 'DAYS_7',
          userMessage: 'Your comments broke the rules.',
          reasonCode: 'OTHER',
          reasonText: 'Repeated spam in comments',
        },
      ]),
    );
  });

  it('never offers to suspend the own account and shows a suspension with its message', async () => {
    const me = moderator();
    stubApi(({ route }) =>
      route.includes('/admin/users/')
        ? json({
            ...detail,
            id: me.id,
            status: 'SUSPENDED',
            suspension: { until: null, reason: 'Spam in comments.' },
          })
        : apiError('NOT_FOUND', 404),
    );
    renderAs(me, <UserDetail userId={me.id} />);
    expect(await screen.findByText('Suspended until someone restores the account')).toBeInTheDocument();
    expect(screen.getByText(/Spam in comments/)).toBeInTheDocument();
    expect(screen.queryByTestId('app-people-action-suspend')).toBeNull();
    expect(screen.queryByTestId('app-people-action-restore')).toBeNull();
  });

  it('shows the counters of the activity tab from the API', async () => {
    search = new URLSearchParams('tab=activity');
    stubApi(({ route }) => (route.includes('/admin/users/') ? json(detail) : apiError('NOT_FOUND', 404)));
    renderAs(moderator(), <UserDetail userId={USER_ID} />);
    const counts = await screen.findByTestId('app-people-counts');
    expect(within(counts).getByText('Unlocked episodes').nextSibling).toHaveTextContent('7');
    expect(within(counts).getByText('Open support tickets').nextSibling).toHaveTextContent('3');
  });

  it('answers an unknown account with the admin 404', async () => {
    stubApi(() => apiError('NOT_FOUND', 404));
    renderAs(moderator(), <UserDetail userId={USER_ID} />);
    expect(await screen.findByRole('link', { name: /admin/i })).toBeInTheDocument();
  });
});

describe('SessionsTab', () => {
  it('lists open sessions and the devices with other accounts', async () => {
    const list: AdminUserSessionList = {
      items: [
        {
          id: '0192f0c1-0000-7000-8000-0000000000b1',
          platform: 'ANDROID',
          deviceName: 'Android',
          countryCode: 'KG',
          createdAt: '2026-12-01T08:00:00.000Z',
          lastSeenAt: '2026-12-02T08:00:00.000Z',
          isStaffSession: false,
          revokedAt: null,
          revokeReason: null,
        },
        {
          id: '0192f0c1-0000-7000-8000-0000000000b2',
          platform: 'WEB',
          deviceName: 'Chrome on Windows',
          countryCode: null,
          createdAt: '2026-11-01T08:00:00.000Z',
          lastSeenAt: '2026-11-02T08:00:00.000Z',
          isStaffSession: false,
          revokedAt: '2026-11-03T08:00:00.000Z',
          revokeReason: 'ACCOUNT_SUSPENDED',
        },
      ],
      devices: [
        {
          id: '0192f0c1-0000-7000-8000-0000000000c1',
          platform: 'ANDROID',
          model: 'Pixel 7',
          osVersion: '15',
          appVersion: '1.0.0',
          riskScore: 60,
          rewardsBlockedUntil: '2026-12-31T00:00:00.000Z',
          firstLinkedAt: '2026-12-01T08:00:00.000Z',
          lastSeenAt: '2026-12-02T08:00:00.000Z',
          otherAccounts: 2,
        },
      ],
    };
    stubApi(() => json(list));
    renderAs(moderator(), <SessionsTab userId={USER_ID} />);
    const table = await screen.findByRole('table');
    expect(table).toHaveTextContent('Open');
    expect(table).toHaveTextContent('Account suspended');
    const devices = screen.getByTestId('app-people-devices');
    expect(devices).toHaveTextContent('Pixel 7');
    expect(devices).toHaveTextContent('Risk score 60');
    expect(devices).toHaveTextContent('2 other accounts on it');
    expect(devices).toHaveTextContent('Rewarded ads blocked until');
  });
});

describe('guests', () => {
  const guest: AdminGuestSession = {
    id: '0192f0c1-0000-7000-8000-0000000000d1',
    platform: 'IOS',
    status: 'ACTIVE',
    countryCode: 'KZ',
    uiLocale: 'ru',
    episodesInProgress: 4,
    createdAt: '2026-12-01T08:00:00.000Z',
    lastActiveAt: '2026-12-02T08:00:00.000Z',
    expiresAt: '2027-03-01T08:00:00.000Z',
    mergedIntoUserId: null,
    mergedAt: null,
  };

  it('opens a guest only by a valid id', () => {
    push.mockReset();
    stubApi(() => undefined);
    renderAs(moderator(), <GuestLookup />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'not an id' } });
    fireEvent.click(screen.getByTestId('app-people-guest-open'));
    expect(screen.getByText('This number is not complete. Copy all of it.')).toBeInTheDocument();
    expect(push).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox'), { target: { value: guest.id } });
    fireEvent.click(screen.getByTestId('app-people-guest-open'));
    expect(push).toHaveBeenCalledWith(`/admin/guests/${guest.id}`);
  });

  it('shows a guest and offers the erasure only to support and privacy staff', async () => {
    stubApi(({ route }) => (route.includes('/admin/guests/') ? json(guest) : apiError('NOT_FOUND', 404)));
    const view = renderAs(moderator(), <GuestDetail guestSessionId={guest.id} />);
    expect(await screen.findByText('Episodes in progress')).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.queryByTestId('app-people-guest-erase')).toBeNull();
    view.unmount();
    renderAs(
      person({ roles: ['support_agent'], permissions: ['users.read', 'users.support.manage'] }),
      <GuestDetail guestSessionId={guest.id} />,
    );
    expect(await screen.findByTestId('app-people-guest-erase')).toBeInTheDocument();
  });
});
