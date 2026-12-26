/**
 * Stable error codes. Codes are API contract: never rename or reuse one; add a new one instead.
 * The comment after a group or an entry names the rule that produces it. Amounts of time are always seconds.
 */
import { z } from 'zod';
import { BRAND } from './brand';
import { CoinsSchema, IdSchema, IsoDateTimeSchema, ValidationIssueSchema } from './common';
import { BudgetScopeSchema, LegalDocTypeSchema, ProductionGateSchema } from './generated/enums';

interface ErrorSpec<D extends z.ZodType | undefined = z.ZodType | undefined> {
  readonly status: number;
  /** Default English message. */
  readonly message: string;
  /** Schema of `error.details`, when the code carries any. */
  readonly details: D;
}

function err(status: number, message: string): ErrorSpec<undefined>;
function err<D extends z.ZodType>(status: number, message: string, details: D): ErrorSpec<D>;
function err(status: number, message: string, details?: z.ZodType): ErrorSpec {
  return { status, message, details };
}

const retry = z.object({ retryAfterSeconds: z.int().min(0) });

export const ERRORS = {
  // ---- transport and generic ----
  BAD_REQUEST: err(400, 'The request is malformed'),
  /** The body contains a field the route does not accept, for example a client-supplied credit amount (BR-355). */
  UNKNOWN_FIELD: err(
    400,
    'The request contains a field that is not accepted',
    z.array(ValidationIssueSchema),
  ),
  VALIDATION_FAILED: err(422, 'Request validation failed', z.array(ValidationIssueSchema)),
  UNAUTHORIZED: err(401, 'Authentication required'),
  FORBIDDEN: err(
    403,
    'You do not have permission to perform this action',
    z.object({ permission: z.string().optional() }).optional(),
  ),
  NOT_FOUND: err(404, 'Resource not found', z.object({ resource: z.string() }).optional()),
  CONFLICT: err(409, 'The request conflicts with the current state'),
  UNIQUE_CONSTRAINT: err(409, 'The resource already exists'),
  /** Optimistic locking: the caller edited an older version. */
  VERSION_CONFLICT: err(
    409,
    'Someone else changed this since you opened it',
    z.object({ currentVersion: z.int() }),
  ),
  /** The action is not allowed in the entity's current state. */
  INVALID_STATE: err(
    409,
    'This action is not possible in the current state',
    z.object({ currentState: z.string() }),
  ),
  GONE: err(410, 'This resource no longer exists'),
  PAYLOAD_TOO_LARGE: err(413, 'The request is too large', z.object({ maxBytes: z.int() }).optional()),
  UNSUPPORTED_MEDIA_TYPE: err(415, 'This content type is not supported'),
  APP_UPDATE_REQUIRED: err(
    426,
    'This app version is no longer supported',
    z.object({ minVersion: z.string() }),
  ),
  RATE_LIMITED: err(429, 'Too many requests', retry.optional()), // NFR-SEC-08
  INTERNAL_ERROR: err(500, 'An unexpected error occurred'),
  SERVICE_UNAVAILABLE: err(503, 'The service is temporarily unavailable', retry.optional()),
  /** The adapter exists, the credentials do not (D-007). */
  INTEGRATION_AWAITING_CONFIGURATION: err(
    503,
    'This integration is not configured yet',
    z.object({ integration: z.string() }),
  ),
  /** Feature flag off or kill switch used (ADM-018). */
  FEATURE_DISABLED: err(403, 'This feature is currently turned off', z.object({ feature: z.string() })),
  IDEMPOTENCY_KEY_REQUIRED: err(400, 'An Idempotency-Key header is required'), // BR-354
  IDEMPOTENCY_CONFLICT: err(409, 'This idempotency key was used with a different request'), // BR-354
  CSRF_INVALID: err(403, 'The CSRF token is missing or invalid'), // AUTH-004
  REGION_NOT_SERVED: err(403, `${BRAND.name} is not available in your region`), // J-01 F3

  // ---- accounts and sessions ----
  INVALID_CREDENTIALS: err(401, 'Email or password is incorrect'), // AUTH-002
  LOGIN_THROTTLED: err(429, 'Too many attempts', retry), // AUTH-002, UR-11
  TOKEN_EXPIRED: err(401, 'The access token has expired'),
  REFRESH_TOKEN_INVALID: err(401, 'The session has ended'),
  REFRESH_TOKEN_REUSED: err(401, 'The session was ended for your security'), // AUTH-004
  STAFF_SESSION_EXPIRED: err(401, 'The staff session has expired'), // ROLE-003
  REAUTH_REQUIRED: err(403, 'Confirm your identity to continue', z.object({ maxAgeSeconds: z.int() })), // G-REAUTH
  MFA_ENROLLMENT_REQUIRED: err(403, 'Staff accounts need two-step sign-in'), // ROLE-003
  MFA_CODE_INVALID: err(422, 'The code is not valid'),
  MFA_ALREADY_ENABLED: err(409, 'Two-step sign-in is already on'),
  MFA_NOT_ENABLED: err(409, 'Two-step sign-in is off'),
  MFA_REQUIRED_FOR_STAFF: err(409, 'Staff accounts cannot turn off two-step sign-in'), // ROLE-003
  /** The sign-in ticket of an MFA or device-limit step is unknown, used or expired. Start the sign-in again. */
  SIGN_IN_TICKET_INVALID: err(401, 'The sign-in step has expired'),
  OAUTH_TOKEN_INVALID: err(401, 'The sign-in provider did not confirm this account'),
  /** A password account with this email exists: sign in with the password, then link the provider. */
  OAUTH_LINK_REQUIRED: err(409, 'Sign in with your password to link this provider'),
  OAUTH_ALREADY_LINKED: err(409, `This provider account is linked to another ${BRAND.name} account`),
  LAST_SIGN_IN_METHOD: err(409, 'The last sign-in method cannot be removed'),
  /** Emailed link: unknown, used or expired. The three cases are not distinguished. */
  LINK_INVALID: err(410, 'This link has expired'), // AUTH-001, AUTH-005
  /** Deliberately neutral: never mentions age (BR-1401). */
  REGISTRATION_REFUSED: err(403, 'We cannot create an account right now'),
  PASSWORD_REJECTED: err(
    422,
    'Choose a different password',
    z.object({ reason: z.enum(['TOO_COMMON', 'CONTAINS_EMAIL', 'SAME_AS_CURRENT']) }),
  ),
  EMAIL_NOT_VERIFIED: err(403, 'Verify your email first'),
  ACCOUNT_SUSPENDED: err(403, 'This account is suspended', z.object({ until: IsoDateTimeSchema.nullable() })), // AUTH-008
  ACCOUNT_PENDING_DELETION: err(
    403,
    'This account is scheduled for deletion',
    z.object({ deletionScheduledFor: IsoDateTimeSchema }),
  ), // BR-1430
  LEGAL_ACCEPTANCE_REQUIRED: err(
    403,
    'Accept the updated terms to continue',
    z.object({ documents: z.array(z.object({ docType: LegalDocTypeSchema, version: z.string() })) }),
  ), // BR-1411
  ADULT_REQUIRED: err(403, 'This needs an adult account'), // BR-1403, BR-409
  MERGE_NOT_AVAILABLE: err(409, 'This guest session cannot be merged'), // BR-753
  DATA_EXPORT_TOO_SOON: err(429, 'You can request one export every 7 days', retry), // BR-1432
  LANGUAGE_NOT_SUPPORTED: err(422, 'This language is not available', z.object({ languageCode: z.string() })),

  // ---- access and playback ----
  ENTITLEMENT_REQUIRED: err(
    403,
    'This episode is locked',
    z.object({ status: z.enum(['LOCKED', 'LOCKED_PREMIUM']), requiresAccount: z.boolean() }),
  ), // BR-200, BR-201
  NOT_PUBLISHED: err(404, 'This episode is not available'), // BR-201 step 1
  GEO_BLOCKED: err(403, 'Not available in your current region'), // BR-1340
  RATING_RESTRICTED: err(403, 'Not available for this account'), // BR-1402
  ACCOUNT_RESTRICTED: err(403, 'This account cannot watch right now'), // BR-201 step 4
  STREAM_LIMIT: err(409, 'Too many streams are playing on this account', z.object({ limit: z.int() })), // BR-1421
  PRICE_CHANGED: err(409, 'The price has changed', z.object({ currentPrice: CoinsSchema })), // BR-211
  INSUFFICIENT_COINS: err(402, 'Not enough coins', z.object({ shortfall: CoinsSchema })), // BR-212
  UNLOCK_METHOD_UNAVAILABLE: err(409, 'This episode cannot be unlocked this way'), // BR-110..112
  SEQUENCE_LOCKED: err(409, 'An episode cannot be inserted before a published one'), // BR-100
  /** The plans of the person do not include downloads (`downloadsAllowed`). */
  DOWNLOADS_NOT_IN_PLAN: err(403, 'Downloads come with a plan that includes them'),
  /** Downloads per account and day (`DOWNLOADS_PER_DAY`). */
  DOWNLOAD_LIMIT_REACHED: err(
    429,
    'You have reached the download limit for today',
    z.object({ limit: z.int(), retryAfterSeconds: z.int().min(0) }),
  ),

  // ---- wallet and rewards ----
  WALLET_FROZEN: err(423, 'The wallet is temporarily locked'), // BR-358
  CLAIM_NOT_OPEN: err(409, 'The next claim is not open yet', z.object({ opensAt: IsoDateTimeSchema })), // BR-454, BR-456
  DEVICE_ALREADY_CLAIMED: err(409, 'This device already claimed today'), // BR-456
  EARN_CAP_REACHED: err(409, 'You reached the daily earning limit'), // BR-460, BR-515
  TZ_CHANGE_LIMIT: err(409, 'The time zone was changed recently', z.object({ allowedAt: IsoDateTimeSchema })), // BR-453
  TASK_NOT_COMPLETED: err(409, 'This task is not complete yet'), // BR-462
  TASK_CLAIM_CLOSED: err(409, 'This reward can no longer be claimed'), // BR-463, BR-464
  /** Generic on purpose: fraud signals are not disclosed (BR-545). */
  REWARDS_UNAVAILABLE: err(403, 'Rewards are not available right now'),
  PROMO_CODE_INVALID: err(422, 'This code is not valid'), // BR-221
  PROMO_ALREADY_REDEEMED: err(409, 'You already used this code'), // BR-221
  PROMO_NOT_ELIGIBLE: err(409, 'This code is not available for your account'), // BR-221
  PROMO_EXHAUSTED: err(409, 'This promotion has ended'), // BR-225
  PROMO_RATE_LIMIT: err(429, 'Too many attempts', retry), // BR-221
  REFERRAL_CODE_INVALID: err(422, 'This referral code is not valid'),
  REFERRAL_NOT_ELIGIBLE: err(409, 'This referral code cannot be used on your account'), // BR-470..475

  // ---- advertising ----
  /** The limit counts unlocks of the account over all devices and platforms (BR-216). */
  REWARD_LIMIT_REACHED: err(
    429,
    'You have used all rewarded unlocks for now. You can still use coins or a subscription',
    z.object({
      period: z.enum(['DAY', 'WEEK', 'TITLE']),
      limit: z.int().min(0),
      used: z.int().min(0),
      resetsAt: IsoDateTimeSchema,
    }),
  ),
  /** The person can watch already, so no ad is needed (BR-219). */
  ALREADY_ENTITLED: err(409, 'You already have access', z.object({ until: IsoDateTimeSchema.nullable() })),
  AD_NOT_ELIGIBLE: err(403, 'Rewarded ads are not available'), // BR-501
  AD_CAP_HOURLY: err(429, 'Hourly limit reached', retry), // BR-510
  AD_CAP_DAILY: err(429, 'Daily limit reached', retry), // BR-510, BR-511
  AD_COOLDOWN: err(429, 'Wait a moment before the next ad', retry), // BR-510
  SESSION_IN_PROGRESS: err(409, 'Another rewarded ad is in progress', z.object({ adSessionId: IdSchema })), // BR-516

  // ---- payments and premium ----
  PRODUCT_NOT_AVAILABLE: err(409, 'This product is not available'), // BR-402, BR-408, BR-413
  PURCHASE_NOT_VERIFIED: err(422, 'The purchase could not be verified'), // BR-401
  PURCHASE_LIMIT_REACHED: err(429, 'The daily purchase limit is reached', retry), // BR-409
  PURCHASES_BLOCKED: err(403, 'Web purchases are blocked on this account'), // BR-713, BR-720
  WITHDRAWAL_ACK_REQUIRED: err(422, 'Confirm immediate delivery to continue'), // BR-410
  RENEWAL_CONSENT_REQUIRED: err(422, 'Accept the renewal terms to continue'), // BR-626
  SUBSCRIPTION_BOUND_TO_OTHER_ACCOUNT: err(409, `This subscription belongs to another ${BRAND.name} account`), // BR-404, BR-624
  REFUND_NOT_ELIGIBLE: err(409, 'This purchase cannot be refunded automatically'), // BR-723

  // ---- production, AI, media ----
  GATE_NOT_PASSED: err(409, 'An approval is missing', z.object({ gate: ProductionGateSchema })), // BR-1000, BR-1001
  BUDGET_NOT_SET: err(409, 'No AI budget is set', z.object({ scope: BudgetScopeSchema })), // BR-1201
  BUDGET_EXCEEDED: err(409, 'The AI budget is used up', z.object({ scope: BudgetScopeSchema })), // BR-1203
  /** Too many jobs in one action, or too many manual retries of one scene (BR-1228, BR-1232). */
  GENERATION_LIMIT_REACHED: err(409, 'The generation limit is reached', z.object({ limit: z.int() })),
  MODEL_NOT_ELIGIBLE: err(409, 'No eligible model is available', z.object({ reasons: z.array(z.string()) })), // BR-1241
  // BR-1330..1332. `word`: what was found, as it stands in the text.
  PROMPT_BLOCKED: err(
    422,
    'This prompt is not allowed',
    z.object({ rule: z.string(), word: z.string().optional() }),
  ),
  CONSENT_RECORD_REQUIRED: err(409, 'A consent or release record is missing'), // BR-1331, BR-1335, BR-1109
  IDENTITY_LOCKED: err(409, 'A locked character identity cannot be changed'), // UR-03
  UPLOAD_REJECTED: err(422, 'The file was rejected', z.object({ reason: z.string() })),
  FILE_QUARANTINED: err(409, 'The file is quarantined'),

  // ---- governance, trust, growth ----
  SELF_APPROVAL_FORBIDDEN: err(403, 'You cannot approve your own request'), // BR-854, ROLE-005
  SELF_TARGET_FORBIDDEN: err(403, 'You cannot do this on your own account'), // BR-854
  APPROVAL_CLOSED: err(409, 'This request was already decided or has expired'), // BR-853
  /** The approved content changed, so the approval no longer applies (BR-1003, UR-06). */
  APPROVAL_VOID: err(409, 'The content changed after it was approved'),
  LAST_OWNER: err(409, 'The last owner cannot be removed'), // ROLE-002
  /** Only an owner may change roles, sessions or sign-in of an account that holds the owner role (BR-860). */
  OWNER_PROTECTED: err(403, 'Only an owner can do this to an owner account'),
  SYSTEM_ROLE_READ_ONLY: err(409, 'System roles cannot be edited'), // A04
  REPORT_LIMIT: err(429, 'You sent many reports today', retry), // BR-1315, SOC-004
  SOCIAL_ACCOUNT_NOT_CONNECTED: err(409, 'This social account is not connected'), // A37
  LINK_TARGET_NOT_ALLOWED: err(422, `Links can only point to ${BRAND.name} pages`), // UR-14
  EXPERIMENT_LOCKED: err(409, 'A running experiment cannot be changed'), // UR-09
  WEBHOOK_SIGNATURE_INVALID: err(400, 'The signature could not be verified'), // NFR-SEC-05
} as const satisfies Record<string, ErrorSpec>;

export type ErrorCode = keyof typeof ERRORS;

/** Type of `error.details` for a code; undefined when the code has none. */
export type ErrorDetails<C extends ErrorCode> = (typeof ERRORS)[C]['details'] extends infer D
  ? D extends z.ZodType
    ? z.infer<D>
    : undefined
  : never;

export const isErrorCode = (code: string): code is ErrorCode => Object.hasOwn(ERRORS, code);

/** Code for a framework error that only has an HTTP status (body parser, router, throttler). */
export function errorCodeForStatus(status: number): ErrorCode {
  switch (status) {
    case 401:
      return 'UNAUTHORIZED';
    case 403:
      return 'FORBIDDEN';
    case 404:
      return 'NOT_FOUND';
    case 409:
      return 'CONFLICT';
    case 410:
      return 'GONE';
    case 413:
      return 'PAYLOAD_TOO_LARGE';
    case 415:
      return 'UNSUPPORTED_MEDIA_TYPE';
    case 422:
      return 'VALIDATION_FAILED';
    case 429:
      return 'RATE_LIMITED';
    case 503:
      return 'SERVICE_UNAVAILABLE';
    default:
      return status >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST';
  }
}
