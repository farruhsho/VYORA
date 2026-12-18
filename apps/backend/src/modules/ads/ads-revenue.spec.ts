import { TestApp } from '../../../test/harness';
import {
  SafeHttpClient,
  type SafeRequestOptions,
  type SafeResponse,
} from '../../kernel/http-client/safe-http.client';
import { IntegrationVault } from '../../kernel/integrations/integration-vault';
import { DAY, addMs, dateInZone } from '../../kernel/util/time';
import { AdmobReporting, parseNetworkReport } from './admob-reporting';
import { AdsModule } from './ads.module';
import { TEST_UNIT, withTestKeys } from './ads.fixture-spec';

const REAL_UNIT = 'ca-app-pub-1111111111111111/2222222222';
const TOKEN = 'test-access-token';

/** Google, as far as this import talks to it: the token endpoint and the network report. Every call is kept. */
class GoogleDouble {
  readonly calls: { url: string; opts: SafeRequestOptions }[] = [];
  report: unknown[] = [];

  request(url: string, opts: SafeRequestOptions): Promise<SafeResponse> {
    this.calls.push({ url, opts });
    const answer = (status: number, body: unknown): SafeResponse => ({
      status,
      headers: { 'content-type': 'application/json' },
      body: Buffer.from(JSON.stringify(body)),
    });
    if (url === 'https://oauth2.googleapis.com/token') {
      return Promise.resolve(answer(200, { access_token: TOKEN, expires_in: 3599, token_type: 'Bearer' }));
    }
    if (url === 'https://admob.googleapis.com/v1/accounts/pub-1111111111111111/networkReport:generate') {
      return Promise.resolve(answer(200, this.report));
    }
    return Promise.resolve(answer(404, {}));
  }
}

/** One row of the network report in the format of the AdMob API v1. */
const row = (day: string, adUnit: string, platform: string, country: string, micros: string) => ({
  row: {
    dimensionValues: {
      DATE: { value: day.replaceAll('-', '') },
      AD_UNIT: { value: adUnit, displayLabel: 'Episode unlock' },
      COUNTRY: { value: country },
      FORMAT: { value: 'REWARDED' },
      PLATFORM: { value: platform },
    },
    metricValues: {
      AD_REQUESTS: { integerValue: '120' },
      IMPRESSIONS: { integerValue: '100' },
      CLICKS: { integerValue: '3' },
      ESTIMATED_EARNINGS: { microsValue: micros },
    },
  },
});
const header = { header: { localizationSettings: { currencyCode: 'USD' } } };
const footer = { footer: { matchingRowCount: '3' } };

const google = new GoogleDouble();
let app: TestApp;

beforeAll(async () => {
  app = await TestApp.start({
    imports: [AdsModule],
    override: (builder) => withTestKeys(builder).overrideProvider(SafeHttpClient).useValue(google),
  });
});
afterAll(() => app.close());

const day = (daysAgo: number) => dateInZone(addMs(app.clock.now(), -daysAgo * DAY), 'UTC');
const revenue = () =>
  app.prisma.adRevenueDaily.findMany({ orderBy: [{ date: 'asc' }, { adUnitId: 'asc' }, { countryCode: 'asc' }] });

