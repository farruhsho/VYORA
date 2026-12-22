import type { AdminRoleMatrix, AdminStaffMember } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { rolesRequest } from './ChangeRolesDialog';
import { RoleMatrix, byDomain } from './RoleMatrix';
import { StaffList, allowedActions } from './StaffList';

let search = new URLSearchParams();
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/roles',
  useSearchParams: () => search,
  useRouter: () => ({ replace: () => undefined }),
}));

const ME = '0192f0c1-0000-7000-8000-000000000001';
const finance: AdminStaffMember = {
  id: '0192f0c1-0000-7000-8000-0000000000f1',
  displayName: 'Bakyt',
  email: 'bakyt@example.com',
  status: 'ACTIVE',
  roles: [
    {
      key: 'finance',
      name: 'Finance manager',
      grantedAt: '2026-11-01T08:00:00.000Z',
      grantedBy: { id: ME, displayName: 'Aida' },
      expiresAt: '2027-01-31T00:00:00.000Z',
    },
  ],
  mfaEnabled: true,
  lastLoginAt: '2026-12-20T08:00:00.000Z',
  activeSessions: 2,
};
const ownerRow: AdminStaffMember = {
  ...finance,
  id: ME,
  displayName: 'Aida',
  email: 'aida@example.com',
  roles: [{ key: 'owner', name: 'Owner', grantedAt: '2026-11-01T08:00:00.000Z', grantedBy: null, expiresAt: null }],
  activeSessions: 1,
};
const matrix: AdminRoleMatrix = {
  roles: [
    {
      id: '0192f0c1-0000-7000-8000-0000000000b1',
      key: 'owner',
      name: 'Owner',
      description: 'Full control',
      isSystem: true,
      permissions: ['roles.manage', 'users.read'],
      memberCount: 1,
      updatedAt: '2026-11-01T08:00:00.000Z',
    },
    {
      id: '0192f0c1-0000-7000-8000-0000000000b2',
      key: 'finance',
      name: 'Finance manager',
      description: 'Payments and refunds',
      isSystem: true,
      permissions: ['users.read'],
      memberCount: 1,
      updatedAt: '2026-11-01T08:00:00.000Z',
    },
  ],
  permissions: [
    {
      key: 'roles.manage',
      domain: 'roles',
      description: 'Assign roles and edit derived roles (ROLE-002)',
      isSensitive: true,
      needsSecondApprover: true,
      ownerOnly: true,
    },
    {
      key: 'users.read',
      domain: 'users',
      description: 'Look up users',
      isSensitive: false,
      needsSecondApprover: false,
      ownerOnly: false,
    },
  ],
};
const owner = () =>
  person({
    roles: ['owner'],
    permissions: ['roles.manage', 'security.mfa.reset', 'security.staff_session.revoke'],
  });

