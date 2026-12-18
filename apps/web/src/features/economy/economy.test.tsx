import type { AdminRewardPolicy, PermissionName } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import en from '@/i18n/messages/en/economy.json';
import ru from '@/i18n/messages/ru/economy.json';
import { isoFromLocal, limitEffect, localFromIso, RewardPolicies, servingRule } from './RewardPolicies';
import { economyText } from './text';

const OWNER = '0192f0c1-0000-7000-8000-0000000000a1';
const OWNER_PERMISSIONS: PermissionName[] = [
  'economy.config.read',
  'economy.config.edit',
  'economy.reward_limit.edit',
  'economy.price.edit',
  'platform.flags.edit',
];

const policy = (change: Partial<AdminRewardPolicy> = {}): AdminRewardPolicy => ({
  id: '0192f0c1-0000-7000-8000-0000000000b1',
  version: 1,
  countryCode: null,
  platform: null,
  isEnabled: true,
  dailyLimit: 15,
  weeklyLimit: null,
  titleDailyLimit: null,
  cooldownSeconds: 30,
  minAccountAgeHours: 0,
  requireVerifiedEmail: false,
  maxRiskScore: 70,
  allowedScopes: ['EPISODE', 'FILM'],
  durationMode: 'PERMANENT',
  durationHours: null,
  fixedEndAt: null,
  effectiveFrom: '2026-12-01T00:00:00.000Z',
  retiredAt: null,
  reasonText: 'Launch rules of brief 6',
  createdBy: { id: OWNER, displayName: 'Aida' },
  createdAt: '2026-12-01T00:00:00.000Z',
  ...change,
});
const policies = (items: AdminRewardPolicy[]) => ({
  resetTimeZone: 'Asia/Bishkek',
  nextResetAt: '2026-12-18T18:00:00.000Z',
  items,
});
const owner = () => person({ roles: ['owner'], permissions: OWNER_PERMISSIONS });
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

/** Values of the placeholders of a message: `{name}`, `{n, plural, ...}`; `#` is not one. */
const placeholders = (message: string) =>
  [...message.matchAll(/\{(\w+)(?=[,}])/g)].map(([, name]) => name).sort();

describe('economy messages', () => {
  it('has every English message in Russian, with the same values', () => {
    expect(Object.keys(ru).sort()).toEqual(Object.keys(en).sort());
    const english = en as Record<string, string>;
    for (const [key, message] of Object.entries(ru as Record<string, string>)) {
      expect([key, placeholders(message)]).toEqual([key, placeholders(english[key]!)]);
    }
  });

  it('formats every message in both languages to a text', () => {
    for (const locale of ['en-US', 'ru']) {
      const e = economyText(locale);
      for (const [key, message] of Object.entries(en as Record<string, string>)) {
        const values = Object.fromEntries(placeholders(message).map((name) => [name, 2]));
        // Not empty: a key such as `valueOf` once found the method of every object instead of its message.
        expect([key, e(key as keyof typeof en, values).length > 0]).toEqual([key, true]);
      }
    }
  });
});

describe('limitEffect', () => {
  const e = economyText('en-US');
  it('says what a lower, higher and zero limit does today', () => {
    expect(limitEffect(e, 15, 12, 'Asia/Bishkek')).toBe(
      'Now 15. New limit 12. Whoever already used 12 waits until midnight in Bishkek.',
    );
    expect(limitEffect(e, 12, 15, 'Asia/Bishkek')).toBe('Now 12. New limit 15: everyone gets 3 more today.');
    expect(limitEffect(e, 15, 0, 'America/New_York')).toContain('nobody can unlock with an ad');
    expect(limitEffect(e, 15, 0, 'America/New_York')).toContain('New York');
    expect(limitEffect(e, 15, 15, 'Asia/Bishkek')).toBeNull();
  });

  it('speaks Russian', () => {
    expect(limitEffect(economyText('ru'), 15, 12, 'Asia/Bishkek')).toBe(
      'Сейчас 15. Новый лимит 12. Кто уже использовал 12, ждёт полуночи по местному времени (Bishkek).',
    );
  });
});

