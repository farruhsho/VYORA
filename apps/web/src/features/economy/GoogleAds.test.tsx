import type {
  AdminAdConfig,
  AdminAdPlacement,
  AdminAdProvider,
  AdminFlag,
  PermissionName,
} from '@platform/contracts';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import type { Environment } from '@/components/shell/StaffShell';
import { GoogleAdsCard } from './GoogleAdsCard';
import { callbackAddress } from './GoogleAdsDialog';
import { checkGoogleAdIds, googleAdsOf } from './GoogleAdsState';

const APP = 'ca-app-pub-1234567890123456~1112223334';
const UNIT = 'ca-app-pub-1234567890123456/5556667778';
const SAMPLE_UNIT = 'ca-app-pub-3940256099942544/5224354917';
const AT = '2026-12-01T00:00:00.000Z';

const admob = (change: Partial<AdminAdProvider> = {}): AdminAdProvider => ({
  id: '0192f0c1-0000-7000-8000-0000000000b1',
  platform: 'ANDROID',
  network: 'ADMOB',
  status: 'AWAITING_CONFIGURATION',
  verificationMethod: 'SIGNED_CALLBACK',
  proofLevel: 'SERVER_VERIFIED',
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
  updatedAt: AT,
  ...change,
});
const placement = (change: Partial<AdminAdPlacement> = {}): AdminAdPlacement => ({
  id: '0192f0c1-0000-7000-8000-0000000000c1',
  key: 'episode_unlock',
  format: 'REWARDED',
  platform: 'ANDROID',
  network: 'ADMOB',
  adUnitId: UNIT,
  isTestUnit: false,
  enabled: false,
  rewardAmount: null,
  updatedAt: AT,
  ...change,
});
const config = (providers: AdminAdProvider[], placements: AdminAdPlacement[] = []): AdminAdConfig => ({
  providers,
  placements,
  rules: [],
  consent: [],
});
const on = admob({ status: 'ACTIVE', contentUnlockApproved: true, config: { appId: APP } });
const flag = (key: AdminFlag['key'], enabled: boolean): AdminFlag => ({
  key,
  description: key,
  isKillSwitch: true,
  enabled,
  rules: { platforms: null, countries: null, percentage: null },
  updatedBy: null,
  updatedAt: null,
});
const source = (lastVerifiedAt: string | null) => ({
  source: 'ADMOB_SSV',
  providerKey: null,
  isConfigured: true,
  lastVerifiedAt,
  last24Hours: { received: 0, signatureFailures: 0, duplicatesIgnored: null, failed: 0 },
  dead: 0,
});

const show = (
  data: AdminAdConfig,
  {
    environment = 'DEV',
    permissions = ['platform.ads.edit'],
    respond = () => undefined,
    locale,
  }: {
    environment?: Environment;
    permissions?: PermissionName[];
    respond?: (call: Call) => Response | undefined;
    locale?: string;
  } = {},
) => {
  const calls = stubApi((call) => respond(call) ?? apiError('NOT_FOUND', 404));
  renderAs(
    person({ roles: ['owner'], permissions }),
    <GoogleAdsCard config={data} environment={environment} />,
    locale,
  );
  return calls;
};
const field = (dialog: HTMLElement, name: string) => within(dialog).getByLabelText(name);
const type = (dialog: HTMLElement, app: string, unit: string) => {
  fireEvent.change(field(dialog, 'App ID'), { target: { value: app } });
  fireEvent.change(field(dialog, 'Ad unit ID'), { target: { value: unit } });
};
/** The dialog at the two numbers. */
const openNumbers = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Connect Google AdMob' }));
  const dialog = screen.getByTestId('app-google-ads-dialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
  return dialog;
};
const changes = (calls: Call[]) => calls.filter(({ route }) => !route.startsWith('GET'));

describe('checkGoogleAdIds', () => {
  it('takes the pair of one account, also with the spaces of a copy', () => {
    expect(checkGoogleAdIds(` ${APP}\n`, `\u200B${UNIT} `)).toEqual({ kind: 'OK', appId: APP, unitId: UNIT });
  });
  it('recognises a pair in the wrong order', () => {
    expect(checkGoogleAdIds(UNIT, APP)).toEqual({ kind: 'SWAPPED' });
  });
  it.each([
    ['', '', { app: 'googleAdsError_APP_EMPTY', unit: 'googleAdsError_UNIT_EMPTY' }],
    [UNIT, UNIT, { app: 'googleAdsError_APP_IS_UNIT' }],
    [APP, APP, { unit: 'googleAdsError_UNIT_IS_APP' }],
    [APP.slice(0, -1), UNIT, { app: 'googleAdsError_APP_FORM' }],
    [APP, 'pub-1234567890123456', { unit: 'googleAdsError_UNIT_FORM' }],
    [APP, SAMPLE_UNIT, { unit: 'googleAdsError_SAMPLE' }],
    ['ca-app-pub-3940256099942544~3347511713', UNIT, { app: 'googleAdsError_SAMPLE' }],
    [APP, 'ca-app-pub-6543210987654321/5556667778', { unit: 'googleAdsError_ACCOUNTS' }],
  ])('refuses %j with %j', (app, unit, errors) => {
    expect(checkGoogleAdIds(app, unit)).toEqual({ kind: 'BAD', ...errors });
  });
});

