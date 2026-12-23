import type { AdminFlag, AdminSetting, PermissionName } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, json, stubApi } from '../../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { RewardPolicies } from '@/features/economy/RewardPolicies';
import { FlagList } from './Flags';
import { SettingsList } from './SettingsList';

const OWNER = '0192f0c1-0000-7000-8000-0000000000a1';
const PERMISSIONS: PermissionName[] = ['platform.settings.edit', 'economy.price.edit', 'platform.flags.edit'];
const owner = () => person({ roles: ['owner'], permissions: PERMISSIONS });
const type = (label: string, value: string, scope: HTMLElement = document.body) =>
  fireEvent.change(within(scope).getByLabelText(label), { target: { value } });
const press = (name: string, scope: HTMLElement = document.body) =>
  fireEvent.click(within(scope).getByRole('button', { name }));

const setting = (change: Partial<AdminSetting> = {}): AdminSetting => ({
  key: 'access.episode_price_default_coins',
  value: 40,
  defaultValue: 40,
  version: 3,
  description: 'Default coin price of an episode',
  refs: 'BR-109',
  needsFounderApproval: false,
  managedBy: null,
  canEdit: true,
  updatedBy: { id: OWNER, displayName: 'Aida' },
  updatedAt: '2026-12-17T09:00:00.000Z',
  ...change,
});
const managed = setting({
  key: 'economy.coin_packs',
  // The default of the contract: the live packs are rows of `products`.
  value: [{ coins: 100, usdMinor: 99, firstPurchaseOnly: false }],
  defaultValue: [{ coins: 100, usdMinor: 99, firstPurchaseOnly: false }],
  version: 0,
  description: 'Coin packs',
  managedBy: 'products',
  updatedBy: null,
  updatedAt: null,
});
const outcome = (value: unknown, applied: boolean, affected: { entity: 'SERIES'; count: number }[] = []) => ({
  outcome: 'EXECUTED',
  result: { applied, settings: [setting({ value })], affected },
});
const listOnly = (prefix: string) => (key: string) => key.startsWith(prefix);

