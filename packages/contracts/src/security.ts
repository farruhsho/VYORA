/**
 * Security center: sessions, sign-in activity, risk flags, upload scans, system health.
 * Schemas for routes/security.routes.ts. Name prefixes: Security*, Risk*, Health*. Conventions: README.md.
 *
 * Screens: A45 security center, A46 system health. Addresses, tokens and stored hashes never leave the server: `*Ref`
 * fields are short labels made for display, equal for the same source and useless outside the security center.
 */
import { z } from 'zod';
import {
  CountryCodeSchema,
  IdSchema,
  IsoDateTimeSchema,
  OVERRIDE_REASON_SHAPE,
  pageOf,
  text,
} from './common';
import {
  ClientPlatformSchema,
  DeadLetterStatusSchema,
  MalwareScanStatusSchema,
  MediaKindSchema,
  MediaStatusSchema,
  MetricBasisSchema,
  RiskFlagKindSchema,
  RiskFlagStatusSchema,
  SecurityEventTypeSchema,
  SecuritySeveritySchema,
  SessionRevokeReasonSchema,
  StoreEnvironmentSchema,
  WebhookProcessingStatusSchema,
  WebhookSourceSchema,
} from './generated/enums';

const person = z.object({ id: IdSchema, displayName: z.string() });
const count = z.int().min(0);
const ratio = z.number().min(0).max(1);
const reason = text(10, 1000);

// ---- events ------------------------------------------------------------------------------------

export const SecurityLogItemSchema = z.object({
  id: IdSchema,
  occurredAt: IsoDateTimeSchema,
  type: SecurityEventTypeSchema,
  severity: SecuritySeveritySchema,
  user: person.nullable(),
  sessionId: IdSchema.nullable(),
  deviceId: IdSchema.nullable(),
  /** Source network. */
  networkRef: z.string().nullable(),
  countryCode: CountryCodeSchema.nullable(),
  userAgent: z.string().nullable(),
  route: z.string().nullable(),
  requestId: z.string().nullable(),
  /** Facts behind the event, already cleaned of personal data. */
  signals: z.record(z.string(), z.unknown()).nullable(),
});
export type SecurityLogItem = z.infer<typeof SecurityLogItemSchema>;
export const SecurityLogPageSchema = pageOf(SecurityLogItemSchema);

export const SecurityCenterOverviewSchema = z.object({
  staffWithoutMfa: count,
  /** Accounts that cannot sign in now because of failed attempts. */
  lockedSignIns: count,
  openRiskFlags: count,
  infectedFiles: count,
  openDeadLetters: count,
  /** Last check of the hash chain of the audit log. Null until the first run. */
  auditChain: z
    .object({
      isIntact: z.boolean(),
      verifiedAt: IsoDateTimeSchema,
      firstBrokenEntryId: z.string().nullable(),
    })
    .nullable(),
  /**
   * AWAITING_CONFIGURATION: files stay NOT_SCANNED and external uploads are refused. UNKNOWN: a scanner is configured
   * but no file was scanned yet, so nothing proves that it answers.
   */
  uploadScanner: z.object({
    status: z.enum(['OK', 'DOWN', 'AWAITING_CONFIGURATION', 'UNKNOWN']),
    engine: z.string().nullable(),
    signatureVersion: z.string().nullable(),
  }),
  /** Security events of the last 7 days with HIGH or CRITICAL severity, newest first (at most 10). */
  latestCriticalEvents: z.array(SecurityLogItemSchema),
  /** Security events by type and severity: the last 24 hours and the last 7 days. Types without events are left out. */
  eventCounts: z.array(
    z.object({ type: SecurityEventTypeSchema, severity: SecuritySeveritySchema, last24Hours: count, last7Days: count }),
  ),
});
export type SecurityCenterOverview = z.infer<typeof SecurityCenterOverviewSchema>;

