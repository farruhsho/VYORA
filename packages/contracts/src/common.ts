/**
 * Building blocks shared by every domain. Nothing here knows about a specific feature.
 * Wire conventions: JSON keys are camelCase, enum values are the UPPER_SNAKE values of the Prisma schema,
 * timestamps are ISO-8601 UTC strings, money is integer minor units, coins are integers.
 */
import { z } from 'zod';
import { AdminReasonCodeSchema } from './generated/enums';

/** Global prefix of the API. Route paths in this package are relative to it. */
export const API_PREFIX = '/api/v1';

export const HEADERS = {
  /** UUIDv4 chosen by the client, reused on every retry of the same user action (BR-354). */
  idempotencyKey: 'Idempotency-Key',
  /** Double-submit value of the `app_csrf` cookie. Required on unsafe methods when a cookie authenticates the call. */
  csrfToken: 'X-CSRF-Token',
  requestId: 'X-Request-Id',
  /** WEB | ANDROID | IOS. */
  clientPlatform: 'X-Client-Platform',
  appVersion: 'X-App-Version',
  /** Random per-install id. The server stores only its SHA-256 (BR-540). */
  installId: 'X-Install-Id',
  /** Guest session token on mobile. The web sends the `app_gt` cookie instead. */
  guestToken: 'X-Guest-Token',
  retryAfter: 'Retry-After',
} as const;

/**
 * Sent only by our own web server when it renders a public page, with `WEB_SERVER_TOKEN` as the value. Such a call has no
 * rate limit, because all visitors would share the address of that server. Never send it from a browser.
 */
export const WEB_SERVER_TOKEN_HEADER = 'X-Web-Server-Token';

/** Cookies set by the API for the web app: SameSite=Lax, Secure outside local development, httpOnly except `csrfToken`. */
export const COOKIES = {
  accessToken: 'app_at',
  refreshToken: 'app_rt',
  guestToken: 'app_gt',
  csrfToken: 'app_csrf',
} as const;

// ---- ids, text, time ---------------------------------------------------------------------------

/** Any UUID. New rows use UUIDv7; store bindings use v4. */
export const IdSchema = z.uuid();
export type Id = z.infer<typeof IdSchema>;

/** Path-parameter object of UUIDs: `params: idParams('seriesId', 'episodeId')`. */
export function idParams<const N extends readonly [string, ...string[]]>(
  ...names: N
): z.ZodObject<{ [K in N[number]]: typeof IdSchema }> {
  const shape = Object.fromEntries(names.map((name) => [name, IdSchema]));
  return z.object(shape) as unknown as z.ZodObject<{ [K in N[number]]: typeof IdSchema }>;
}

/** Trimmed user text with explicit limits. `max` must match the VarChar length of the column. */
export const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const SlugSchema = z
  .string()
  .max(160)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
export const Sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const UrlSchema = z.url({ protocol: /^https?$/ }).max(2048);

/** Same-origin path such as `/series/x-ab12cd/ep/12`. Rejects absolute and protocol-relative URLs (open redirects). */
export const InternalPathSchema = z
  .string()
  .max(2048)
  .regex(/^\/(?![/\\])[^\s\\]*$/);

/** UTC instant, for example `2026-12-16T10:00:00.000Z`. Offsets are rejected. */
export const IsoDateTimeSchema = z.iso.datetime();
/** Calendar date, `YYYY-MM-DD`. */
export const IsoDateSchema = z.iso.date();
/** Wall-clock time in the user's zone, `HH:mm`. */
export const LocalTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

/**
 * `UTC` or an IANA name with a slash, for example `Asia/Tashkent`. Short names such as `EST` are refused: PostgreSQL
 * reads some of them as a fixed offset. Before it stores a name, the server also looks it up in `pg_timezone_names`.
 */
export const TimeZoneSchema = z
  .string()
  .max(64)
  .regex(/^(UTC|[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)+)$/)
  .refine(isKnownTimeZone, { error: 'Unknown time zone' });

function isKnownTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

// ---- languages and countries -------------------------------------------------------------------

/** BCP-47 code as stored in `languages.code`. The server also checks that the language is enabled. */
export const LanguageCodeSchema = z
  .string()
  .max(16)
  .regex(/^[a-z]{2,3}(-[A-Z][a-z]{3})?(-([A-Z]{2}|\d{3}))?$/);
export type LanguageCode = z.infer<typeof LanguageCodeSchema>;

/** The 16 launch locales (NFR-I18N-01) with their web URL segment (NAVIGATION 5.1). More are added in the database. */
export const LAUNCH_LOCALES = [
  { code: 'en-US', urlSegment: 'en', direction: 'LTR' },
  { code: 'en-GB', urlSegment: 'en-gb', direction: 'LTR' },
  { code: 'ru', urlSegment: 'ru', direction: 'LTR' },
  { code: 'uz-Latn', urlSegment: 'uz', direction: 'LTR' },
  { code: 'hi', urlSegment: 'hi', direction: 'LTR' },
  { code: 'zh-Hans', urlSegment: 'zh', direction: 'LTR' },
  { code: 'it', urlSegment: 'it', direction: 'LTR' },
  { code: 'de', urlSegment: 'de', direction: 'LTR' },
  { code: 'es', urlSegment: 'es', direction: 'LTR' },
  { code: 'fr', urlSegment: 'fr', direction: 'LTR' },
  { code: 'ar', urlSegment: 'ar', direction: 'RTL' },
  { code: 'tr', urlSegment: 'tr', direction: 'LTR' },
  { code: 'kk', urlSegment: 'kk', direction: 'LTR' },
  { code: 'ky', urlSegment: 'ky', direction: 'LTR' },
  { code: 'ja', urlSegment: 'ja', direction: 'LTR' },
  { code: 'ko', urlSegment: 'ko', direction: 'LTR' },
] as const;
export type LaunchLocale = (typeof LAUNCH_LOCALES)[number]['code'];

