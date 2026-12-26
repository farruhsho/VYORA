import type {
  HealthReport,
  PermissionName,
  RiskFlagDetail,
  SecurityCenterOverview,
} from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi } from '../../../test/network';
import { person, renderAs } from '@/features/account/testing';
import { Health } from './Health';
import { RiskFlags } from './RiskFlags';
import { SecurityOverview } from './SecurityOverview';
import { SecurityScreen } from './SecurityScreen';

vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/security',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => undefined }),
}));

const FLAG = '0192f0c1-0000-7000-8000-0000000000f1';
const DEVICE = '0192f0c1-0000-7000-8000-0000000000d1';
const ANALYST: PermissionName[] = ['security.center', 'security.risk.read', 'security.risk.decide', 'system.health.read'];
const staff = (permissions: PermissionName[] = ANALYST) => person({ roles: ['security_analyst'], permissions });

const overview = (change: Partial<SecurityCenterOverview> = {}): SecurityCenterOverview => ({
  staffWithoutMfa: 2,
  lockedSignIns: 0,
  openRiskFlags: 3,
  infectedFiles: 0,
  openDeadLetters: 1,
  auditChain: null,
  uploadScanner: { status: 'AWAITING_CONFIGURATION', engine: null, signatureVersion: null },
  latestCriticalEvents: [],
  eventCounts: [{ type: 'CSRF_REJECTED', severity: 'WARNING', last24Hours: 13, last7Days: 21 }],
  ...change,
});

const flag = (change: Partial<RiskFlagDetail> = {}): RiskFlagDetail => ({
  id: FLAG,
  kind: 'AD_FRAUD',
  status: 'OPEN',
  user: { id: '0192f0c1-0000-7000-8000-0000000000a1', displayName: 'Bakyt' },
  deviceId: DEVICE,
  score: 95,
  createdAt: '2026-12-20T08:00:00.000Z',
  resolvedAt: null,
  signals: [
    { code: 'rule', points: null, detail: 'risk.reward_block' },
    { code: 'manyAccounts', points: 30, detail: null },
  ],
  device: { id: DEVICE, platform: 'ANDROID', riskScore: 40, accountCount: 5, rewardsBlockedUntil: null },
  timeline: [{ at: '2026-12-20T08:00:00.000Z', text: 'RAISED' }],
  reversibleRewardCoins: 0,
  resolvedBy: null,
  resolution: null,
  ...change,
});

describe('SecurityOverview', () => {
  it('shows the numbers of the server, the scanner that waits for configuration and the events by type', async () => {
    stubApi(({ route }) =>
      route === 'GET /api/v1/admin/security/overview' ? json(overview()) : apiError('NOT_FOUND', 404),
    );
    renderAs(staff(), <SecurityOverview onOpenEvents={() => undefined} />);
    const region = await screen.findByTestId('app-security-overview');
    expect(await within(region).findByText('Staff without two-step sign-in')).toBeInTheDocument();
    expect(within(region).getByText('Awaiting configuration')).toBeInTheDocument();
    expect(within(region).getByText('Not checked yet')).toBeInTheDocument();
    expect(within(region).getAllByText('Forged request refused (CSRF)').length).toBeGreaterThan(0);
    expect(within(region).getAllByText('21').length).toBeGreaterThan(0);
    expect(within(region).getByText('No high or critical events in the last 7 days')).toBeInTheDocument();
  });

  it('speaks Russian to the founder', async () => {
    stubApi(({ route }) =>
      route === 'GET /api/v1/admin/security/overview' ? json(overview()) : apiError('NOT_FOUND', 404),
    );
    renderAs(staff(), <SecurityOverview onOpenEvents={() => undefined} />, 'ru');
    expect(await screen.findByText('Сотрудники без двухэтапного входа')).toBeInTheDocument();
    expect(screen.getByText('Ожидает настройки')).toBeInTheDocument();
  });
});

describe('RiskFlags', () => {
  const routes = (decided: RiskFlagDetail | null = null) =>
    stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/admin/security/risk-flags?') || route === 'GET /api/v1/admin/security/risk-flags')
        return json({ items: [flag()], nextCursor: null });
      if (route === `GET /api/v1/admin/security/risk-flags/${FLAG}`) return json(flag());
      if (route === `POST /api/v1/admin/security/risk-flags/${FLAG}/decide` && decided)
        return json({ flag: decided, reversalApprovalId: null });
      return apiError('NOT_FOUND', 404);
    });

  it('confirms a flag only with an explanation, one idempotency key and no reversal of rewards', async () => {
    const calls = routes(flag({ status: 'CONFIRMED', resolution: 'Five accounts on one phone' }));
    renderAs(staff(), <RiskFlags values={{ kind: '', status: '' }} set={() => undefined} />);
    fireEvent.click(await screen.findByRole('button', { name: /Bakyt/ }));
    const sheet = await screen.findByTestId('app-risk-detail');
    expect(await within(sheet).findByText('More than 3 accounts on the device')).toBeInTheDocument();
    expect(within(sheet).getByText('30 points')).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole('button', { name: 'Confirm abuse' }));

    const dialog = await screen.findByTestId('app-risk-decide');
    const confirm = within(dialog).getByRole('button', { name: 'Confirm abuse' });
    fireEvent.click(confirm);
    expect(calls.some(({ route }) => route.startsWith('POST'))).toBe(false);
    fireEvent.change(within(dialog).getByLabelText(/Explain the decision/), {
      target: { value: 'Five accounts on one phone' },
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(calls.some(({ route }) => route.startsWith('POST'))).toBe(true));
    const post = calls.find(({ route }) => route.startsWith('POST'))!;
    expect(post.body).toEqual({ status: 'CONFIRMED', resolution: 'Five accounts on one phone', reverseRewards: false });
    expect(post.headers.get('Idempotency-Key')).toBeTruthy();
  });

  it('shows the flag without actions to a person who may only read', async () => {
    routes();
    renderAs(staff(['security.center', 'security.risk.read']), <RiskFlags values={{ kind: '', status: '' }} set={() => undefined} />);
    fireEvent.click(await screen.findByRole('button', { name: /Bakyt/ }));
    const sheet = await screen.findByTestId('app-risk-detail');
    expect(await within(sheet).findByText('You can see this, but changing it needs another permission.')).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Confirm abuse' })).toBeNull();
  });
});

