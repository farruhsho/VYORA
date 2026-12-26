import type {
  AnalyticsAdsReport,
  AnalyticsMeta,
  AnalyticsRewardedUnlockReport,
  AnalyticsSeriesReport,
  AnalyticsSeriesRow,
  MetricMeasured,
  PermissionName,
} from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { json, stubApi } from '../../../test/network';
import { ADMIN_NAV, visibleGroups } from '@/config/nav';
import { person, renderAs } from '@/features/account/testing';
import { Alerts, Dashboard } from './Dashboard';
import { Funnel } from './Funnel';
import { InsightsHome } from './InsightsHome';
import { Monetization } from './Monetization';
import { ReportsScreen } from './ReportsScreen';
import { SeriesPerformance } from './SeriesPerformance';
import { SeriesReportScreen } from './TitleReports';
import { Timeseries } from './Timeseries';

const push = vi.fn();
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/reports',
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: () => undefined, push }),
}));

const QUERY = { from: '2031-03-09', to: '2031-03-15', timeZone: 'UTC', includeTest: false };
const meta = (change: Partial<AnalyticsMeta> = {}): AnalyticsMeta => ({
  from: QUERY.from,
  to: QUERY.to,
  timeZone: 'UTC',
  includesTest: false,
  generatedAt: '2031-03-15T12:00:00.000Z',
  dataUntil: '2031-03-15T11:58:00.000Z',
  money: 'NOT_PERMITTED',
  ...change,
});
const metric = (change: Partial<MetricMeasured> & Pick<MetricMeasured, 'key'>): MetricMeasured => ({
  basis: 'MEASURED',
  unit: 'COUNT',
  value: null,
  previousValue: null,
  source: 'EVENTS',
  status: 'NO_DATA',
  asOf: null,
  ...change,
});
const staff = (permissions: PermissionName[]) => person({ roles: ['analyst'], permissions });
const ANALYST = staff(['analytics.platform.read', 'analytics.content.read']);
const path = (route: string) => route.replace(/\?.*$/, '');

const row = (change: Partial<AnalyticsSeriesRow> = {}): AnalyticsSeriesRow => ({
  seriesId: '0192f0c1-0000-7000-8000-0000000000f1',
  contentType: 'SERIES',
  title: 'Ash Rank',
  starts: 240,
  validViews: 200,
  viewsByAccess: { free: 150, rewardedAd: 30, coins: 20, plan: 0, granted: 0 },
  suspiciousViews: 4,
  viewers: 60,
  watchSeconds: 7_200,
  averageWatchSeconds: 30,
  completionRatio: 0.55,
  unlocks: 50,
  rewardedUnlocks: 30,
  coinUnlocks: 20,
  unlockConversion: 0.25,
  revenue: null,
  ...change,
});

describe('Dashboard', () => {
  it('shows the server numbers, says "No data" for an empty figure and compares with the period before', async () => {
    const calls = stubApi(({ route }) =>
      path(route) === 'GET /api/v1/admin/analytics/overview'
        ? json({
            meta: meta(),
            measured: [
              metric({ key: 'dau', value: 42, previousValue: 21, status: 'OK' }),
              metric({ key: 'retention_d1', unit: 'RATIO', value: 0.5, previousValue: 0.4, status: 'OK' }),
              metric({ key: 'new_accounts', value: null }),
              metric({ key: 'watch_seconds', unit: 'SECONDS', value: 7_200, status: 'OK' }),
            ],
            estimated: [],
            aiBudget: null,
          })
        : undefined,
    );
    renderAs(ANALYST, <Dashboard query={QUERY} />);

    const dau = (await screen.findByText('Daily active (average)')).closest('div')!.parentElement!;
    expect(within(dau).getByText('42')).toBeInTheDocument();
    expect(within(dau).getByText(/21 in the period before/)).toBeInTheDocument();
    const newAccounts = screen.getByText('New accounts').closest('div')!.parentElement!;
    expect(within(newAccounts).getByText('No data')).toBeInTheDocument();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('2 hr')).toBeInTheDocument();
    // No money card: those belong to the owner's financial dashboard.
    expect(screen.queryByText(/revenue/i)).not.toBeInTheDocument();
    expect(calls[0]!.route).toContain('from=2031-03-09');
    expect(calls[0]!.route).toContain('includeTest=false');
  });

  it('warns that test data is included', async () => {
    stubApi(() => json({ meta: meta({ includesTest: true }), measured: [], estimated: [], aiBudget: null }));
    renderAs(ANALYST, <Dashboard query={{ ...QUERY, includeTest: true }} />);
    expect(await screen.findByText(/Test data is included/)).toBeInTheDocument();
  });
});

