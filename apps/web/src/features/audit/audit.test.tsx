import type { AdminAuditDetail } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { CATALOGS, COMPLETE_LOCALES } from '@/i18n/messages';
import { AuditLog } from './AuditLog';
import { ACTION_GROUPS, ENTITY_TYPES, actionGroup } from './labels';

const API = path.resolve(import.meta.dirname, '../../../../backend/src');

/** The literal actions and objects in the files of the API that write to the audit log. */
function writtenByApi() {
  const actions = new Set<string>();
  const entities = new Set<string>();
  for (const file of readdirSync(API, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.ts') || file.endsWith('spec.ts')) continue;
    const code = readFileSync(path.join(API, file), 'utf8');
    if (!code.includes('audit')) continue;
    // The line of the action, and all of its value when that takes several lines.
    for (const [line] of [...code.matchAll(/\baction:.*/g), ...code.matchAll(/\baction:[^,;]*/g)]) {
      for (const [, action] of line.matchAll(/'([a-z_]+(?:\.[a-z_]+)+)'/g)) actions.add(action!);
    }
    for (const [, type] of code.matchAll(/\bentityType: '([a-z_]+)'/g)) entities.add(type!);
  }
  return { actions: [...actions], entities: [...entities] };
}

let search = new URLSearchParams();
const replace = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/audit',
  useSearchParams: () => search,
  useRouter: () => ({ replace: (url: string) => replace(url) }),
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
  beforeEach(() => {
    search = new URLSearchParams();
    replace.mockReset();
  });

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

  it('says which switch was stopped or turned on, by the name of its page (ru)', async () => {
    const line = (seq: number, action: string, entityId: string) => ({
      ...record,
      id: `0192f0c1-0000-7000-8000-0000000000d${seq}`,
      seq,
      action,
      entityType: 'feature_flag',
      entityId,
    });
    const items = [
      line(3, 'platform.flags.turn_on', 'ai_generation'),
      line(2, 'platform.flags.turn_off', 'ai_generation'),
      // Written before the two actions above were told apart.
      line(1, 'platform.flags.update', 'payments.gateway'),
    ];
    stubApi(({ route }) => {
      if (route.includes('/admin/audit-chain'))
        return json({ state: 'NEVER_CHECKED', checkedAt: null, checkedRecords: 0, brokenAtSeq: null });
      const own = items.find(({ id }) => route.includes(`/admin/audit-logs/${id}`));
      if (own) return json(own);
      if (route.includes('/admin/audit-logs')) return json({ items, nextCursor: null });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(auditor(), <AuditLog />, 'ru');
    const table = await screen.findByRole('table');
    expect(await within(table).findByText('Включено: Новые задания генерации ИИ')).toBeInTheDocument();
    expect(within(table).getByText('Остановлено: Новые задания генерации ИИ')).toBeInTheDocument();
    expect(within(table).getByText(/^Изменён переключатель функции: \D+$/)).toBeInTheDocument();
    expect(table).not.toHaveTextContent('ai_generation');
    expect(table).not.toHaveTextContent('payments.gateway');

    fireEvent.click(within(table).getByRole('button', { name: /Остановлено: .* 2$/ }));
    const detail = await screen.findByTestId('app-audit-detail');
    // The key is for support, and only in the record.
    expect(await within(detail).findByText('ai_generation')).toBeInTheDocument();
    expect(
      screen.getByRole('dialog', { name: 'Остановлено: Новые задания генерации ИИ' }),
    ).toBeInTheDocument();
  });

  it('names actions, roles and objects in words, and the key only in the record', async () => {
    const published = {
      ...record,
      id: '0192f0c1-0000-7000-8000-0000000000c2',
      seq: 42,
      action: 'content.episode.publish',
      entityType: 'episode',
      entityId: '01a294a2-3df3-7000-8000-000000000001',
      reasonCode: null,
      reasonText: null,
      actor: { ...record.actor, roles: ['content_manager', 'owner', 'ai_ops'] },
    };
    stubApi(({ route }) => {
      if (route.includes('/admin/audit-chain'))
        return json({ state: 'NEVER_CHECKED', checkedAt: null, checkedRecords: 0, brokenAtSeq: null });
      if (route.includes('/admin/audit-logs')) return json({ items: [published], nextCursor: null });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(auditor(), <AuditLog />);
    const table = await screen.findByRole('table');
    await within(table).findByText('Episode published');
    expect(table).not.toHaveTextContent('content.episode.publish');
    expect(table).toHaveTextContent('Content manager +2');
    expect(table).toHaveTextContent('Episode 01a294a2');
    expect(table).not.toHaveTextContent('3df3');
    // No "None" in the reason column of a record that needs no reason, and no request id column.
    expect(within(table).getByText('None')).toHaveClass('sr-only');
    expect(within(table).queryByRole('columnheader', { name: 'Request ID' })).toBeNull();
  });

  it('opens the details from anywhere on the row', async () => {
    server({ state: 'NEVER_CHECKED', checkedAt: null, checkedRecords: 0, brokenAtSeq: null });
    renderAs(auditor(), <AuditLog />);
    fireEvent.click(await screen.findByText('Other: Fewer ads in the launch week'));
    expect(await screen.findByTestId('app-audit-detail')).toBeInTheDocument();
  });

  it('reads an area and a word without a dot as a group of actions', async () => {
    search = new URLSearchParams('group=roles&from=2026-12-01');
    let calls = server({ state: 'NEVER_CHECKED', checkedAt: null, checkedRecords: 0, brokenAtSeq: null });
    const first = renderAs(auditor(), <AuditLog />);
    await screen.findByRole('table');
    expect(calls.map(({ route }) => route)).toContainEqual(
      expect.stringMatching(/\/admin\/audit-logs\?(?=.*action=roles\.)(?=.*from=2026-12-01)/),
    );
    first.unmount();
    search = new URLSearchParams('action=mfa');
    calls = server({ state: 'NEVER_CHECKED', checkedAt: null, checkedRecords: 0, brokenAtSeq: null });
    renderAs(auditor(), <AuditLog />);
    await screen.findByRole('table');
    expect(calls.map(({ route }) => route)).toContainEqual(
      expect.stringMatching(/audit-logs\?.*action=mfa\./),
    );
    expect(screen.getByTestId('app-audit-more')).toBeInTheDocument();
  });

  it('says when records were written after the last check', async () => {
    server({
      state: 'VERIFIED',
      checkedAt: '2026-12-18T07:00:00.000Z',
      checkedRecords: 40,
      brokenAtSeq: null,
    });
    renderAs(auditor(), <AuditLog />);
    expect(await screen.findByTestId('app-audit-chain-behind')).toHaveTextContent(
      'New records since this check',
    );
  });

  it('reads From and To as days of the browser zone and says so', async () => {
    const zone = vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockReturnValue({
      ...new Intl.DateTimeFormat('en-US', { timeZone: 'UTC' }).resolvedOptions(),
      timeZone: 'Asia/Bishkek',
    });
    try {
      search = new URLSearchParams('from=2026-12-21&to=2026-12-21');
      const calls = server({ state: 'NEVER_CHECKED', checkedAt: null, checkedRecords: 0, brokenAtSeq: null });
      renderAs(auditor(), <AuditLog />);
      await screen.findByRole('table');
      await waitFor(() =>
        expect(calls.map(({ route }) => route)).toContainEqual(
          expect.stringMatching(/audit-logs\?(?=.*from=2026-12-21)(?=.*timeZone=Asia%2FBishkek)/),
        ),
      );
      expect(screen.getAllByText('Days in your time zone: Asia/Bishkek')).toHaveLength(2);
    } finally {
      zone.mockRestore();
    }
  });

  it('holds back a person ID that is not whole and says what is missing', async () => {
    search = new URLSearchParams('actorId=0192f0c1');
    const calls = server({ state: 'NEVER_CHECKED', checkedAt: null, checkedRecords: 0, brokenAtSeq: null });
    renderAs(auditor(), <AuditLog />);
    expect(await screen.findByText('Person ID is not complete')).toBeVisible();
    expect(screen.getAllByText(/paste the full ID, 36 characters/).length).toBeGreaterThan(0);
    // Only the chain badge asks for the newest record; the log itself sends no request that would answer 400.
    expect(calls.some(({ route }) => route.includes('actorId'))).toBe(false);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('clears the area when an exact action is typed', async () => {
    search = new URLSearchParams('group=content&entityId=x');
    server({ state: 'NEVER_CHECKED', checkedAt: null, checkedRecords: 0, brokenAtSeq: null });
    renderAs(auditor(), <AuditLog />);
    const box = await screen.findByPlaceholderText('For example roles.assign');
    fireEvent.change(box, { target: { value: 'roles' } });
    fireEvent.keyDown(box, { key: 'Enter' });
    await waitFor(() => expect(replace).toHaveBeenCalled());
    const url = String(replace.mock.calls.at(-1)?.[0]);
    expect(url).toContain('action=roles');
    expect(url).not.toContain('group=');
  });

  it('has words in both languages for every action and object the API writes, and offers their areas', () => {
    const { actions, entities } = writtenByApi();
    // The code of the API is really read, whatever becomes of the scan.
    expect(actions).toEqual(expect.arrayContaining(['studio.render.remove_file', 'content.series.create']));
    expect(entities).toEqual(expect.arrayContaining(['render_job', 'episode']));
    for (const locale of COMPLETE_LOCALES) {
      const words: object = CATALOGS[locale].staff;
      expect(actions.filter((action) => !(`act_${action.replaceAll('.', '_')}` in words))).toEqual([]);
      expect(entities.filter((type) => !(`entity_${type}` in words))).toEqual([]);
    }
    expect(entities.filter((type) => !(ENTITY_TYPES as readonly string[]).includes(type))).toEqual([]);
    const groups = [...new Set(actions.map(actionGroup))];
    expect(groups.filter((group) => !(ACTION_GROUPS as readonly string[]).includes(group))).toEqual([]);
  });
});