describe('RiskFlags in words and holds', () => {
  it('names the rule, the counters and the stage, and offers a new hold when the old one has ended', async () => {
    const ended = flag({
      deviceId: DEVICE,
      user: null,
      signals: [
        { code: 'rule', points: null, detail: 'ads.device_daily_cap' },
        { code: 'stage', points: null, detail: 'COMPLETION' },
        { code: 'credited', points: null, detail: '3' },
        { code: 'cap', points: null, detail: '15' },
      ],
      device: {
        id: DEVICE,
        platform: 'ANDROID',
        riskScore: 40,
        accountCount: 1,
        rewardsBlockedUntil: '2020-01-01T00:00:00.000Z',
      },
    });
    stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/admin/security/risk-flags?') || route === 'GET /api/v1/admin/security/risk-flags')
        return json({ items: [ended], nextCursor: null });
      if (route === `GET /api/v1/admin/security/risk-flags/${FLAG}`) return json(ended);
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff(), <RiskFlags values={{ kind: '', status: '' }} set={() => undefined} />);
    fireEvent.click((await screen.findAllByRole('button', { name: /Device/ }))[0]!);
    const sheet = await screen.findByTestId('app-risk-detail');
    const signals = await within(sheet).findByTestId('app-risk-signals');
    expect(within(signals).getByText('Daily reward limit of the device')).toBeInTheDocument();
    expect(within(signals).getByText('View completed')).toBeInTheDocument();
    expect(within(signals).getByText('Rewards credited today')).toBeInTheDocument();
    expect(within(signals).getByText('Daily limit of the device')).toBeInTheDocument();
    expect(within(signals).queryByText('ads.device_daily_cap')).toBeNull();
    expect(within(sheet).getByRole('button', { name: 'Hold rewards' })).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'End the hold' })).toBeNull();
  });
});

describe('SecurityScreen', () => {
  it('shows finance the risk queue only, without the tabs that would answer 403', async () => {
    const calls = stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/admin/security/risk-flags')) return json({ items: [], nextCursor: null });
      return apiError('FORBIDDEN', 403);
    });
    renderAs(person({ roles: ['finance'], permissions: ['security.risk.payment.read'] }), <SecurityScreen />);
    await waitFor(() => expect(calls.some(({ route }) => route.includes('/risk-flags'))).toBe(true));
    expect(screen.queryByRole('tab')).toBeNull();
    expect(calls.every(({ route }) => route.includes('/risk-flags'))).toBe(true);
  });
});

describe('Health', () => {
  const report: HealthReport = {
    asOf: '2026-12-21T08:00:00.000Z',
    components: [
      { component: 'DATABASE', status: 'OK', lastHeartbeatAt: '2026-12-21T08:00:00.000Z', detail: '3 ms' },
      { component: 'AI_WORKERS', status: 'UNKNOWN', lastHeartbeatAt: null, detail: 'NEVER_RAN:ai.sweep' },
      { component: 'EMAIL', status: 'UNKNOWN', lastHeartbeatAt: null, detail: 'NOT_MEASURED' },
    ],
    isOverloadProtectionActive: false,
    api: { requestsPerSecond: null, p50Ms: null, p95Ms: null, p99Ms: null, errorRate: null, series: [] },
    database: {
      connectionsUsed: 12,
      connectionsLimit: 100,
      slowestQueries: [],
      replicationLagSeconds: null,
      lastBackupAt: null,
    },
    cacheHitRatio: null,
    gpus: [],
  };

  it('says what nothing measures, and offers no rerun of a paid AI job', async () => {
    stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/admin/system/health')) return json(report);
      if (route === 'GET /api/v1/admin/system/queues')
        return json({ asOf: report.asOf, queues: [] });
      if (route.startsWith('GET /api/v1/admin/system/dead-letters'))
        return json({
          items: [
            {
              id: '0192f0c1-0000-7000-8000-0000000000b1',
              queue: 'ai.dispatch',
              entityType: 'generation_job',
              entityId: '0192f0c1-0000-7000-8000-0000000000b2',
              attempts: 3,
              errorCode: 'PROVIDER_ERROR',
              errorMessage: null,
              status: 'OPEN',
              createdAt: '2026-12-21T07:00:00.000Z',
              resolvedAt: null,
              resolvedBy: null,
              resolutionNote: null,
              replayedJobId: null,
            },
          ],
          nextCursor: null,
        });
      return apiError('NOT_FOUND', 404);
    });
    renderAs(staff([...ANALYST, 'platform.infra.manage']), <Health />);
    const email = await screen.findByTestId('app-health-EMAIL');
    expect(within(email).getByText('No samples')).toBeInTheDocument();
    expect(within(email).getByText('Nothing measures this yet')).toBeInTheDocument();
    expect(screen.getByText('12 of 100')).toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: /ai\.dispatch/ }));
    const sheet = await screen.findByTestId('app-dead-letter-detail');
    expect(within(sheet).getByText(/A paid AI job is not run again from here/)).toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Run again' })).toBeNull();
    expect(within(sheet).getByRole('button', { name: 'Close the job' })).toBeInTheDocument();
  });
});