describe('googleAdsOf', () => {
  const now = { environment: 'PRODUCTION', stopped: false, ruleOff: false, lastProofAt: AT } as const;
  const running = config([on], [placement({ enabled: true })]);
  const say = (data: AdminAdConfig, change: Partial<Parameters<typeof googleAdsOf>[1]> = {}) => {
    const { state, reason } = googleAdsOf(data, { ...now, ...change });
    return `${state} ${reason}`;
  };

  it('works only when all is on and a signed callback of Google arrived', () => {
    expect(say(running)).toBe('LIVE LIVE');
    expect(say(running, { lastProofAt: null })).toBe('TEST NO_PROOF');
    expect(say(running, { lastProofAt: undefined })).toBe('TEST PROOF_UNKNOWN');
    expect(say(config([on], [placement()]))).toBe('TEST UNIT_OFF');
    expect(say(config([{ ...on, contentUnlockApproved: false }], [placement({ enabled: true })]))).toBe(
      'TEST NOT_APPROVED',
    );
    expect(say(config([{ ...on, status: 'SANDBOX' }], [placement({ enabled: true })]))).toBe(
      'TEST NETWORK_OFF',
    );
  });
  it('never works on a stand without a public address, whatever its rows say', () => {
    expect(say(running, { environment: 'DEV' })).toBe('TEST OFFLINE');
  });
  it('says what stopped it', () => {
    expect(say(running, { stopped: true })).toBe('STOPPED STOPPED');
    expect(say(running, { ruleOff: true })).toBe('STOPPED RULE_OFF');
    expect(say(config([{ ...on, status: 'DISABLED' }], [placement()]))).toBe('STOPPED NETWORK_STOPPED');
  });
  it('is not connected with the samples of Google, a test unit or another platform', () => {
    expect(say(config([on], [placement({ adUnitId: SAMPLE_UNIT, enabled: true })]))).toBe('NONE NO_IDS');
    expect(say(config([on], [placement({ isTestUnit: true, enabled: true })]))).toBe('NONE NO_IDS');
    expect(say(config([on], [placement({ platform: 'IOS', enabled: true })]))).toBe('NONE NO_IDS');
    expect(say(config([admob()], [placement()]))).toBe('NONE NO_IDS');
    expect(say(config([]))).toBe('NONE NO_NETWORK');
  });
});

describe('callbackAddress', () => {
  it('is the address of the site itself, and none where Google cannot call', () => {
    expect(callbackAddress({ protocol: 'https:', origin: 'https://dastovia.test' })).toBe(
      'https://dastovia.test/api/v1/ads/ssv/admob',
    );
    expect(callbackAddress({ protocol: 'http:', origin: 'http://192.168.1.5:3000' })).toBeNull();
  });
});

