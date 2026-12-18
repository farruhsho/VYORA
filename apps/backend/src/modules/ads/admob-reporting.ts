import { AdFormatSchema, type AdFormat, type ClientPlatform } from '@platform/contracts';
import { Injectable } from '@nestjs/common';
import { SafeHttpClient } from '../../kernel/http-client/safe-http.client';
import { IntegrationVault } from '../../kernel/integrations/integration-vault';

/**
 * The network report of the AdMob API v1 (https://developers.google.com/admob/api/v1/reference/rest/v1/accounts.networkReport/generate).
 * OAuth 2.0 with the refresh token that the owner of the account gave once; the report holds estimates only.
 */
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const REPORT_URL = (publisherId: string) =>
  `https://admob.googleapis.com/v1/accounts/${encodeURIComponent(publisherId)}/networkReport:generate`;
const TIMEOUT_MS = 30_000;
const CURRENCY = 'USD';
/** Vault fields of ADMIN_INTEGRATIONS `admob`. */
export const ADMOB_REPORTING = {
  key: 'admob',
  fields: ['publisher_id', 'client_id', 'client_secret', 'refresh_token'],
} as const;

const PLATFORMS: Readonly<Record<string, ClientPlatform>> = { android: 'ANDROID', ios: 'IOS' };

/** One day, ad unit and country as AdMob reports it. */
export interface AdRevenueRow {
  /** YYYY-MM-DD in the reporting time zone of the AdMob account. */
  date: string;
  platform: ClientPlatform;
  adUnitId: string;
  countryCode: string;
  format: AdFormat | null;
  requests: number;
  impressions: number;
  clicks: number;
  estimatedEarningsMicros: bigint;
  currency: string;
}

export type RevenueReport =
  | { status: 'AWAITING_CONFIGURATION' }
  | { status: 'OK'; rows: AdRevenueRow[]; skipped: number };

interface Value {
  value?: string;
  integerValue?: string;
  microsValue?: string;
}
interface ReportItem {
  header?: { localizationSettings?: { currencyCode?: string } };
  row?: { dimensionValues?: Record<string, Value>; metricValues?: Record<string, Value> };
}

@Injectable()
export class AdmobReporting {
  constructor(
    private readonly vault: IntegrationVault,
    private readonly http: SafeHttpClient,
  ) {}

  /** Days from `from` to `to`, both included, as YYYY-MM-DD. Without all four credentials it calls nobody. */
  async report(from: string, to: string): Promise<RevenueReport> {
    const credentials = await this.vault.get(ADMOB_REPORTING.key);
    if (!credentials || ADMOB_REPORTING.fields.some((field) => !credentials[field])) {
      return { status: 'AWAITING_CONFIGURATION' };
    }
    const token = await this.accessToken(credentials);
    const { status, body } = await this.http.request(REPORT_URL(credentials.publisher_id!), {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        reportSpec: {
          dateRange: { startDate: dateOf(from), endDate: dateOf(to) },
          dimensions: ['DATE', 'AD_UNIT', 'COUNTRY', 'FORMAT', 'PLATFORM'],
          metrics: ['AD_REQUESTS', 'IMPRESSIONS', 'CLICKS', 'ESTIMATED_EARNINGS'],
          localizationSettings: { currencyCode: CURRENCY },
        },
      }),
      allowedHosts: ['admob.googleapis.com'],
      timeoutMs: TIMEOUT_MS,
    });
    // The answer of Google is not logged: it can name the account.
    if (status !== 200) throw new Error(`AdMob answered ${status} for the network report`);
    return { status: 'OK', ...parseNetworkReport(JSON.parse(body.toString('utf8'))) };
  }

  private async accessToken(credentials: Readonly<Record<string, string>>): Promise<string> {
    const { status, body } = await this.http.request(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: credentials.client_id!,
        client_secret: credentials.client_secret!,
        refresh_token: credentials.refresh_token!,
      }).toString(),
      allowedHosts: ['oauth2.googleapis.com'],
      timeoutMs: TIMEOUT_MS,
    });
    const token = status === 200 ? (JSON.parse(body.toString('utf8')) as { access_token?: unknown }).access_token : null;
    if (typeof token !== 'string' || token === '') throw new Error(`Google refused the AdMob refresh token (${status})`);
    return token;
  }
}

/**
 * The streamed answer: a header with the currency, one item per row, a footer. Rows without a platform of ours or a
 * country code are counted in `skipped` instead of being guessed.
 */
export function parseNetworkReport(answer: unknown): { rows: AdRevenueRow[]; skipped: number } {
  if (!Array.isArray(answer)) throw new Error('AdMob sent a network report of an unknown shape');
  let currency = CURRENCY;
  let skipped = 0;
  const rows: AdRevenueRow[] = [];
  for (const item of answer as ReportItem[]) {
    const reported = item.header?.localizationSettings?.currencyCode;
    if (reported && /^[A-Z]{3}$/.test(reported)) currency = reported;
    if (!item.row) continue;
    const dimension = (name: string) => item.row?.dimensionValues?.[name]?.value ?? '';
    const metric = (name: string) => item.row?.metricValues?.[name];
    const date = /^(\d{4})(\d{2})(\d{2})$/.exec(dimension('DATE'));
    const platform = PLATFORMS[dimension('PLATFORM').toLowerCase()];
    const countryCode = dimension('COUNTRY');
    const adUnitId = dimension('AD_UNIT');
    if (!date || !platform || !/^[A-Z]{2}$/.test(countryCode) || adUnitId === '' || adUnitId.length > 200) {
      skipped++;
      continue;
    }
    const format = AdFormatSchema.safeParse(dimension('FORMAT').toUpperCase().replaceAll(' ', '_'));
    const micros = metric('ESTIMATED_EARNINGS')?.microsValue ?? '';
    rows.push({
      date: `${date[1]}-${date[2]}-${date[3]}`,
      platform,
      adUnitId,
      countryCode,
      format: format.success ? format.data : null,
      requests: count(metric('AD_REQUESTS')?.integerValue),
      impressions: count(metric('IMPRESSIONS')?.integerValue),
      clicks: count(metric('CLICKS')?.integerValue),
      estimatedEarningsMicros: /^-?\d+$/.test(micros) ? BigInt(micros) : 0n,
      currency,
    });
  }
  return { rows, skipped };
}

const count = (value: string | undefined): number => {
  const parsed = Number(value ?? 0);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
};

const dateOf = (day: string) => {
  const [year, month, date] = day.split('-').map(Number);
  return { year, month, day: date };
};