/** Failed attempts per hour, and the accounts and networks behind most of them. */
export const SecuritySignInReportSchema = z.object({
  from: IsoDateTimeSchema,
  to: IsoDateTimeSchema,
  series: z.array(z.object({ hour: IsoDateTimeSchema, succeeded: count, failed: count, throttled: count })),
  topAccounts: z.array(
    z.object({
      /** Null when the attempts used an address without an account; only `accountRef` tells them apart. */
      user: person.nullable(),
      accountRef: z.string(),
      failed: count,
      lockedUntil: IsoDateTimeSchema.nullable(),
      lastAttemptAt: IsoDateTimeSchema,
    }),
  ),
  topNetworks: z.array(
    z.object({
      networkRef: z.string(),
      countryCode: CountryCodeSchema.nullable(),
      failed: count,
      distinctAccounts: count,
      lastAttemptAt: IsoDateTimeSchema,
    }),
  ),
  mfaResets: z.array(
    z.object({ user: person, resetBy: person.nullable(), reason: z.string(), at: IsoDateTimeSchema }),
  ),
});
export type SecuritySignInReport = z.infer<typeof SecuritySignInReportSchema>;

// ---- sessions ----------------------------------------------------------------------------------

export const SecuritySessionSchema = z.object({
  id: IdSchema,
  user: person,
  isStaffSession: z.boolean(),
  /** The session that makes this request. It cannot be revoked here. */
  isCurrent: z.boolean(),
  clientType: ClientPlatformSchema,
  deviceName: z.string().nullable(),
  countryCode: CountryCodeSchema.nullable(),
  mfaVerifiedAt: IsoDateTimeSchema.nullable(),
  flags: z.array(z.enum(['REFRESH_TOKEN_REUSED', 'NEW_COUNTRY', 'NEW_DEVICE'])),
  createdAt: IsoDateTimeSchema,
  lastSeenAt: IsoDateTimeSchema,
  expiresAt: IsoDateTimeSchema,
  revokedAt: IsoDateTimeSchema.nullable(),
  revokeReason: SessionRevokeReasonSchema.nullable(),
});
export type SecuritySession = z.infer<typeof SecuritySessionSchema>;
export const SecuritySessionPageSchema = pageOf(SecuritySessionSchema);

/** Chosen sessions, or every session of one person. */
export const RevokeSecuritySessionsRequestSchema = z.discriminatedUnion('scope', [
  z.strictObject({ scope: z.literal('SESSIONS'), sessionIds: z.array(IdSchema).min(1).max(100), reason }),
  z.strictObject({ scope: z.literal('USER'), userId: IdSchema, reason }),
]);
export type RevokeSecuritySessionsRequest = z.infer<typeof RevokeSecuritySessionsRequestSchema>;

export const SecurityRevokedSessionsSchema = z.object({ revokedCount: count });
export type SecurityRevokedSessions = z.infer<typeof SecurityRevokedSessionsSchema>;

/**
 * Only after somebody checked who asks. Ends all sessions and tells the person. A viewer then signs in without a second
 * factor. An account with a staff role can be reset only by an owner, and keeps two steps: `oneTimeCode` is its only
 * recovery code. The owner hands it over in person, so a stolen mailbox with a new password is not enough to sign in.
 */
export const ResetSecurityMfaRequestSchema = z.strictObject(OVERRIDE_REASON_SHAPE);
export type ResetSecurityMfaRequest = z.infer<typeof ResetSecurityMfaRequestSchema>;
export const SecurityMfaResetSchema = SecurityRevokedSessionsSchema.extend({
  /** Shown once and stored only as a hash. Null for a viewer. */
  oneTimeCode: z.string().nullable(),
});
export type SecurityMfaReset = z.infer<typeof SecurityMfaResetSchema>;

// ---- risk flags --------------------------------------------------------------------------------