describe('GoogleAdsCard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('gives the ready address for AdMob with a button that copies it, and names all three switches (ru)', async () => {
    vi.stubGlobal('location', { protocol: 'https:', origin: 'https://dastovia.test', href: '' });
    const writeText = vi.fn(() => Promise.resolve());
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    show(config([admob({ config: { appId: APP } })], [placement()]), {
      environment: 'PRODUCTION',
      locale: 'ru',
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Что дальше' }));
    const dialog = screen.getByTestId('app-google-ads-dialog');
    const address = 'https://dastovia.test/api/v1/ads/ssv/admob';
    expect(within(dialog).getByTestId('app-google-ads-callback')).toHaveTextContent(address);
    expect(dialog).toHaveTextContent('«Проверка на стороне сервера»');
    expect(dialog).toHaveTextContent('включите сеть AdMob, подтвердите её правила и включите место показа');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Скопировать адрес' }));
    expect(writeText).toHaveBeenCalledWith(address);
    expect(await screen.findByText('Адрес скопирован')).toBeInTheDocument();
  });

  it('says that nothing is connected and leads through the account to the two numbers, in Russian', () => {
    show(config([admob()]), { locale: 'ru' });
    const card = screen.getByTestId('app-google-ads');
    expect(card).toHaveTextContent('Не подключена');
    expect(card).toHaveTextContent('Сейчас реклама Google не показывается.');
    expect(card).toHaveTextContent('Сайт: сначала свой домен и одобрение Google.');
    fireEvent.click(within(card).getByRole('button', { name: 'Подключить Google AdMob' }));
    const dialog = screen.getByTestId('app-google-ads-dialog');
    expect(dialog).toHaveTextContent('Шаг 1 из 3');
    expect(dialog).toHaveTextContent('Страна: Кыргызстан');
    expect(dialog).toHaveTextContent('Android, название DASTOVIA');
    const link = within(dialog).getByRole('link', { name: /admob\.google\.com/ });
    expect(link).toHaveAttribute('href', 'https://admob.google.com');
    expect(link).toHaveAttribute('target', '_blank');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Далее' }));
    expect(dialog).toHaveTextContent('Шаг 2 из 3');
    expect(within(dialog).getByRole('heading', { name: 'Вставьте два номера' })).toHaveFocus();
  });

  it('saves both numbers through the network and a placement that starts switched off, then says what is missing', async () => {
    const calls = show(config([admob({ config: { other: 'kept' } })]), {
      respond: ({ route, body }) => {
        if (route.startsWith('PATCH /api/v1/admin/ads/providers/')) return json(admob());
        if (route === 'POST /api/v1/admin/ads/placements') return json(placement(body as object), 201);
        return undefined;
      },
    });
    const dialog = openNumbers();
    type(dialog, ` ${APP} `, UNIT);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save the numbers' }));
    expect(
      await within(dialog).findByRole('heading', { name: 'The numbers are saved, no real ads yet' }),
    ).toHaveFocus();
    expect(changes(calls).map(({ route, body }) => [route, body])).toEqual([
      [`PATCH /api/v1/admin/ads/providers/${admob().id}`, { config: { other: 'kept', appId: APP } }],
      [
        'POST /api/v1/admin/ads/placements',
        {
          key: 'episode_unlock',
          format: 'REWARDED',
          platform: 'ANDROID',
          network: 'ADMOB',
          adUnitId: UNIT,
          isTestUnit: false,
          enabled: false,
          rewardAmount: null,
        },
      ],
    ]);
    expect(dialog).toHaveTextContent('Google cannot confirm a view. Test ads stay on: they earn nothing.');
    expect(dialog).toHaveTextContent('put in when the app is built for Google Play, not from this page');
    expect(dialog).toHaveTextContent(
      'On a website Google shows ads only after the site is online under its own domain and Google approved it.',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.queryByTestId('app-google-ads-dialog')).toBeNull();
  });

  it('puts a swapped pair right with one press and sends nothing before that', async () => {
    const calls = show(config([admob()]), {
      respond: ({ route }) => (route.startsWith('GET') ? undefined : json(placement())),
    });
    const dialog = openNumbers();
    type(dialog, UNIT, APP);
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'The two numbers are in each other’s place.',
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save the numbers' }));
    expect(changes(calls)).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Swap them' }));
    expect(field(dialog, 'App ID')).toHaveValue(APP);
    expect(field(dialog, 'App ID')).toHaveFocus();
    expect(field(dialog, 'Ad unit ID')).toHaveValue(UNIT);
    expect(within(dialog).queryByRole('button', { name: 'Swap them' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save the numbers' }));
    await waitFor(() => expect(changes(calls)).toHaveLength(2));
  });

  it('asks before it closes over typed numbers, and a look back at step 1 keeps them', async () => {
    show(config([admob()]));
    const pressEscape = () =>
      fireEvent(
        screen.getByTestId('app-google-ads-dialog'),
        new Event('cancel', { cancelable: true, bubbles: false }),
      );
    let dialog = openNumbers();
    // Nothing typed: nothing to ask about.
    pressEscape();
    expect(screen.queryByTestId('app-google-ads-dialog')).toBeNull();
    dialog = openNumbers();
    type(dialog, APP, '');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Back' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Next' }));
    expect(field(dialog, 'App ID')).toHaveValue(APP);
    pressEscape();
    const question = await screen.findByRole('dialog', { name: 'Close without saving?' });
    fireEvent.click(within(question).getByRole('button', { name: 'Cancel' }));
    expect(field(dialog, 'App ID')).toHaveValue(APP);
    pressEscape();
    fireEvent.click(await screen.findByRole('button', { name: 'Close and do not save' }));
    expect(screen.queryByTestId('app-google-ads-dialog')).toBeNull();
  });

  it('names a wrong number at its field and goes there', async () => {
    const calls = show(config([admob()]));
    const dialog = openNumbers();
    type(dialog, APP, 'my unit');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save the numbers' }));
    expect(field(dialog, 'Ad unit ID')).toHaveAccessibleDescription(
      expect.stringContaining('it looks like ca-app-pub-1234567890123456/1234567890'),
    );
    await waitFor(() => expect(field(dialog, 'Ad unit ID')).toHaveFocus());
    expect(changes(calls)).toHaveLength(0);
  });

  it('leaves a running test unit alone and gives our own unit a row of its own', async () => {
    const calls = show(
      config(
        [admob({ status: 'SANDBOX', config: { appId: APP } })],
        [placement({ adUnitId: SAMPLE_UNIT, isTestUnit: true, enabled: true })],
      ),
      { respond: ({ route }) => (route.startsWith('POST') ? json(placement(), 201) : undefined) },
    );
    const dialog = openNumbers();
    expect(field(dialog, 'App ID')).toHaveValue(APP);
    fireEvent.change(field(dialog, 'Ad unit ID'), { target: { value: UNIT } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save the numbers' }));
    await waitFor(() => expect(changes(calls)).toHaveLength(1));
    expect(changes(calls)[0]).toMatchObject({
      route: 'POST /api/v1/admin/ads/placements',
      body: { key: 'episode_unlock_live', adUnitId: UNIT, enabled: false },
    });
  });

  it('shows the refusal of the server and keeps what was typed', async () => {
    show(config([admob({ config: { appId: APP } })]), {
      respond: ({ route }) => (route.startsWith('POST') ? apiError('CONFLICT', 409) : undefined),
    });
    const dialog = openNumbers();
    fireEvent.change(field(dialog, 'Ad unit ID'), { target: { value: UNIT } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save the numbers' }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Step 2 of 3');
    expect(field(dialog, 'Ad unit ID')).toHaveValue(UNIT);
  });

  it('opens the saved numbers at what is next, and warns when a change works at once', async () => {
    const calls = show(config([on], [placement({ enabled: true })]), {
      environment: 'PRODUCTION',
      permissions: ['platform.ads.edit', 'security.center'],
      respond: ({ route }) => {
        if (route === 'GET /api/v1/admin/security/webhooks') return json({ items: [source(null)] });
        return route.startsWith('PATCH') ? json(placement()) : undefined;
      },
    });
    const card = screen.getByTestId('app-google-ads');
    await waitFor(() => expect(card).toHaveTextContent('All is on, but Google has not reported a view yet.'));
    expect(card).toHaveTextContent('Test');
    fireEvent.click(within(card).getByRole('button', { name: 'What is next' }));
    const dialog = screen.getByTestId('app-google-ads-dialog');
    // This page is on localhost, which Google cannot call: no address is better than a wrong one.
    expect(dialog).toHaveTextContent('Open this page at the internet address of the site');
    expect(within(dialog).queryByTestId('app-google-ads-callback')).toBeNull();
    expect(dialog).not.toHaveTextContent('turn on the AdMob network');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Change the numbers' }));
    expect(dialog).toHaveTextContent('Ads are on now: the new number works at once.');
    const next = UNIT.replace('5556667778', '9998887776');
    fireEvent.change(field(dialog, 'Ad unit ID'), { target: { value: next } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save the numbers' }));
    await waitFor(() => expect(changes(calls)).toHaveLength(1));
    expect(changes(calls)[0]).toMatchObject({
      route: `PATCH /api/v1/admin/ads/placements/${placement().id}`,
      body: { adUnitId: next },
    });
  });

  it('says "Works" with the last report of Google, and "Stopped" while the stop switch is on', async () => {
    const answers =
      (enabled: boolean) =>
      ({ route }: Call) => {
        if (route === 'GET /api/v1/admin/security/webhooks') return json({ items: [source(AT)] });
        if (route === 'GET /api/v1/admin/flags') return json({ items: [flag('ads', enabled)] });
        return undefined;
      };
    const options = {
      environment: 'PRODUCTION',
      permissions: ['platform.ads.edit', 'platform.flags.edit', 'security.center'],
    } satisfies { environment: Environment; permissions: PermissionName[] };
    const data = config([on], [placement({ enabled: true })]);
    show(data, { ...options, respond: answers(true) });
    // Nothing is claimed before the switches are known.
    expect(screen.queryByText('Works')).toBeNull();
    expect(await screen.findByText('Works')).toBeInTheDocument();
    expect(screen.getByTestId('app-google-ads-why')).toHaveTextContent(/Last report from Google: .*2026/);
    cleanup();
    show(data, { ...options, respond: answers(false) });
    expect(await screen.findByText('Stopped')).toBeInTheDocument();
    expect(screen.queryByText('Works')).toBeNull();
  });
});