describe('SettingsList', () => {
  it('previews the effect with the server, then saves one new version', async () => {
    const calls = stubApi(({ route, body }) => {
      if (route.startsWith('GET') && route.includes('/admin/settings'))
        return json({ items: [setting(), managed] });
      if (route.startsWith('PATCH')) {
        const { dryRun } = body as { dryRun: boolean };
        return json(outcome(50, !dryRun, dryRun ? [{ entity: 'SERIES', count: 4 }] : []));
      }
      return apiError('NOT_FOUND', 404);
    });
    renderAs(owner(), <SettingsList title="Prices" include={listOnly('')} />);
    const row = (await screen.findAllByTestId('app-setting'))[0]!;
    expect(row).toHaveTextContent('Episode price, coins');
    expect(row).toHaveTextContent('Version 3, Aida');
    const packs = screen.getAllByTestId('app-setting')[1]!;
    expect(packs).toHaveTextContent('Changed with the coin packs.');
    expect(packs).not.toHaveTextContent('usdMinor');
    expect(within(packs).queryByRole('button', { name: /Edit/ })).toBeNull();

    press('Edit Episode price, coins', row);
    const dialog = await screen.findByTestId('app-edit-setting');
    type('New value', '9000', dialog);
    press('Preview the effect', dialog);
    expect(within(dialog).getByText('A whole number from 1 to 5,000.')).toBeInTheDocument();
    expect(calls.filter(({ route }) => route.startsWith('PATCH'))).toHaveLength(0);

    type('New value', '50', dialog);
    press('Preview the effect', dialog);
    const preview = await within(dialog).findByTestId('app-setting-preview');
    expect(preview).toHaveTextContent('Now: 40 → new: 50');
    expect(preview).toHaveTextContent('4 series use the old value.');
    expect(preview).toHaveTextContent('Saving creates version 4.');
    press('Save new version', dialog);
    expect(await screen.findByText('Saved: Episode price, coins')).toBeInTheDocument();

    const patches = calls.filter(({ route }) => route.startsWith('PATCH')).map(({ body }) => body);
    expect(patches).toEqual([
      {
        changes: [{ key: 'access.episode_price_default_coins', value: 50, expectedVersion: 3 }],
        dryRun: true,
      },
      {
        changes: [{ key: 'access.episode_price_default_coins', value: 50, expectedVersion: 3 }],
        dryRun: false,
      },
    ]);
  });

  it('shows both values when another owner saved first, and checks mine against their version', async () => {
    let current = setting();
    const calls = stubApi(({ route, body }) => {
      if (route.startsWith('GET')) return json({ items: [current] });
      const { changes } = body as { changes: { expectedVersion: number }[] };
      if (changes[0]!.expectedVersion === 3) {
        current = setting({ value: 45, version: 4, updatedBy: { id: OWNER, displayName: 'Bakyt' } });
        return apiError('VERSION_CONFLICT', 409, { details: { currentVersion: 4 } });
      }
      return json(outcome(50, false));
    });
    renderAs(owner(), <SettingsList title="Prices" include={listOnly('access.')} />);
    press('Edit Episode price, coins', await screen.findByTestId('app-setting'));
    const dialog = await screen.findByTestId('app-edit-setting');
    type('New value', '50', dialog);
    press('Preview the effect', dialog);
    expect(await within(dialog).findByTestId('app-setting-conflict')).toHaveTextContent(
      'Bakyt saved version 4: 45. Yours: 50.',
    );
    press('Check mine against theirs', dialog);
    press('Preview the effect', dialog);
    await within(dialog).findByTestId('app-setting-preview');
    expect(calls.filter(({ route }) => route.startsWith('PATCH')).map(({ body }) => body)).toMatchObject([
      { changes: [{ value: 50, expectedVersion: 3 }] },
      { changes: [{ value: 50, expectedVersion: 4 }] },
    ]);
  });

  it('gives a nullable value its own labelled field, and refreshes what the setting feeds', async () => {
    let zone: string | null = null;
    const policyReads: string[] = [];
    const calls = stubApi(({ route, body }) => {
      if (route.includes('/admin/reward-policies')) {
        policyReads.push(zone ?? 'UTC');
        return json({ resetTimeZone: zone ?? 'UTC', nextResetAt: '2026-12-19T00:00:00.000Z', items: [] });
      }
      if (route.startsWith('GET')) {
        return json({
          items: [
            setting({ key: 'rewards.unlock.reset_time_zone', value: zone, defaultValue: null, version: 1 }),
          ],
        });
      }
      const { dryRun, changes } = body as { dryRun: boolean; changes: { value: string }[] };
      if (!dryRun) zone = changes[0]!.value;
      return json({
        outcome: 'EXECUTED',
        result: {
          applied: !dryRun,
          settings: [
            setting({ key: 'rewards.unlock.reset_time_zone', value: changes[0]!.value, version: 2 }),
          ],
          affected: [],
        },
      });
    });
    renderAs(
      person({ roles: ['owner'], permissions: ['economy.config.read', 'economy.config.edit'] }),
      <>
        <RewardPolicies />
        <SettingsList title="Rewards" include={listOnly('rewards.')} />
      </>,
    );
    expect(await screen.findByText(/A new day starts at midnight UTC\./)).toBeInTheDocument();
    press('Edit Reset zone of the ad limit', await screen.findByTestId('app-setting'));
    const dialog = await screen.findByTestId('app-edit-setting');
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'New value' }));
    type('Value of New value', 'Asia/Bishkek', dialog);
    press('Preview the effect', dialog);
    await within(dialog).findByTestId('app-setting-preview');
    press('Save new version', dialog);
    expect(
      await screen.findByText(/A new day starts at midnight in Bishkek \(Asia\/Bishkek\)\./),
    ).toBeInTheDocument();
    expect(policyReads).toEqual(['UTC', 'Asia/Bishkek']);
    expect(calls.filter(({ route }) => route.startsWith('PATCH')).map(({ body }) => body)).toMatchObject([
      { changes: [{ key: 'rewards.unlock.reset_time_zone', value: 'Asia/Bishkek' }], dryRun: true },
      { changes: [{ key: 'rewards.unlock.reset_time_zone', value: 'Asia/Bishkek' }], dryRun: false },
    ]);
  });

  it('shows a seeded first version in the history instead of saying there are none', async () => {
    stubApi(({ route }) => {
      if (route.includes('/versions')) return json({ items: [], nextCursor: null });
      if (route.startsWith('GET') && route.includes('/admin/settings'))
        return json({ items: [setting({ version: 1, updatedBy: null })] });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(owner(), <SettingsList title="Prices" include={listOnly('access.')} />);
    const row = (await screen.findAllByTestId('app-setting'))[0]!;
    press('History of Episode price, coins', row);
    const first = await screen.findByTestId('app-setting-version-initial');
    expect(first).toHaveTextContent('Version 1');
    expect(first).toHaveTextContent('40');
    expect(first).toHaveTextContent('System');
    expect(screen.queryByText('No versions yet')).toBeNull();
  });

  it('says so when the role reads none of the keys', async () => {
    stubApi(() => json({ items: [] }));
    renderAs(owner(), <SettingsList title="Prices" include={listOnly('access.')} />);
    expect(await screen.findByText('Nothing here for your role')).toBeInTheDocument();
  });
});