export const RiskFlagSummarySchema = z.object({
  id: IdSchema,
  kind: RiskFlagKindSchema,
  status: RiskFlagStatusSchema,
  user: person.nullable(),
  deviceId: IdSchema.nullable(),
  /** Risk score at the time of the flag (BR-541); null for kinds without one. */
  score: z.int().min(0).max(100).nullable(),
  createdAt: IsoDateTimeSchema,
  resolvedAt: IsoDateTimeSchema.nullable(),
});
export type RiskFlagSummary = z.infer<typeof RiskFlagSummarySchema>;
export const RiskFlagPageSchema = pageOf(RiskFlagSummarySchema);

export const RiskFlagDetailSchema = RiskFlagSummarySchema.extend({
  /** What raised the flag. `points` add up to the score. */
  signals: z.array(
    z.object({
      code: z.string(),
      points: z.int().nullable(),
      detail: z.string().nullable(),
    }),
  ),
  /** Null for flags about an account only. */
  device: z
    .object({
      id: IdSchema,
      platform: ClientPlatformSchema,
      riskScore: z.int().min(0).max(100),
      /** Accounts seen on the device in 30 days (BR-542). */
      accountCount: count,
      rewardsBlockedUntil: IsoDateTimeSchema.nullable(),
    })
    .nullable(),
  timeline: z.array(z.object({ at: IsoDateTimeSchema, text: z.string() })),
  /** Reward credits still reversible: never more than the bonus coins left in the wallet (BR-544). */
  reversibleRewardCoins: count,
  resolvedBy: person.nullable(),
  resolution: z.string().nullable(),
});
export type RiskFlagDetail = z.infer<typeof RiskFlagDetailSchema>;

export const DecideRiskFlagRequestSchema = z.strictObject({
  status: RiskFlagStatusSchema.extract(['CONFIRMED', 'CLEARED']),
  resolution: reason,
  /** With CONFIRMED on reward fraud: ask for the reversal of the credited rewards. */
  reverseRewards: z.boolean().default(false),
});
export type DecideRiskFlagRequest = z.infer<typeof DecideRiskFlagRequestSchema>;

export const RiskFlagDecisionSchema = z.object({
  flag: RiskFlagDetailSchema,
  /** The reversal waits for a second person (BR-853); no coins have moved yet. Null when none was asked for. */
  reversalApprovalId: IdSchema.nullable(),
});
export type RiskFlagDecision = z.infer<typeof RiskFlagDecisionSchema>;

/** Stops reward credits of the flagged device, at most 30 days ahead (BR-541). `until: null` ends the hold. */
export const SetRiskRewardHoldRequestSchema = z.strictObject({
  until: IsoDateTimeSchema.nullable(),
  reason,
});
export type SetRiskRewardHoldRequest = z.infer<typeof SetRiskRewardHoldRequestSchema>;

// ---- upload scans ------------------------------------------------------------------------------

/** One uploaded file with its latest scan. */
export const SecurityScanSchema = z.object({
  assetId: IdSchema,
  kind: MediaKindSchema,
  mediaStatus: MediaStatusSchema,
  originalFilename: z.string().nullable(),
  uploadedBy: person.nullable(),
  projectId: IdSchema.nullable(),
  sizeBytes: z.int().nullable(),
  declaredMimeType: z.string().nullable(),
  /** Type found in the bytes. A difference to the declared one is a warning sign. */
  detectedMimeType: z.string(),
  verdict: MalwareScanStatusSchema,
  isQuarantined: z.boolean(),
  threatName: z.string().nullable(),
  detail: z.string().nullable(),
  engine: z.string().nullable(),
  engineVersion: z.string().nullable(),
  signatureVersion: z.string().nullable(),
  scannedAt: IsoDateTimeSchema.nullable(),
  uploadedAt: IsoDateTimeSchema,
});
export type SecurityScan = z.infer<typeof SecurityScanSchema>;
export const SecurityScanPageSchema = pageOf(SecurityScanSchema);

export const SecurityScanReasonRequestSchema = z.strictObject({ reason });
export type SecurityScanReasonRequest = z.infer<typeof SecurityScanReasonRequestSchema>;

// ---- webhooks ----------------------------------------------------------------------------------