describe('RewardPolicies', () => {
  it('lowers 15 to 12 with the effect shown first, and repeats the save after the fresh confirmation', async () => {
    let live = policy();
    let confirmed = false;
    const calls = stubApi(({ route, body }) => {
      if (route.startsWith('GET') && route.includes('/admin/reward-policies')) return json(policies([live]));
      if (route.endsWith('/auth/reauth')) {
        confirmed = true;
        return json({ validUntil: '2026-12-18T10:00:00.000Z' });
      }
      if (route.startsWith('POST') && route.endsWith('/admin/reward-policies')) {
        if (!confirmed) return apiError('REAUTH_REQUIRED', 401);
        live = policy({ ...(body as object), id: '0192f0c1-0000-7000-8000-0000000000b2', version: 2 });
        return json(live);
      }
      return apiError('NOT_FOUND', 404);
    });
    renderAs(owner(), <RewardPolicies />);

    expect(await screen.findByTestId('app-daily-limit')).toHaveTextContent('15 ads a day');
    expect(screen.getByTestId('app-reward-policies')).toHaveTextContent(
      'A new day starts at midnight in Bishkek (Asia/Bishkek).',
    );
    expect(screen.queryByRole('button', { name: /Retire/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit Default: every country and platform' }));
    const dialog = await screen.findByTestId('app-reward-policy-dialog');
    expect(within(dialog).queryByTestId('app-limit-effect')).toBeNull();
    type('Ads a day per account', '12');
    expect(within(dialog).getByTestId('app-limit-effect')).toHaveTextContent(
      'Now 15. New limit 12. Whoever already used 12 waits until midnight in Bishkek.',
    );

    fireEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    expect(within(dialog).getByText('Write at least 10 characters.')).toBeInTheDocument();
    expect(calls.filter(({ route }) => route.startsWith('POST'))).toHaveLength(0);
    type('Explain why', 'Fewer ads in the launch week');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));

    await screen.findByRole('dialog', { name: "Confirm it's you" });
    type('Password', 'a test password');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    await waitFor(() => expect(screen.getByTestId('app-daily-limit')).toHaveTextContent('12 ads a day'));
    const saves = calls.filter(
      ({ route }) => route.startsWith('POST') && route.endsWith('/admin/reward-policies'),
    );
    expect(saves).toHaveLength(2);
    expect(saves[1]!.body).toEqual(saves[0]!.body);
    expect(saves[0]!.body).toMatchObject({
      countryCode: null,
      platform: null,
      dailyLimit: 12,
      reasonText: 'Fewer ads in the launch week',
    });
    expect(screen.queryByTestId('app-reward-policy-dialog')).toBeNull();
  });

  it('shows finance the rules without a single control that changes them', async () => {
    stubApi(({ route }) =>
      route.includes('/admin/reward-policies')
        ? json(
            policies([
              policy(),
              policy({ id: '0192f0c1-0000-7000-8000-0000000000b3', countryCode: 'KG', dailyLimit: 10 }),
            ]),
          )
        : apiError('NOT_FOUND', 404),
    );
    renderAs(person({ roles: ['finance'], permissions: ['economy.config.read'] }), <RewardPolicies />);
    expect(await screen.findAllByTestId('app-reward-policy')).toHaveLength(2);
    expect(screen.getByText('KG, every platform')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Edit|Retire|Add a rule/ })).toBeNull();
  });

  it('draws the error of the list with a way to try again', async () => {
    stubApi(() => apiError('INTERNAL_ERROR', 500));
    renderAs(owner(), <RewardPolicies />);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('the rule that a new rule replaces', () => {
  const rules = [
    policy(),
    policy({ id: '0192f0c1-0000-7000-8000-0000000000b4', countryCode: 'KG', dailyLimit: 10 }),
    policy({ id: '0192f0c1-0000-7000-8000-0000000000b5', platform: 'WEB', dailyLimit: 5 }),
  ];
  it('is the most exact live rule: country and platform, country, platform, then the default', () => {
    expect(servingRule(rules, 'KG', 'ANDROID')?.dailyLimit).toBe(10);
    expect(servingRule(rules, 'KZ', 'WEB')?.dailyLimit).toBe(5);
    expect(servingRule(rules, 'KG', 'WEB')?.dailyLimit).toBe(10);
    expect(servingRule(rules, null, 'IOS')?.dailyLimit).toBe(15);
  });

  it('is what the effect before saving compares with', async () => {
    stubApi(({ route }) =>
      route.includes('/admin/reward-policies') ? json(policies(rules)) : apiError('NOT_FOUND', 404),
    );
    renderAs(owner(), <RewardPolicies />);
    fireEvent.click(await screen.findByRole('button', { name: 'Add a rule' }));
    const dialog = await screen.findByTestId('app-reward-policy-dialog');
    type('Country', 'kg');
    fireEvent.click(within(dialog).getByRole('combobox', { name: 'Platform' }));
    fireEvent.click(within(dialog).getByRole('option', { name: 'Android' }));
    type('Ads a day per account', '12');
    expect(within(dialog).getByTestId('app-limit-effect')).toHaveTextContent(
      'Now 10. New limit 12: everyone gets 2 more today.',
    );
    type('Country', '');
    expect(within(dialog).getByTestId('app-limit-effect')).toHaveTextContent('Now 15. New limit 12.');
  });
});

describe('an unlock that stays open until a date', () => {
  it('reads the typed moment in the zone of the browser and writes it back the same way', () => {
    const iso = new Date(2030, 5, 30, 8, 15).toISOString();
    expect(isoFromLocal('2030-06-30T08:15')).toBe(iso);
    expect(isoFromLocal(' 2030-06-30 08:15 ')).toBe(iso);
    expect(localFromIso(iso)).toBe('2030-06-30T08:15');
    // Date.parse would read these as moments of 2001 and of 3 March.
    for (const text of ['2', '2030', '2030-06-30', '2030-02-31T10:00', '2030-06-30T24:10']) {
      expect([text, isoFromLocal(text)]).toEqual([text, null]);
    }
  });

  it('keeps every keystroke, refuses a half typed moment and saves the whole one', async () => {
    const calls = stubApi(({ route, body }) => {
      if (route.startsWith('GET') && route.includes('/admin/reward-policies'))
        return json(policies([policy()]));
      if (route.startsWith('POST')) return json(policy({ ...(body as object), version: 2 }));
      return apiError('NOT_FOUND', 404);
    });
    renderAs(owner(), <RewardPolicies />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Default: every country and platform' }));
    const dialog = await screen.findByTestId('app-reward-policy-dialog');
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Until a date' }));
    const field = within(dialog).getByTestId('app-rule-fixedEndAt');
    fireEvent.change(field, { target: { value: '2' } });
    expect(field).toHaveValue('2');
    type('Explain why', 'Open for the length of the launch week');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    expect(within(dialog).getByText('Enter a date and time like 2026-12-31T23:59.')).toBeInTheDocument();
    fireEvent.change(field, { target: { value: '2001-01-31T19:00' } });
    expect(within(dialog).getByText('Pick a moment that is still ahead.')).toBeInTheDocument();
    fireEvent.change(field, { target: { value: '2030-06-30T08:15' } });
    expect(field).toHaveValue('2030-06-30T08:15');
    expect(calls.filter(({ route }) => route.startsWith('POST'))).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));
    await waitFor(() => expect(calls.filter(({ route }) => route.startsWith('POST'))).toHaveLength(1));
    expect(calls.find(({ route }) => route.startsWith('POST'))!.body).toMatchObject({
      durationMode: 'FIXED_END',
      durationHours: null,
      fixedEndAt: new Date(2030, 5, 30, 8, 15).toISOString(),
    });
  });

  it('shows the end of a saved rule in the zone of the browser, ready to edit', async () => {
    const end = new Date(2030, 0, 15, 21, 45).toISOString();
    stubApi(({ route }) =>
      route.includes('/admin/reward-policies')
        ? json(policies([policy({ durationMode: 'FIXED_END', fixedEndAt: end })]))
        : apiError('NOT_FOUND', 404),
    );
    renderAs(owner(), <RewardPolicies />);
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Default: every country and platform' }));
    const dialog = await screen.findByTestId('app-reward-policy-dialog');
    expect(within(dialog).getByTestId('app-rule-fixedEndAt')).toHaveValue('2030-01-15T21:45');
  });
});