describe('StaffList', () => {
  beforeEach(() => {
    search = new URLSearchParams();
  });

  it('lists staff with their roles, two-step sign-in and open sessions from the API', async () => {
    const calls = stubApi(({ route }) => {
      if (route.includes('/admin/staff')) return json({ items: [ownerRow, finance], nextCursor: null });
      if (route.includes('/admin/roles')) return json(matrix);
      return apiError('NOT_FOUND', 404);
    });
    search = new URLSearchParams('role=finance&mfa=on&q=ba');
    renderAs(owner(), <StaffList />);
    const table = await screen.findByRole('table');
    expect(table).toHaveTextContent('Bakyt');
    expect(table).toHaveTextContent('Finance manager');
    expect(table).toHaveTextContent('Owner');
    const route = decodeURIComponent(calls.find((call) => call.route.includes('/admin/staff'))!.route);
    expect(route).toContain('roleKey=finance');
    expect(route).toContain('mfaEnabled=true');
    expect(route).toContain('q=ba');
  });

  it('says honestly that nobody holds a staff role', async () => {
    stubApi(({ route }) =>
      route.includes('/admin/staff') ? json({ items: [], nextCursor: null }) : json(matrix),
    );
    renderAs(owner(), <StaffList />);
    expect(await screen.findByText('No staff yet')).toBeInTheDocument();
  });

  it('shows the error of a failed list', async () => {
    stubApi(({ route }) => (route.includes('/admin/staff') ? apiError('INTERNAL', 500) : json(matrix)));
    renderAs(owner(), <StaffList />);
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });

  it('ends all sessions of a member only with a reason of at least ten characters', async () => {
    const calls = stubApi(({ route }) => {
      if (route.startsWith('POST') && route.includes('/staff-sessions/revoke')) return json({ revokedCount: 2 });
      if (route.includes('/admin/staff')) return json({ items: [finance], nextCursor: null });
      if (route.includes('/admin/roles')) return json(matrix);
      return apiError('NOT_FOUND', 404);
    });
    renderAs(owner(), <StaffList />);
    fireEvent.click(await screen.findByRole('button', { name: /Bakyt/ }));
    const detail = await screen.findByTestId('app-staff-detail');
    expect(detail).toHaveTextContent('bakyt@example.com');
    fireEvent.click(within(detail).getByTestId('app-staff-revoke'));
    const dialog = await screen.findByTestId('app-staff-revoke-dialog');
    const confirm = within(dialog).getByRole('button', { name: 'End sessions' });
    expect(confirm).toBeDisabled();
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'Laptop was stolen today' } });
    expect(confirm).toBeEnabled();
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(calls.filter(({ route }) => route.startsWith('POST')).map(({ body }) => body)).toEqual([
        { scope: 'USER', userId: finance.id, reason: 'Laptop was stolen today' },
      ]),
    );
  });

  it('offers no action on the own account', async () => {
    stubApi(({ route }) => {
      if (route.includes('/admin/staff')) return json({ items: [ownerRow], nextCursor: null });
      return json(matrix);
    });
    renderAs(owner(), <StaffList />);
    fireEvent.click(await screen.findByRole('button', { name: /Aida/ }));
    const detail = await screen.findByTestId('app-staff-detail');
    expect(detail).toHaveTextContent('This is your account');
    expect(within(detail).queryByTestId('app-staff-change-roles')).toBeNull();
  });
});

describe('the rules of the staff screen', () => {
  const me = (roles: string[], permissions: string[]) => ({
    id: ME,
    roles,
    can: (permission: string) => permissions.includes(permission),
  });

  it("lets only an owner act on an owner and reset a staff member's second factor", () => {
    const tech = me(['tech_admin'], ['security.mfa.reset', 'security.staff_session.revoke']);
    expect(allowedActions({ ...ownerRow, id: 'x' }, tech)).toMatchObject({ reason: 'owner', sessions: false });
    expect(allowedActions(finance, tech)).toEqual({ roles: false, mfa: false, sessions: true, reason: null });
    const boss = me(['owner'], ['roles.manage', 'security.mfa.reset', 'security.staff_session.revoke']);
    expect(allowedActions(finance, boss)).toEqual({ roles: true, mfa: true, sessions: true, reason: null });
    expect(allowedActions(ownerRow, boss).reason).toBe('self');
  });

  it('sends the whole new set and keeps the end date of a role that stays', () => {
    expect(rolesRequest(finance, new Set(['support_agent', 'finance']), '  New duties in support  ')).toEqual({
      roles: [
        { key: 'finance', expiresAt: '2027-01-31T00:00:00.000Z' },
        { key: 'support_agent', expiresAt: null },
      ],
      reasonText: 'New duties in support',
    });
  });

  it('groups permissions by area', () => {
    expect(byDomain(matrix.permissions).map(([domain, list]) => [domain, list.length])).toEqual([
      ['roles', 1],
      ['users', 1],
    ]);
  });
});

describe('RoleMatrix', () => {
  it('shows which role holds which permission, read only', async () => {
    stubApi(() => json(matrix));
    renderAs(owner(), <RoleMatrix />);
    const view = await screen.findByTestId('app-role-matrix');
    expect(view).toHaveTextContent('roles.manage');
    expect(view).toHaveTextContent('Owner only');
    expect(within(view).getAllByLabelText('Yes')).toHaveLength(3);
    expect(within(view).queryByRole('button', { name: /save/i })).toBeNull();
  });
});
