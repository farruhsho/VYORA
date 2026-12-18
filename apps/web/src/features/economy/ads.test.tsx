import type { AdminAdConfig, AdminAdProvider, AdminRewardPolicy, PermissionName } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { AdsScreen } from './AdsScreen';

const OWNER = '0192f0c1-0000-7000-8000-0000000000a1';
const PROVIDER = '0192f0c1-0000-7000-8000-0000000000b9';
const PERMISSIONS: PermissionName[] = ['platform.ads.edit', 'economy.config.read'];

const provider = (change: Partial<AdminAdProvider> = {}): AdminAdProvider => ({
  id: PROVIDER,
  platform: 'WEB',
  network: 'APPLIXIR_WEB',
  status: 'AWAITING_CONFIGURATION',
  verificationMethod: 'NONE',
  proofLevel: 'CLIENT_ATTESTED',
  contentUnlockApproved: false,
  clientAttestedAllowed: false,
  clientAttestedAllowedAt: null,
  policyCheckedAt: null,
  policySourceUrl: null,
  policyNotes: null,
  priority: 10,
  config: {},
  lastCheckedAt: null,
  lastError: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
  ...change,
});
const config = (providers: AdminAdProvider[]): AdminAdConfig => ({
  providers,
  placements: [],
  rules: [],
  consent: [],
});
const rule = (change: Partial<AdminRewardPolicy>): AdminRewardPolicy => ({
  id: '0192f0c1-0000-7000-8000-0000000000c9',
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

const answer =
  (providers: AdminAdProvider[], rules: AdminRewardPolicy[] | null) =>
  ({ route }: { route: string }) => {
    if (route === 'GET /api/v1/admin/ads/config') return json(config(providers));
    if (route.startsWith('GET /api/v1/admin/settings')) return json({ items: [] });
    if (route.startsWith('GET /api/v1/admin/reward-policies') && rules) {
      return json({ resetTimeZone: 'Asia/Bishkek', nextResetAt: '2026-12-18T18:00:00.000Z', items: rules });
    }
    if (route.startsWith('PATCH')) return json(providers[0]);
    return apiError('NOT_FOUND', 404);
  };

const openProvider = async () => {
  const row = await screen.findByTestId('app-ad-provider');
  expect(row).toHaveTextContent('AppLixir (web)');
  fireEvent.click(within(row).getByRole('button', { name: /Edit/ }));
  return screen.findByRole('dialog');
};

describe('AdsScreen, a network without a server proof', () => {
  it('names the daily limit of its platform in the BR-521 warning', async () => {
    stubApi(
      answer(
        [provider()],
        [rule({}), rule({ id: '0192f0c1-0000-7000-8000-0000000000ca', platform: 'WEB', dailyLimit: 8 })],
      ),
    );
    renderAs(person({ roles: ['owner'], permissions: PERMISSIONS }), <AdsScreen environment="DEV" />);
    const dialog = await openProvider();
    await waitFor(() =>
      expect(dialog).toHaveTextContent(
        'Views of this network can be forged. Every forged view gives an episode away. The limit of 8 a day still holds.',
      ),
    );
  });

  it('keeps the state of a network awaiting its keys when only its policy changes, and offers no test mode in production', async () => {
    const calls = stubApi(answer([provider()], null));
    renderAs(
      person({ roles: ['owner'], permissions: ['platform.ads.edit'] }),
      <AdsScreen environment="PRODUCTION" />,
    );
    const dialog = await openProvider();
    expect(dialog).toHaveTextContent('The daily limit still holds.');
    // Without the right to read the rules the page does not ask for them.
    expect(calls.some(({ route }) => route.includes('/reward-policies'))).toBe(false);
    const state = within(dialog).getByRole('combobox', { name: 'Status' });
    expect(state).toHaveValue('Keep: Awaiting configuration');
    fireEvent.click(state);
    expect(
      within(dialog)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Keep: Awaiting configuration', 'Connected', 'Off']);
    fireEvent.click(within(dialog).getByRole('option', { name: 'Keep: Awaiting configuration' }));
    fireEvent.change(within(dialog).getByLabelText('Policy notes'), {
      target: { value: 'Checked on 17 December' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.filter(({ route }) => route.startsWith('PATCH'))).toHaveLength(1));
    const body = calls.find(({ route }) => route.startsWith('PATCH'))!.body as Record<string, unknown>;
    expect(body).not.toHaveProperty('status');
    expect(body).toMatchObject({ policyNotes: 'Checked on 17 December', priority: 10 });
  });

  it('refuses an emptied priority instead of trying the network first', async () => {
    const calls = stubApi(answer([provider()], null));
    renderAs(
      person({ roles: ['owner'], permissions: ['platform.ads.edit'] }),
      <AdsScreen environment="DEV" />,
    );
    const dialog = await openProvider();
    fireEvent.change(within(dialog).getByLabelText('Priority'), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByText('A whole number from 0 to 1,000.')).toBeInTheDocument();
    expect(calls.filter(({ route }) => route.startsWith('PATCH'))).toHaveLength(0);
  });
});