describe('SettingsList, a long list', () => {
  it('puts the rows under subheadings and filters them by name', async () => {
    stubApi(({ route }) =>
      route.includes('/admin/settings')
        ? json({
            items: [
              setting({ key: 'platform.time_zone', value: 'Asia/Bishkek', description: 'Time zone' }),
              setting({ key: 'guest.session_ttl_days', value: 30, description: 'Guest session' }),
            ],
          })
        : apiError('NOT_FOUND', 404),
    );
    renderAs(
      owner(),
      <SettingsList
        title="General"
        include={listOnly('')}
        searchable
        groups={[{ id: 'platform', title: 'Platform', match: listOnly('platform.') }]}
      />,
    );
    const groups = await screen.findAllByTestId('app-setting-group');
    expect(groups.map((group) => within(group).getByRole('heading').textContent)).toEqual([
      'Platform',
      'Other',
    ]);
    type('Find a setting', 'guest');
    expect(screen.getAllByTestId('app-setting').map((row) => row.dataset.key)).toEqual([
      'guest.session_ttl_days',
    ]);
    type('Find a setting', 'nothing like it');
    expect(screen.getByText('No setting matches')).toBeInTheDocument();
  });
});

const flag = (change: Partial<AdminFlag> = {}): AdminFlag => ({
  key: 'rewarded_unlocks',
  description: 'Unlocking with a rewarded ad',
  enabled: true,
  isKillSwitch: true,
  rules: { platforms: null, countries: null, percentage: null },
  updatedBy: null,
  updatedAt: null,
  ...change,
});

describe('FlagList', () => {
  it('stops a kill switch only with a reason and its key typed out', async () => {
    let live = flag();
    const calls = stubApi(({ route, body }) => {
      if (route.startsWith('GET'))
        return json({ items: [live, flag({ key: 'comments', isKillSwitch: false })] });
      live = flag({
        enabled: (body as { enabled: boolean }).enabled,
        updatedBy: { id: OWNER, displayName: 'Aida' },
        updatedAt: '2026-12-18T09:00:00.000Z',
      });
      return json({ outcome: 'EXECUTED', result: live });
    });
    renderAs(owner(), <FlagList killSwitches />);
    const row = await screen.findByTestId('app-flag');
    expect(row).toHaveTextContent('Unlocking with a rewarded ad');
    expect(row).toHaveTextContent('Running');
    expect(screen.queryByText('Comments')).toBeNull();

    fireEvent.click(within(row).getByRole('switch', { name: 'Switch Unlocking with a rewarded ad' }));
    const dialog = await screen.findByTestId('app-flag-change');
    expect(dialog).toHaveTextContent('within 30 seconds, without a restart');
    const stop = within(dialog).getByRole('button', { name: 'Stop now' });
    const reason = within(dialog).getByRole('combobox', { name: 'Reason' });
    fireEvent.keyDown(reason, { key: 'ArrowDown' });
    fireEvent.keyDown(reason, { key: 'Enter' });
    type('Explain why', 'Fraud ring on rewarded ads', dialog);
    expect(stop).toBeDisabled();
    type('Type rewarded_unlocks to confirm', 'rewarded_unlocks', dialog);
    expect(stop).toBeEnabled();
    fireEvent.click(stop);

    await waitFor(() => expect(screen.getByTestId('app-flag')).toHaveTextContent('Stopped'));
    expect(
      calls.filter(({ route }) => route.startsWith('PATCH')).map(({ route, body }) => [route, body]),
    ).toEqual([
      [
        'PATCH /api/v1/admin/flags/rewarded_unlocks',
        { enabled: false, reasonCode: 'SUPPORT_COMPENSATION', reasonText: 'Fraud ring on rewarded ads' },
      ],
    ]);
  });

  it('lets the owner stop AI generation, which the server obeys', async () => {
    stubApi(() => json({ items: [flag({ key: 'ai_generation', description: 'New AI generation jobs' })] }));
    renderAs(owner(), <FlagList killSwitches />);
    const row = await screen.findByTestId('app-flag');
    expect(row).not.toHaveTextContent('Has no effect yet');
    expect(within(row).getByRole('switch')).toBeEnabled();
  });

  it('says that a switch the server does not read changes nothing, and does not let it be flipped', async () => {
    stubApi(() => json({ items: [flag({ key: 'comments', description: 'Comments of viewers' })] }));
    renderAs(owner(), <FlagList killSwitches />);
    const row = await screen.findByTestId('app-flag');
    expect(row).toHaveTextContent('Has no effect yet');
    expect(within(row).getByRole('switch')).toBeDisabled();
  });

  it('leaves the switch read-only without the permission to change flags', async () => {
    stubApi(() => json({ items: [flag()] }));
    renderAs(
      person({ roles: ['owner'], permissions: ['platform.settings.edit'] }),
      <FlagList killSwitches />,
    );
    expect(within(await screen.findByTestId('app-flag')).getByRole('switch')).toBeDisabled();
  });
});
