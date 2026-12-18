import type { AdminAuditDetail } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { AuditLog } from './AuditLog';

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/audit',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => undefined }),
}));

const record: AdminAuditDetail = {
  id: '0192f0c1-0000-7000-8000-0000000000c1',
  seq: 41,
  occurredAt: '2026-12-18T08:00:00.000Z',
  actor: { type: 'USER', id: '0192f0c1-0000-7000-8000-0000000000a1', displayName: 'Aida', roles: ['owner'] },
  action: 'economy.reward_policy.set',
  entityType: 'reward_policy',
  entityId: 'ZZ/*',
  reasonCode: 'OTHER',
  reasonText: 'Fewer ads in the launch week',
  approvalId: null,
  requestId: 'req-1',
  ipHash: null,
  result: 'SUCCESS',
  flagged: false,
  changes: [{ path: 'dailyLimit', before: 15, after: 12 }],
  userAgent: null,
  prevHash: 'a'.repeat(64),
  hash: 'b'.repeat(64),
};

function server(first: object) {
  let chain = first;
  return stubApi(({ route }) => {
    if (route.includes('/admin/audit-chain/verify')) {
      chain = {
        state: 'VERIFIED',
        checkedAt: '2026-12-18T09:00:00.000Z',
        checkedRecords: 41,
        brokenAtSeq: null,
      };
      return json(chain);
    }
    if (route.includes('/admin/audit-chain')) return json(chain);
    if (route.includes(`/admin/audit-logs/${record.id}`)) return json(record);
    if (route.includes('/admin/audit-logs')) return json({ items: [record], nextCursor: null });
    return apiError('NOT_FOUND', 404);
  });
}

const auditor = () => person({ roles: ['owner'], permissions: ['audit.read'] });

describe('AuditLog', () => {
  it('opens a record with before and after and its links in the hash chain', async () => {
    server({ state: 'NEVER_CHECKED', checkedAt: null, checkedRecords: 0, brokenAtSeq: null });
    renderAs(auditor(), <AuditLog />);
    fireEvent.click(await screen.findByRole('button', { name: /economy\.reward_policy\.set 41/ }));
    const detail = await screen.findByTestId('app-audit-detail');
    const diff = await within(detail).findByTestId('app-audit-diff');
    expect(diff).toHaveTextContent('dailyLimit');
    expect(diff).toHaveTextContent('Before: − 15');
    expect(diff).toHaveTextContent('After: + 12');
    expect(detail).toHaveTextContent('Hash chain, record 41');
    expect(detail).toHaveTextContent('a'.repeat(64));
    expect(detail).toHaveTextContent('b'.repeat(64));
    expect(detail).toHaveTextContent('Other: Fewer ads in the launch week');
    expect(detail).toHaveTextContent('Success');
    expect(detail).not.toHaveTextContent('OTHER');
    expect(screen.getByRole('table')).toHaveTextContent('Other: Fewer ads in the launch week');
  });

  it('checks the chain on request and shows when it was verified', async () => {
    const calls = server({ state: 'NEVER_CHECKED', checkedAt: null, checkedRecords: 0, brokenAtSeq: null });
    renderAs(auditor(), <AuditLog />);
    const chain = await screen.findByTestId('app-audit-chain');
    await waitFor(() => expect(chain).toHaveTextContent('Never checked'));
    fireEvent.click(within(chain).getByRole('button', { name: 'Verify chain now' }));
    await waitFor(() => expect(chain).toHaveTextContent(/Verified .*, 41 records/));
    expect(calls.filter(({ route }) => route.startsWith('POST')).map(({ route }) => route)).toEqual([
      'POST /api/v1/admin/audit-chain/verify',
    ]);
  });

  it('puts a broken chain above the log in red, and gives finance no verify button', async () => {
    server({ state: 'BROKEN', checkedAt: '2026-12-18T06:00:00.000Z', checkedRecords: 40, brokenAtSeq: 17 });
    renderAs(person({ roles: ['finance'], permissions: ['audit.finance.read'] }), <AuditLog />);
    const chain = await screen.findByTestId('app-audit-chain');
    await waitFor(() => expect(chain).toHaveTextContent('Record 17 does not match its hash.'));
    expect(within(chain).queryByRole('button', { name: 'Verify chain now' })).toBeNull();
  });
});