describe('the import of ad revenue', () => {
  it('waits for configuration without the credentials of the AdMob API, and calls nobody', async () => {
    expect((await app.jobs.runCron('ads.revenue-import')).failed).toEqual([]);
    expect(google.calls).toEqual([]);
    expect(await revenue()).toEqual([]);
  });

  it('imports the estimates of the last days, keeps test units apart and replaces an estimate', async () => {
    await app.asSystem(() =>
      app.prisma.inTransaction((tx) =>
        app.get(IntegrationVault).set(
          tx,
          'admob',
          {
            publisher_id: 'pub-1111111111111111',
            client_id: 'test-client.apps.googleusercontent.com',
            client_secret: 'test-client-secret',
            refresh_token: 'test-refresh-token',
          },
          { reasonCode: 'TEST', reasonText: 'Credentials of a test of the import' },
        ),
      ),
    );
    google.report = [
      header,
      row(day(1), REAL_UNIT, 'Android', 'KG', '2500000'),
      row(day(2), TEST_UNIT, 'Android', 'KG', '10000'),
      row(day(1), REAL_UNIT, 'Windows Phone', 'KG', '1'),
      footer,
    ];
    expect((await app.jobs.runCron('ads.revenue-import')).failed).toEqual([]);

    const [token, report] = google.calls;
    expect(token).toMatchObject({ url: 'https://oauth2.googleapis.com/token', opts: { method: 'POST' } });
    expect(Object.fromEntries(new URLSearchParams(String(token!.opts.body)))).toEqual({
      grant_type: 'refresh_token',
      client_id: 'test-client.apps.googleusercontent.com',
      client_secret: 'test-client-secret',
      refresh_token: 'test-refresh-token',
    });
    expect(report!.opts.headers).toMatchObject({ authorization: `Bearer ${TOKEN}` });
    const [from, to] = [day(3), day(1)].map((date) => date.split('-').map(Number));
    expect(JSON.parse(String(report!.opts.body))).toMatchObject({
      reportSpec: {
        dateRange: {
          startDate: { year: from![0], month: from![1], day: from![2] },
          endDate: { year: to![0], month: to![1], day: to![2] },
        },
        dimensions: ['DATE', 'AD_UNIT', 'COUNTRY', 'FORMAT', 'PLATFORM'],
        metrics: ['AD_REQUESTS', 'IMPRESSIONS', 'CLICKS', 'ESTIMATED_EARNINGS'],
      },
    });
    expect(await revenue()).toMatchObject([
      { adUnitId: TEST_UNIT, platform: 'ANDROID', isTest: true, estimatedEarningsMicros: 10_000n },
      {
        adUnitId: REAL_UNIT,
        platform: 'ANDROID',
        countryCode: 'KG',
        format: 'REWARDED',
        requests: 120,
        impressions: 100,
        clicks: 3,
        estimatedEarningsMicros: 2_500_000n,
        currency: 'USD',
        isTest: false,
        confirmedEarningsMicros: null,
      },
    ]);

    // A confirmed amount stays; the next run replaces only the estimate.
    const confirmedAt = app.clock.now();
    await app.prisma.adRevenueDaily.updateMany({
      where: { adUnitId: REAL_UNIT },
      data: { confirmedEarningsMicros: 2_400_000n, confirmedAt },
    });
    google.report = [header, row(day(1), REAL_UNIT, 'Android', 'KG', '2600000'), footer];
    expect((await app.jobs.runCron('ads.revenue-import')).failed).toEqual([]);
    expect((await revenue()).filter(({ adUnitId }) => adUnitId === REAL_UNIT)).toMatchObject([
      { estimatedEarningsMicros: 2_600_000n, confirmedEarningsMicros: 2_400_000n, confirmedAt },
    ]);
  });

  it('fails the run, to be tried again, when Google refuses the refresh token', async () => {
    const refusing = { request: () => Promise.resolve({ status: 400, headers: {}, body: Buffer.from('{}') }) };
    const reporting = new AdmobReporting(app.get(IntegrationVault), refusing as unknown as SafeHttpClient);
    await expect(reporting.report(day(3), day(1))).rejects.toThrow('Google refused the AdMob refresh token (400)');
  });
});

describe('the network report of AdMob', () => {
  it('reads the documented answer and leaves out rows it cannot place', () => {
    expect(
      parseNetworkReport([
        { header: { localizationSettings: { currencyCode: 'EUR' } } },
        row('2026-12-17', REAL_UNIT, 'iOS', 'UZ', '-1500'),
        row('2026-12-17', REAL_UNIT, 'iOS', '', '1'),
        row('2026-12', REAL_UNIT, 'iOS', 'UZ', '1'),
        footer,
      ]),
    ).toEqual({
      rows: [
        {
          date: '2026-12-17',
          platform: 'IOS',
          adUnitId: REAL_UNIT,
          countryCode: 'UZ',
          format: 'REWARDED',
          requests: 120,
          impressions: 100,
          clicks: 3,
          estimatedEarningsMicros: -1500n,
          currency: 'EUR',
        },
      ],
      skipped: 2,
    });
    expect(() => parseNetworkReport({ error: { code: 403 } })).toThrow('unknown shape');
  });
});