/** ISO 3166-1 alpha-2. */
export const CountryCodeSchema = z.string().regex(/^[A-Z]{2}$/);
export type CountryCode = z.infer<typeof CountryCodeSchema>;

// ---- money and coins ---------------------------------------------------------------------------

/** ISO 4217. */
export const CurrencyCodeSchema = z.string().regex(/^[A-Z]{3}$/);

/** Signed integer amount in minor units. Zero-decimal currencies (JPY, KRW) have minor unit = major unit. */
export const MoneySchema = z.object({ amountMinor: z.int(), currency: CurrencyCodeSchema });
export type Money = z.infer<typeof MoneySchema>;

/** AI and infrastructure costs: integer micro-USD (1 USD = 1,000,000). */
export const UsdMicrosSchema = z.int();

/** Coin balance or amount. Coins are never fractional and never negative (BR-300, BR-353). */
export const CoinsSchema = z.int().min(0);
/** Signed ledger movement. */
export const CoinDeltaSchema = z.int();
/** Price of one episode (BR-109). */
export const CoinPriceSchema = z.int().min(1).max(5000);
/** VYC = real coins, VYT = test coins (BR-801). */
export const CoinCurrencySchema = z.enum(['VYC', 'VYT']);
export type CoinCurrency = z.infer<typeof CoinCurrencySchema>;

// ---- requests ----------------------------------------------------------------------------------

export const IdempotencyKeySchema = z.uuidv4();

/** Reason attached to every staff override (BR-852). Spread into a request body. */
export const OVERRIDE_REASON_SHAPE = {
  reasonCode: AdminReasonCodeSchema,
  reasonText: text(10, 1000),
} as const;

// Query strings carry text only, so numbers, booleans and lists need a parser on the server while the typed client
// still accepts real numbers, booleans and arrays.

export const queryInt = (min: number, max: number) => z.coerce.number<number>().int().min(min).max(max);

export const queryBoolean = () =>
  z.union([z.boolean(), z.enum(['true', 'false']).transform((value) => value === 'true')]);

/** List sent as `?genre=a,b`. */
export const queryList = <T extends z.ZodType<unknown, string>>(item: T, max = 50) =>
  z.union([
    z.array(item).max(max),
    z
      .string()
      .transform((value) => value.split(',').filter(Boolean))
      .pipe(z.array(item).max(max)),
  ]);

/** `?sort=createdAt` ascending, `?sort=-createdAt` descending. Usage: `sort: sortBy(['createdAt', 'title'], '-createdAt')`. */
export function sortBy<const F extends readonly [string, ...string[]]>(
  fields: F,
  defaultSort: NoInfer<F[number] | `-${F[number]}`>,
) {
  const values = fields.flatMap((field) => [field, `-${field}`]) as (F[number] | `-${F[number]}`)[];
  return z.enum(values).default(defaultSort as never);
}

export function parseSort<S extends string>(
  sort: S,
): { field: S extends `-${infer F}` ? F : S; direction: 'asc' | 'desc' } {
  const descending = sort.startsWith('-');
  return { field: (descending ? sort.slice(1) : sort) as never, direction: descending ? 'desc' : 'asc' };
}

/** Inclusive date window for reports and lists. Spread into a query. */
export const DATE_RANGE_SHAPE = { from: IsoDateSchema.optional(), to: IsoDateSchema.optional() } as const;

// ---- cursor pagination -------------------------------------------------------------------------

/** Opaque server-issued cursor. Clients pass it back unchanged and never build one. */
export const CursorSchema = z.string().min(1).max(512);

/** Query of a list route: cursor, limit and the given filters. */
export function pageQuery<S extends z.ZodRawShape>(
  filters: S,
  { defaultLimit = 20, maxLimit = 100 }: { defaultLimit?: number; maxLimit?: number } = {},
) {
  return z.object({
    ...filters,
    cursor: CursorSchema.optional(),
    limit: queryInt(1, maxLimit).default(defaultLimit),
  });
}

/** Envelope of a list response. `nextCursor` is null on the last page. */
export const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: CursorSchema.nullable() });

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

// ---- responses ---------------------------------------------------------------------------------

/** Response schema of a 204 route. */
export const NoContentSchema = z.void();

/**
 * Result of a staff action that may need a second approver (BR-853): either it ran, or an approval request was
 * created and nothing has changed yet.
 */
export const executedOrPending = <T extends z.ZodType>(result: T) =>
  z.discriminatedUnion('outcome', [
    z.object({ outcome: z.literal('EXECUTED'), result }),
    z.object({ outcome: z.literal('PENDING_APPROVAL'), approvalId: IdSchema, expiresAt: IsoDateTimeSchema }),
  ]);

/** One entry of `error.details` when `error.code` is VALIDATION_FAILED. `path` is dot-separated. */
export const ValidationIssueSchema = z.object({ path: z.string(), code: z.string(), message: z.string() });
export type ValidationIssue = z.infer<typeof ValidationIssueSchema>;

/**
 * Every non-2xx response. `code` stays a plain string on the wire so an old client survives a new code; the known codes
 * are in errors.ts. `message` is English and for logs: clients localize by `code`.
 */
export const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
    requestId: z.string(),
  }),
});
export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;