export const SecurityWebhookSourceSchema = z.object({
  source: WebhookSourceSchema,
  /** AI or email provider; null for the sources with one provider. */
  providerKey: z.string().nullable(),
  isConfigured: z.boolean(),
  lastVerifiedAt: IsoDateTimeSchema.nullable(),
  last24Hours: z.object({
    received: count,
    /** Refused signatures, from the security events, which keep one row per minute and network: a lower bound. */
    signatureFailures: count,
    /** Null: repeated callbacks are answered and not stored, so nothing counts them yet. */
    duplicatesIgnored: count.nullable(),
    failed: count,
  }),
  /** Events that used up their retries and wait for a person. */
  dead: count,
});
export type SecurityWebhookSource = z.infer<typeof SecurityWebhookSourceSchema>;
export const SecurityWebhookSourceListSchema = z.object({ items: z.array(SecurityWebhookSourceSchema) });

/** The stored payload is not part of the answer: it can hold personal and payment data. */
export const SecurityWebhookEventSchema = z.object({
  id: IdSchema,
  source: WebhookSourceSchema,
  providerKey: z.string().nullable(),
  providerEventId: z.string(),
  eventType: z.string().nullable(),
  environment: StoreEnvironmentSchema.nullable(),
  isTest: z.boolean(),
  isSignatureValid: z.boolean(),
  status: WebhookProcessingStatusSchema,
  attempts: count,
  lastError: z.string().nullable(),
  nextAttemptAt: IsoDateTimeSchema.nullable(),
  receivedAt: IsoDateTimeSchema,
  processedAt: IsoDateTimeSchema.nullable(),
});
export type SecurityWebhookEvent = z.infer<typeof SecurityWebhookEventSchema>;
export const SecurityWebhookEventPageSchema = pageOf(SecurityWebhookEventSchema);

// ---- system health -----------------------------------------------------------------------------

/** Liveness and readiness for the load balancer. A failing dependency answers 503 SERVICE_UNAVAILABLE. */
export const HealthLiveSchema = z.object({ status: z.literal('ok') });
export type HealthLive = z.infer<typeof HealthLiveSchema>;
export const HealthReadySchema = z.object({ status: z.literal('ok'), database: z.literal('ok') });
export type HealthReady = z.infer<typeof HealthReadySchema>;

/** UNKNOWN = no sample for more than two minutes. It is never shown as OK. */
export const HealthStatusSchema = z.enum(['OK', 'DEGRADED', 'DOWN', 'UNKNOWN', 'AWAITING_CONFIGURATION']);
export type HealthStatus = z.infer<typeof HealthStatusSchema>;

export const HealthComponentSchema = z.object({
  component: z.enum([
    'API',
    'DATABASE',
    'PLAYBACK_CDN',
    'MEDIA_WORKERS',
    'AI_WORKERS',
    'SCHEDULER',
    'STORAGE',
    'EMAIL',
    'PAYMENTS',
  ]),
  status: HealthStatusSchema,
  lastHeartbeatAt: IsoDateTimeSchema.nullable(),
  detail: z.string().nullable(),
});
export type HealthComponent = z.infer<typeof HealthComponentSchema>;

/** Every number is null while nothing measures it: the screen says "No samples yet" and never shows a zero instead. */
export const HealthReportSchema = z.object({
  asOf: IsoDateTimeSchema,
  components: z.array(HealthComponentSchema),
  /** AI work was paused to protect viewers. */
  isOverloadProtectionActive: z.boolean(),
  api: z.object({
    requestsPerSecond: z.number().min(0).nullable(),
    p50Ms: z.number().min(0).nullable(),
    p95Ms: z.number().min(0).nullable(),
    p99Ms: z.number().min(0).nullable(),
    errorRate: ratio.nullable(),
    series: z.array(
      z.object({
        at: IsoDateTimeSchema,
        requestsPerSecond: z.number().min(0),
        p95Ms: z.number().min(0),
        errorRate: ratio,
      }),
    ),
  }),
  database: z.object({
    connectionsUsed: count.nullable(),
    connectionsLimit: count.nullable(),
    /** Statement text without parameter values. */
    slowestQueries: z.array(z.object({ statement: z.string(), meanMs: z.number().min(0), callCount: count })),
    replicationLagSeconds: z.number().min(0).nullable(),
    lastBackupAt: IsoDateTimeSchema.nullable(),
  }),
  cacheHitRatio: ratio.nullable(),
  /** One entry per local worker that reports its card; empty otherwise. */
  gpus: z.array(
    z.object({
      workerName: z.string(),
      name: z.string(),
      utilization: ratio.nullable(),
      memoryUsedMb: count.nullable(),
      memoryTotalMb: count.nullable(),
      reportedAt: IsoDateTimeSchema,
    }),
  ),
});
export type HealthReport = z.infer<typeof HealthReportSchema>;