describe('Alerts', () => {
  it('lists open problems with a link to the screen that solves them', async () => {
    stubApi(() =>
      json({
        items: [
          {
            id: 'DEAD_LETTERS',
            kind: 'DEAD_LETTERS',
            severity: 'P1',
            count: 3,
            message: '3 jobs failed',
            since: '2031-03-15T10:00:00.000Z',
            path: '/admin/system/health',
          },
        ],
      }),
    );
    renderAs(ANALYST, <Alerts />);
    expect(await screen.findByText('3 background jobs failed for good')).toBeInTheDocument();
    expect(screen.getByText('High')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/admin/system/health');
  });

  it('says how long ago a problem began, as people say it (ru)', async () => {
    const since = new Date(Date.now() - 23 * 3_600_000 - 60_000).toISOString();
    const alert = {
      id: 'x',
      kind: 'DEAD_LETTERS',
      severity: 'P1',
      count: 3,
      message: 'x',
      since,
      path: '/admin',
    };
    stubApi(() => json({ items: [alert] }));
    renderAs(ANALYST, <Alerts />, 'ru');
    // The whole text: «с 23 часа назад» is not Russian.
    expect(await screen.findByText('23 часа назад')).toBeInTheDocument();
  });

  it('says so when nothing needs attention', async () => {
    stubApi(() => json({ items: [] }));
    renderAs(ANALYST, <Alerts />);
    expect(await screen.findByText('Nothing needs attention right now.')).toBeInTheDocument();
  });
});

describe('Timeseries', () => {
  it('reads without colour: a table with "no data" and the unfinished day marked', async () => {
    stubApi(() =>
      json({
        meta: meta(),
        measured: [
          {
            key: 'dau',
            unit: 'COUNT',
            points: [
              { date: '2031-03-13', value: 10, isPartial: false },
              { date: '2031-03-14', value: null, isPartial: false },
              { date: '2031-03-15', value: 4, isPartial: true },
            ],
          },
        ],
        estimated: [],
      }),
    );
    renderAs(ANALYST, <Timeseries query={QUERY} />);
    const chart = await screen.findByRole('img');
    expect(chart).toHaveAccessibleName(/Daily active \(average\): highest 10/);
    expect(screen.getByText(/Hatched bars/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Show as a table' }));
    const table = screen.getByRole('table');
    expect(within(table).getByText('no data')).toBeInTheDocument();
    expect(within(table).getByText(/incomplete/)).toBeInTheDocument();
    expect(within(table).getByText('10')).toBeInTheDocument();
  });
});

describe('Funnel', () => {
  it('writes every step out with its share of the first one and the split by unlock kind', async () => {
    stubApi(() =>
      json({
        meta: meta(),
        steps: [
          { key: 'locked_episode_view', label: 'Locked', actors: 40, ratio: 1, parts: [] },
          { key: 'unlock_offer_tap', label: 'Tap', actors: 20, ratio: 0.5, parts: [] },
          {
            key: 'unlocked',
            label: 'Unlocked',
            actors: 10,
            ratio: 0.25,
            parts: [
              { key: 'REWARDED_AD', actors: 6 },
              { key: 'COINS', actors: 4 },
            ],
          },
        ],
      }),
    );
    renderAs(ANALYST, <Funnel funnelKey="UNLOCK" query={QUERY} />);
    expect(await screen.findByText('1. Saw a locked episode')).toBeInTheDocument();
    expect(screen.getByText(/25% of the first step/)).toBeInTheDocument();
    expect(screen.getByText('6 with an ad · 4 with coins')).toBeInTheDocument();
  });

  it('is honest when nobody reached the first step', async () => {
    stubApi(() =>
      json({
        meta: meta(),
        steps: [{ key: 'locked_episode_view', label: 'Locked', actors: 0, ratio: null, parts: [] }],
      }),
    );
    renderAs(ANALYST, <Funnel funnelKey="UNLOCK" query={QUERY} />);
    expect(await screen.findByText('Nobody reached the first step in this period.')).toBeInTheDocument();
  });
});

describe('SeriesPerformance', () => {
  it('lists the titles and opens the report of one', async () => {
    const calls = stubApi(() => json({ items: [row()], nextCursor: null }));
    renderAs(ANALYST, <SeriesPerformance query={QUERY} />);
    expect((await screen.findAllByText('Ash Rank')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('200').length).toBeGreaterThan(0);
    expect(calls[0]!.route).toContain('sort=-validViews');
    fireEvent.click(screen.getAllByText('Ash Rank')[0]!);
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/admin/reports/series/${row().seriesId}`));
  });

  it('says plainly that no title was watched', async () => {
    stubApi(() => json({ items: [], nextCursor: null }));
    renderAs(ANALYST, <SeriesPerformance query={QUERY} />);
    expect(
      (await screen.findAllByText('No title was watched or unlocked in this period.')).length,
    ).toBeGreaterThan(0);
  });
});

const rewarded = (change: Partial<AnalyticsRewardedUnlockReport> = {}): AnalyticsRewardedUnlockReport => ({
  meta: meta(),
  requests: 12,
  impressions: 10,
  verified: 8,
  unlocked: 7,
  failures: [{ code: 'LIMIT_REACHED', count: 2 }],
  suspicious: 1,
  reversed: 0,
  reachedDailyLimit: 2,
  users: 5,
  averagePerUser: 1.4,
  averagePerDay: 1,
  daily: [],
  countries: [],
  platforms: [],
  scopes: [],
  titles: [],
  episodes: [],
  revenue: null,
  ...change,
});

describe('Monetization', () => {
  it('keeps ads shown, verified rewards and income apart, and hides income from everybody but the owner', async () => {
    stubApi(({ route }) =>
      path(route) === 'GET /api/v1/admin/analytics/rewarded-unlocks' ? json(rewarded()) : undefined,
    );
    renderAs(staff(['economy.reward_limit.edit']), <Monetization query={QUERY} />);
    const figures = await screen.findByRole('region', { name: 'Ads shown, rewards and income' });
    expect(within(figures).getByText('10')).toBeInTheDocument();
    expect(within(figures).getByText('8')).toBeInTheDocument();
    expect(within(figures).getByText('Only the owner sees income.')).toBeInTheDocument();
    // Ads and plans are not this person's reports.
    expect(screen.queryByText('Ad requests')).not.toBeInTheDocument();
    expect(screen.queryByText('Plans')).not.toBeInTheDocument();
  });

  it('shows confirmed and estimated income separately for the owner', async () => {
    stubApi(() =>
      json(
        rewarded({
          meta: meta({ money: 'SHOWN' }),
          revenue: {
            status: 'PARTIAL',
            confirmedMicrosUsd: 1_500_000,
            estimated: { amountMicrosUsd: 250_000, basis: 'ESTIMATED', method: 'network report' },
            finalizedDaysFirstReportedMicrosUsd: null,
            ecpm: null,
          },
        }),
      ),
    );
    renderAs(staff(['economy.reward_limit.edit']), <Monetization query={QUERY} />);
    expect(await screen.findByText(/USD\s1\.50/)).toBeInTheDocument();
    expect(screen.getByText(/Income the networks estimate: USD\s0\.25/)).toBeInTheDocument();
    expect(screen.getByText('Some days are not finalized by the networks yet.')).toBeInTheDocument();
  });
});

const ads = (change: Partial<AnalyticsAdsReport> = {}): AnalyticsAdsReport => ({
  meta: meta(),
  measured: {
    requests: 40,
    impressions: 30,
    fillRatio: 0.75,
    completions: 25,
    verifiedRewards: 20,
    creditedRewards: 19,
    rejections: [{ reason: 'AD_DISMISSED', count: 3 }],
  },
  earnings: null,
  ...change,
});

describe('Monetization of ads', () => {
  const FINANCE = staff(['finance.operations.read']);

  it('shows the finance manager the counters in words, and the income of the networks to nobody but the owner', async () => {
    stubApi(({ route }) => {
      if (path(route) === 'GET /api/v1/admin/analytics/ads') return json(ads());
      if (path(route) === 'GET /api/v1/admin/analytics/rewarded-unlocks') return json(rewarded());
      return undefined;
    });
    renderAs(FINANCE, <Monetization query={QUERY} />);
    expect(await screen.findByText('Earnings by network')).toBeInTheDocument();
    expect(screen.getAllByText('Only the owner sees income.').length).toBe(2);
    expect(screen.getByText('The ad was closed before the end')).toBeInTheDocument();
    expect(screen.getByText('The daily limit was used up')).toBeInTheDocument();
    expect(screen.queryByText(/AD_DISMISSED|LIMIT_REACHED|ADMOB/)).not.toBeInTheDocument();
  });

  it('asks the owner for the password before the income of the networks', async () => {
    stubApi(({ route }) =>
      path(route) === 'GET /api/v1/admin/analytics/ads'
        ? json(ads({ meta: meta({ money: 'REAUTH_REQUIRED' }) }))
        : undefined,
    );
    renderAs(staff(['platform.ads.edit', 'finance.report.read']), <Monetization query={QUERY} />);
    expect(await screen.findByText('Confirm your password to see income.')).toBeInTheDocument();
    expect(screen.queryByText(/USD/)).not.toBeInTheDocument();
  });

  it('names the network and the platform for the owner', async () => {
    stubApi(({ route }) =>
      path(route) === 'GET /api/v1/admin/analytics/ads'
        ? json(
            ads({
              meta: meta({ money: 'SHOWN' }),
              earnings: {
                status: 'OK',
                asOf: '2031-03-15T06:00:00.000Z',
                networks: [
                  { network: 'ADMOB', platform: 'ANDROID', confirmedMicrosUsd: 2_400_000, estimate: null },
                ],
              },
            }),
          )
        : undefined,
    );
    renderAs(staff(['platform.ads.edit', 'finance.report.read']), <Monetization query={QUERY} />);
    expect(await screen.findByText('AdMob · Android')).toBeInTheDocument();
    expect(screen.getByText(/Income confirmed by the networks: USD\s2\.40/)).toBeInTheDocument();
  });
});

const seriesReport = (): AnalyticsSeriesReport => ({
  meta: meta(),
  series: row(),
  daily: [{ date: '2031-03-14', starts: 79, watchSeconds: 702, unlocks: 0 }],
  episodes: [],
  countries: [],
  platforms: [{ platform: 'WEB', validViews: 22 }],
  languages: [],
});

describe('SeriesReportScreen', () => {
  it('labels the columns of the days and names the platforms', async () => {
    stubApi(({ route }) =>
      path(route).startsWith('GET /api/v1/admin/analytics/series/') ? json(seriesReport()) : undefined,
    );
    renderAs(ANALYST, <SeriesReportScreen seriesId={row().seriesId} />);
    const days = await screen.findByRole('table', { name: 'By day' });
    expect(
      within(days)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual(['Day', 'Starts', 'Watch time', 'Unlocks']);
    expect(within(days).getByText('79')).toBeInTheDocument();
    expect(screen.getByText('Web')).toBeInTheDocument();
    expect(screen.queryByText('WEB')).not.toBeInTheDocument();
  });
});

describe('the menu of the reports', () => {
  const hrefs = (permissions: readonly string[]) =>
    visibleGroups(ADMIN_NAV, (needed) => needed.some((name) => permissions.includes(name))).flatMap((group) =>
      group.items.map((item) => item.href),
    );

  it('links the reports for the finance manager and the home page for the analyst', () => {
    expect(hrefs(['finance.operations.read'])).toContain('/admin/reports');
    expect(hrefs(['analytics.platform.read'])).toContain('/admin');
  });
});

describe('Monetization re-authentication', () => {
  it('asks the owner to confirm the password before income is shown', async () => {
    stubApi(() => json(rewarded({ meta: meta({ money: 'REAUTH_REQUIRED' }) })));
    renderAs(staff(['economy.reward_limit.edit', 'finance.report.read']), <Monetization query={QUERY} />);
    expect(await screen.findByText('Confirm your password to see income.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
    expect(screen.queryByText(/USD/)).not.toBeInTheDocument();
  });
});

describe('ReportsScreen', () => {
  it('gives a creator only the titles tab', async () => {
    stubApi(({ route }) =>
      path(route) === 'GET /api/v1/admin/analytics/series'
        ? json({ items: [], nextCursor: null })
        : undefined,
    );
    renderAs(staff(['analytics.content.read']), <ReportsScreen />);
    expect(await screen.findByRole('heading', { name: 'Reports', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Titles' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Overview' })).not.toBeInTheDocument();
    // Without a column of its own width a wide table would stretch the page of a phone instead of scrolling.
    expect(screen.getByRole('tabpanel').querySelector('.grid')).toHaveClass('grid-cols-1');
    expect(screen.queryByRole('tab', { name: 'Unlocks and ads' })).not.toBeInTheDocument();
  });

  it('shows the period as one line that opens', () => {
    stubApi(() => json({ items: [], nextCursor: null }));
    renderAs(staff(['analytics.content.read']), <ReportsScreen />, 'ru');
    const line = screen.getByRole('button', { name: 'Фильтры: Последние 7 дней' });
    expect(screen.queryByRole('combobox', { name: 'Период' })).toBeNull();
    fireEvent.click(line);
    expect(line).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('combobox', { name: 'Период' })).toBeVisible();
  });
});

describe('InsightsHome', () => {
  it('asks for the last 7 days without test data and links to the reports', async () => {
    const calls = stubApi(({ route }) => {
      if (path(route) === 'GET /api/v1/admin/analytics/overview') {
        return json({
          meta: meta(),
          measured: [metric({ key: 'dau', value: 7, status: 'OK' })],
          estimated: [],
          aiBudget: null,
        });
      }
      if (path(route) === 'GET /api/v1/admin/analytics/alerts') return json({ items: [] });
      return undefined;
    });
    renderAs(ANALYST, <InsightsHome standalone />);
    expect(await screen.findByRole('heading', { name: 'Dashboard', level: 1 })).toBeInTheDocument();
    expect(await screen.findByText('7')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open the reports/ })).toHaveAttribute('href', '/admin/reports');
    const overview = calls.find((call) => path(call.route) === 'GET /api/v1/admin/analytics/overview')!;
    const from = /from=(\d{4}-\d{2}-\d{2})/.exec(overview.route)![1]!;
    const to = /to=(\d{4}-\d{2}-\d{2})/.exec(overview.route)![1]!;
    expect((Date.parse(to) - Date.parse(from)) / 86_400_000).toBe(6);
    expect(overview.route).toContain('includeTest=false');
  });
});
