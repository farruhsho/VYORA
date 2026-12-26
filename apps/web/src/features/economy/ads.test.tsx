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
  network: 'YANDEX_WEB',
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
const config = (providers: AdminAdProvider[], change: Partial<AdminAdConfig> = {}): AdminAdConfig => ({
  providers,
  placements: [],
  rules: [],
  consent: [],
  ...change,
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

/** Networks, placements, caps and settings wait behind one press (SIMPLE_UI). */
const openDetails = () => fireEvent.click(screen.getByText(/^Details/));

const openProvider = async () => {
  openDetails();
  const row = await screen.findByTestId('app-ad-provider');
  expect(row).toHaveTextContent('Yandex Ads (web)');
  fireEvent.click(within(row).getByRole('button', { name: /Edit/ }));
  return screen.findByRole('dialog');
};

describe('AdsScreen, simple by default', () => {
  it('keeps the daily limit and the stop switches in sight and the rest behind one press', async () => {
    stubApi(({ route }) => {
      if (route === 'GET /api/v1/admin/flags') {
        const flag = {
          description: '',
          enabled: true,
          isKillSwitch: true,
          rules: { platforms: null, countries: null, percentage: null },
          updatedBy: null,
          updatedAt: null,
        };
        return json({
          items: [
            { ...flag, key: 'ads' },
            { ...flag, key: 'rewarded_unlocks' },
          ],
        });
      }
      return answer([provider()], [rule({ dailyLimit: 10 })])({ route });
    });
    renderAs(
      person({ roles: ['owner'], permissions: [...PERMISSIONS, 'platform.flags.edit'] }),
      <AdsScreen environment="DEV" />,
    );
    expect(await screen.findByTestId('app-google-ads')).toBeVisible();
    expect(await screen.findByTestId('app-ads-daily-limit')).toHaveTextContent(
      '10 episodes a day per person',
    );
    expect(await screen.findAllByRole('switch')).toHaveLength(2);
    expect(screen.getByText('Stopping takes effect everywhere within 30 seconds.')).toBeVisible();
    const network = await screen.findByTestId('app-ad-provider');
    expect(network).not.toBeVisible();
    openDetails();
    expect(network).toBeVisible();
    for (const id of ['ad-placements', 'ad-rules', 'ad-consent']) {
      expect(screen.getByTestId(`app-section-${id}`)).toBeVisible();
    }
    expect(await screen.findByTestId('app-ad-settings')).toBeVisible();
  });
});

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

describe('AdsScreen, what the owner can really change', () => {
  const admob = provider({
    id: '0192f0c1-0000-7000-8000-0000000000ba',
    platform: 'ANDROID',
    network: 'ADMOB',
    verificationMethod: 'SIGNED_CALLBACK',
    proofLevel: 'SERVER_VERIFIED',
    config: { other: 'kept' },
  });

  it('sends the App ID of AdMob with the network, so it can go live', async () => {
    const calls = stubApi(({ route }) => {
      if (route === 'GET /api/v1/admin/ads/config') return json(config([admob]));
      if (route.startsWith('GET /api/v1/admin/settings')) return json({ items: [] });
      if (route.startsWith('PATCH')) return json(admob);
      return apiError('NOT_FOUND', 404);
    });
    renderAs(
      person({ roles: ['owner'], permissions: ['platform.ads.edit'] }),
      <AdsScreen environment="DEV" />,
    );
    openDetails();
    const row = await screen.findByTestId('app-ad-provider');
    fireEvent.click(within(row).getByRole('button', { name: /Edit/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('App ID'), {
      target: { value: ' ca-app-pub-1234567890123456~1234567890 ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.filter(({ route }) => route.startsWith('PATCH'))).toHaveLength(1));
    const body = calls.find(({ route }) => route.startsWith('PATCH'))!.body as Record<string, unknown>;
    expect(body.config).toEqual({ other: 'kept', appId: 'ca-app-pub-1234567890123456~1234567890' });
  });

  it('marks a network this build cannot serve, lists only the rules the server reads, and shows the daily limit', async () => {
    stubApi(({ route }) => {
      if (route === 'GET /api/v1/admin/ads/config') {
        return json(
          config(
            [
              provider({
                network: 'APPLIXIR_WEB',
                verificationMethod: 'SIGNED_CALLBACK',
                proofLevel: 'SERVER_VERIFIED',
              }),
            ],
            {
              rules: [
                { format: 'REWARDED', countryCode: null, ruleType: 'USER_DAILY', value: 15 },
                { format: 'REWARDED', countryCode: null, ruleType: 'DEVICE_DAILY', value: 40 },
                { format: 'INTERSTITIAL', countryCode: null, ruleType: 'DEVICE_DAILY', value: 5 },
              ],
            },
          ),
        );
      }
      if (route.startsWith('GET /api/v1/admin/settings')) return json({ items: [] });
      if (route.startsWith('GET /api/v1/admin/reward-policies')) {
        return json({
          resetTimeZone: 'Asia/Bishkek',
          nextResetAt: '2026-12-18T18:00:00.000Z',
          items: [rule({ dailyLimit: 10 })],
        });
      }
      return apiError('NOT_FOUND', 404);
    });
    renderAs(person({ roles: ['owner'], permissions: PERMISSIONS }), <AdsScreen environment="DEV" />);
    openDetails();
    const row = await screen.findByTestId('app-ad-provider');
    expect(row).toHaveTextContent('Not connected in this build');
    expect(within(row).queryByRole('button', { name: /Edit/ })).toBeNull();
    expect(screen.getAllByTestId('app-ad-rule').map((item) => item.textContent)).toEqual([
      expect.stringContaining('Rewarded ads per day per device'),
    ]);
    expect(await screen.findByTestId('app-ads-daily-limit')).toHaveTextContent(
      '10 episodes a day per person',
    );
    // Without the right to change flags the stop switches are not offered at all.
    expect(screen.queryByTestId('app-section-ads-stop')).toBeNull();
  });

  it('says the daily limit is off when the reward policy is switched off', async () => {
    stubApi(({ route }) => {
      if (route === 'GET /api/v1/admin/ads/config') return json(config([admob]));
      if (route.startsWith('GET /api/v1/admin/settings')) return json({ items: [] });
      if (route.startsWith('GET /api/v1/admin/reward-policies')) {
        return json({
          resetTimeZone: 'Asia/Bishkek',
          nextResetAt: '2026-12-18T18:00:00.000Z',
          items: [rule({ dailyLimit: 10, isEnabled: false })],
        });
      }
      return apiError('NOT_FOUND', 404);
    });
    renderAs(person({ roles: ['owner'], permissions: PERMISSIONS }), <AdsScreen environment="DEV" />);
    const limit = await screen.findByTestId('app-ads-daily-limit');
    expect(limit).toHaveTextContent('Off');
    expect(limit).not.toHaveTextContent('10 episodes');
  });

  it('creates a new ad rule only for rewarded ads', async () => {
    const calls = stubApi(({ route }) => {
      if (route === 'GET /api/v1/admin/ads/config') return json(config([admob]));
      if (route.startsWith('GET /api/v1/admin/settings')) return json({ items: [] });
      if (route.startsWith('PUT') || route.startsWith('PATCH') || route.startsWith('POST'))
        return json({ items: [] });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(person({ roles: ['owner'], permissions: PERMISSIONS }), <AdsScreen environment="DEV" />);
    openDetails();
    fireEvent.click(await screen.findByRole('button', { name: 'Add country rule' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText('Ad format')).toHaveAttribute('readonly');
    fireEvent.change(within(dialog).getByLabelText('Country'), { target: { value: 'kg' } });
    fireEvent.change(within(dialog).getByLabelText('Value'), { target: { value: '5' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.filter(({ route }) => !route.startsWith('GET'))).toHaveLength(1));
    const body = calls.find(({ route }) => !route.startsWith('GET'))!.body as { set: { format: string }[] };
    expect(body.set[0]!.format).toBe('REWARDED');
  });

  it('adds a placement switched off', async () => {
    const calls = stubApi(({ route, body }) => {
      if (route === 'GET /api/v1/admin/ads/config') return json(config([admob]));
      if (route.startsWith('GET /api/v1/admin/settings')) return json({ items: [] });
      if (route === 'POST /api/v1/admin/ads/placements') {
        return json(
          {
            id: '0192f0c1-0000-7000-8000-0000000000bb',
            updatedAt: '2026-12-01T00:00:00.000Z',
            ...(body as object),
          },
          201,
        );
      }
      return apiError('NOT_FOUND', 404);
    });
    renderAs(
      person({ roles: ['owner'], permissions: ['platform.ads.edit'] }),
      <AdsScreen environment="DEV" />,
    );
    openDetails();
    fireEvent.click(await screen.findByRole('button', { name: 'Add placement' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Ad unit ID'), {
      target: { value: 'ca-app-pub-1234567890123456/1234567890' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.filter(({ route }) => route.startsWith('POST'))).toHaveLength(1));
    expect(calls.find(({ route }) => route.startsWith('POST'))!.body).toEqual({
      key: 'episode_unlock',
      format: 'REWARDED',
      platform: 'ANDROID',
      network: 'ADMOB',
      adUnitId: 'ca-app-pub-1234567890123456/1234567890',
      isTestUnit: false,
      enabled: false,
      rewardAmount: null,
    });
  });

  it('stops a placement with one confirmation and nothing to type', async () => {
    const placement = {
      id: '0192f0c1-0000-7000-8000-0000000000d9',
      key: 'episode_unlock',
      format: 'REWARDED',
      platform: 'ANDROID',
      network: 'ADMOB',
      adUnitId: 'ca-app-pub-1234567890123456/1234567890',
      isTestUnit: false,
      enabled: true,
      rewardAmount: null,
      updatedAt: '2026-12-01T00:00:00.000Z',
    } as const;
    const calls = stubApi(({ route }) => {
      if (route === 'GET /api/v1/admin/ads/config')
        return json(config([provider()], { placements: [placement] }));
      if (route.startsWith('PATCH')) return json({ ...placement, enabled: false });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(
      person({ roles: ['owner'], permissions: ['platform.ads.edit'] }),
      <AdsScreen environment="DEV" />,
    );
    openDetails();
    fireEvent.click(await screen.findByRole('switch', { name: 'Switch episode_unlock' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop now' }));
    await waitFor(() =>
      expect(calls.filter(({ route }) => route.startsWith('PATCH')).map(({ body }) => body)).toEqual([
        { enabled: false },
      ]),
    );
  });
});