/** Concurrent viewer = a live playback lease: heartbeat every 30 s, ends after 60 s without one (BR-1421). */
export const HealthConcurrencySchema = z.object({
  asOf: IsoDateTimeSchema.nullable(),
  current: count.nullable(),
  peak: z.object({ viewers: count, at: IsoDateTimeSchema }).nullable(),
  guests: count.nullable(),
  registered: count.nullable(),
  byCountry: z.array(z.object({ countryCode: CountryCodeSchema.nullable(), viewers: count })),
  byPlatform: z.array(z.object({ platform: ClientPlatformSchema, viewers: count })),
  series: z.array(z.object({ at: IsoDateTimeSchema, viewers: count })),
});
export type HealthConcurrency = z.infer<typeof HealthConcurrencySchema>;

export const HealthQueuesSchema = z.object({
  asOf: IsoDateTimeSchema,
  queues: z.array(
    z.object({
      name: z.string(),
      /** Media and AI work is shown apart from the queues viewers depend on. */
      group: z.enum(['VIEWER', 'MEDIA', 'AI', 'OTHER']),
      isPaused: z.boolean(),
      waiting: count,
      running: count,
      failed: count,
      deadLetter: count,
      oldestWaitingSince: IsoDateTimeSchema.nullable(),
    }),
  ),
});
export type HealthQueues = z.infer<typeof HealthQueuesSchema>;

export const HealthCapacitySchema = z.object({
  /** Result of the last load test that really ran. Null = "Not measured yet". */
  lastLoadTest: z
    .object({
      ranAt: IsoDateTimeSchema,
      commit: z.string(),
      scenario: z.string(),
      concurrentUsers: count,
      requestsPerSecond: z.number().min(0),
      p95Ms: z.number().min(0),
      errorRate: ratio,
      bottleneck: z.string().nullable(),
      reportUrl: z.string().nullable(),
    })
    .nullable(),
  /** Model figures for 10k, 100k and 1M users. Only a load test may be MEASURED. */
  estimates: z.array(
    z.object({
      concurrentUsers: count,
      basis: MetricBasisSchema,
      summary: z.string(),
      assumptions: z.array(z.string()),
    }),
  ),
});
export type HealthCapacity = z.infer<typeof HealthCapacitySchema>;

// ---- dead letters ------------------------------------------------------------------------------

/** Job that used up its retries. Nothing replays it without a person (BR-1231). */
export const HealthDeadLetterSchema = z.object({
  id: IdSchema,
  queue: z.string(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  attempts: count,
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  status: DeadLetterStatusSchema,
  createdAt: IsoDateTimeSchema,
  resolvedAt: IsoDateTimeSchema.nullable(),
  resolvedBy: person.nullable(),
  resolutionNote: z.string().nullable(),
  replayedJobId: z.string().nullable(),
});
export type HealthDeadLetter = z.infer<typeof HealthDeadLetterSchema>;
export const HealthDeadLetterPageSchema = pageOf(HealthDeadLetterSchema);

export const ResolveHealthDeadLetterRequestSchema = z.strictObject({ note: reason });
export type ResolveHealthDeadLetterRequest = z.infer<typeof ResolveHealthDeadLetterRequestSchema>;
