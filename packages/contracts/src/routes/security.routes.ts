/**
 * Routes of the security domain: health checks, security center (A45), system health (A46). Schemas: ../security.ts.
 *
 * Suspending an account belongs to the user administration, kill switches and scanner keys to the integrations (A32),
 * pausing AI queues to the AI domain. A person's own sessions are in routes/users.routes.ts.
 */
import { z } from 'zod';
import {
  CountryCodeSchema,
  DATE_RANGE_SHAPE,
  IdSchema,
  NoContentSchema,
  idParams,
  pageQuery,
  queryBoolean,
  queryInt,
  queryList,
  sortBy,
  text,
} from '../common';
import {
  DeadLetterStatusSchema,
  MalwareScanStatusSchema,
  RiskFlagKindSchema,
  RiskFlagStatusSchema,
  SecurityEventTypeSchema,
  SecuritySeveritySchema,
  WebhookProcessingStatusSchema,
  WebhookSourceSchema,
} from '../generated/enums';
import { defineRoutes } from '../route';
import {
  DecideRiskFlagRequestSchema,
  HealthCapacitySchema,
  HealthConcurrencySchema,
  HealthDeadLetterPageSchema,
  HealthDeadLetterSchema,
  HealthLiveSchema,
  HealthQueuesSchema,
  HealthReadySchema,
  HealthReportSchema,
  ResetSecurityMfaRequestSchema,
  ResolveHealthDeadLetterRequestSchema,
  RevokeSecuritySessionsRequestSchema,
  RiskFlagDecisionSchema,
  RiskFlagDetailSchema,
  RiskFlagPageSchema,
  SecurityCenterOverviewSchema,
  SecurityLogPageSchema,
  SecurityMfaResetSchema,
  SecurityRevokedSessionsSchema,
  SecurityScanPageSchema,
  SecurityScanReasonRequestSchema,
  SecurityScanSchema,
  SecuritySessionPageSchema,
  SecuritySignInReportSchema,
  SecurityWebhookEventPageSchema,
  SecurityWebhookEventSchema,
  SecurityWebhookSourceListSchema,
  SetRiskRewardHoldRequestSchema,
} from '../security';

const CENTER = { permission: 'security.center' } as const;
const RISK_READ = { permission: ['security.risk.read', 'security.risk.payment.read'] } as const;
const HEALTH = { permission: 'system.health.read' } as const;
const INFRA = { permission: 'platform.infra.manage' } as const;

/** Period of the charts on A46. */
const hours = queryInt(1, 168).default(24);

export const securityRoutes = defineRoutes('security', {
  // ---- health checks ----
  getLiveness: {
    method: 'GET',
    path: '/health/live',
    auth: 'public',
    description: 'The process runs. Used by the platform to restart it',
    response: HealthLiveSchema,
  },
  getReadiness: {
    method: 'GET',
    path: '/health/ready',
    auth: 'public',
    description: 'The process can serve requests: the database answers. Used by the load balancer',
    response: HealthReadySchema,
    errors: ['SERVICE_UNAVAILABLE'],
  },

  // ---- security center ----
  getOverview: {
    method: 'GET',
    path: '/admin/security/overview',
    auth: CENTER,
    description: 'Numbers that need attention, audit chain, scanner state and the latest critical events',
    response: SecurityCenterOverviewSchema,
  },
  listEvents: {
    method: 'GET',
    path: '/admin/security/events',
    auth: CENTER,
    description: 'Security events, newest first',
    query: pageQuery({
      ...DATE_RANGE_SHAPE,
      type: queryList(SecurityEventTypeSchema).optional(),
      severity: queryList(SecuritySeveritySchema).optional(),
      userId: IdSchema.optional(),
      countryCode: CountryCodeSchema.optional(),
    }),
    response: SecurityLogPageSchema,
  },
  getSignInReport: {
    method: 'GET',
    path: '/admin/security/sign-in',
    auth: CENTER,
    description: 'Failed sign-ins by account and network, lockouts and MFA resets',
    query: z.object({ hours }),
    response: SecuritySignInReportSchema,
  },

  // ---- sessions ----
  listSessions: {
    method: 'GET',
    path: '/admin/security/sessions',
    auth: CENTER,
    description: 'Sessions of staff, or of one user. Viewing the sessions of a user is audited',
    query: pageQuery({
      userId: IdSchema.optional(),
      /** Without `userId` only staff sessions are listed. */
      isStaffSession: queryBoolean().optional(),
      activeOnly: queryBoolean().default(true),
      sort: sortBy(['lastSeenAt', 'createdAt'], '-lastSeenAt'),
    }),
    response: SecuritySessionPageSchema,
    audited: true,
  },
  revokeSessions: {
    method: 'POST',
    path: '/admin/security/sessions/revoke',
    auth: { permission: 'security.session.revoke' },
    description: 'End viewer sessions. Staff sessions in the selection refuse the whole request',
    body: RevokeSecuritySessionsRequestSchema,
    response: SecurityRevokedSessionsSchema,
    audited: true,
    errors: ['SELF_TARGET_FORBIDDEN'],
  },
  revokeStaffSessions: {
    method: 'POST',
    path: '/admin/security/staff-sessions/revoke',
    auth: { permission: 'security.staff_session.revoke' },
    description: 'End sessions of staff members. Sessions of an owner: only an owner (BR-860)',
    body: RevokeSecuritySessionsRequestSchema,
    response: SecurityRevokedSessionsSchema,
    audited: true,
    reauth: true,
    errors: ['SELF_TARGET_FORBIDDEN', 'OWNER_PROTECTED'],
  },
  resetMfa: {
    method: 'POST',
    path: '/admin/security/users/:userId/mfa-reset',
    auth: { permission: 'security.mfa.reset' },
    description:
      'Reset the second factor of a viewer; of a staff member only as an owner, else FORBIDDEN. Ends all sessions and tells the person and the owners (BR-860)',
    params: idParams('userId'),
    body: ResetSecurityMfaRequestSchema,
    response: SecurityMfaResetSchema,
    audited: true,
    reauth: true,
    errors: ['MFA_NOT_ENABLED', 'SELF_TARGET_FORBIDDEN', 'OWNER_PROTECTED', 'FORBIDDEN'],
  },

  // ---- risk flags ----
  listRiskFlags: {
    method: 'GET',
    path: '/admin/security/risk-flags',
    auth: RISK_READ,
    description: 'Flags about abuse. Finance sees only those about payments and refunds',
    query: pageQuery({
      kind: queryList(RiskFlagKindSchema).optional(),
      status: queryList(RiskFlagStatusSchema).optional(),
      userId: IdSchema.optional(),
      minScore: queryInt(0, 100).optional(),
      sort: sortBy(['createdAt', 'score'], '-createdAt'),
    }),
    response: RiskFlagPageSchema,
  },
  getRiskFlag: {
    method: 'GET',
    path: '/admin/security/risk-flags/:flagId',
    auth: RISK_READ,
    description: 'Signals, device, timeline and decision of one flag',
    params: idParams('flagId'),
    response: RiskFlagDetailSchema,
  },
  decideRiskFlag: {
    method: 'POST',
    path: '/admin/security/risk-flags/:flagId/decide',
    auth: { permission: 'security.risk.decide' },
    description:
      'Confirm or clear a flag. Held rewards are rejected or credited; a reversal of credited ones waits for a second person (BR-544)',
    params: idParams('flagId'),
    body: DecideRiskFlagRequestSchema,
    response: RiskFlagDecisionSchema,
    idempotent: true,
    audited: true,
    errors: ['INVALID_STATE', 'SELF_TARGET_FORBIDDEN'],
  },
  setRewardHold: {
    method: 'PUT',
    path: '/admin/security/risk-flags/:flagId/reward-hold',
    auth: { permission: 'security.risk.decide' },
    description: 'Hold the rewards of the flagged device, or end the hold (BR-541)',
    params: idParams('flagId'),
    body: SetRiskRewardHoldRequestSchema,
    response: RiskFlagDetailSchema,
    audited: true,
    errors: ['INVALID_STATE', 'SELF_TARGET_FORBIDDEN'],
  },

  // ---- upload scans ----
  listScans: {
    method: 'GET',
    path: '/admin/security/scans',
    auth: CENTER,
    description: 'Uploaded files with their latest scan and quarantine state',
    query: pageQuery({
      verdict: queryList(MalwareScanStatusSchema).optional(),
      isQuarantined: queryBoolean().optional(),
      uploadedById: IdSchema.optional(),
      q: text(1, 100).optional(),
      sort: sortBy(['uploadedAt', 'scannedAt'], '-uploadedAt'),
    }),
    response: SecurityScanPageSchema,
  },
  rescanFile: {
    method: 'POST',
    path: '/admin/security/scans/:assetId/rescan',
    auth: CENTER,
    description: 'Scan a file again with the current signatures',
    params: idParams('assetId'),
    response: SecurityScanSchema,
    status: 202,
    rateLimit: 'heavy',
    audited: true,
    errors: ['INTEGRATION_AWAITING_CONFIGURATION'],
  },
  releaseFile: {
    method: 'POST',
    path: '/admin/security/scans/:assetId/release',
    auth: { permission: 'security.scan.release' },
    description:
      'Release a file that was skipped or could not be scanned. An infected one needs a clean scan first',
    params: idParams('assetId'),
    body: SecurityScanReasonRequestSchema,
    response: SecurityScanSchema,
    audited: true,
    reauth: true,
    errors: ['INVALID_STATE', 'FILE_QUARANTINED'],
  },
  deleteQuarantinedFile: {
    method: 'POST',
    path: '/admin/security/scans/:assetId/delete',
    auth: CENTER,
    description: 'Delete a quarantined file for good. The record of the scan stays',
    params: idParams('assetId'),
    body: SecurityScanReasonRequestSchema,
    response: NoContentSchema,
    status: 204,
    audited: true,
    errors: ['INVALID_STATE'],
  },

  // ---- webhooks ----
  listWebhookSources: {
    method: 'GET',
    path: '/admin/security/webhooks',
    auth: CENTER,
    description: 'Per provider: last verified callback, signature failures and duplicates',
    response: SecurityWebhookSourceListSchema,
  },
  listWebhookEvents: {
    method: 'GET',
    path: '/admin/security/webhooks/events',
    auth: CENTER,
    description: 'Stored callbacks and how their processing went',
    query: pageQuery({
      ...DATE_RANGE_SHAPE,
      source: queryList(WebhookSourceSchema).optional(),
      status: queryList(WebhookProcessingStatusSchema).optional(),
      isSignatureValid: queryBoolean().optional(),
      providerEventId: text(1, 255).optional(),
    }),
    response: SecurityWebhookEventPageSchema,
  },
  replayWebhookEvent: {
    method: 'POST',
    path: '/admin/security/webhooks/events/:eventId/replay',
    auth: INFRA,
    description: 'Process a failed callback again. Handlers are idempotent, so nothing is credited twice',
    params: idParams('eventId'),
    response: SecurityWebhookEventSchema,
    status: 202,
    idempotent: true,
    audited: true,
    errors: ['INVALID_STATE', 'WEBHOOK_SIGNATURE_INVALID'],
  },

  // ---- system health ----
  getSystemHealth: {
    method: 'GET',
    path: '/admin/system/health',
    auth: HEALTH,
    description: 'Components, API latency and errors, database, cache and GPUs',
    query: z.object({ hours }),
    response: HealthReportSchema,
  },
  getConcurrency: {
    method: 'GET',
    path: '/admin/system/concurrency',
    auth: HEALTH,
    description: 'People watching now and over time, by country and platform',
    query: z.object({ hours }),
    response: HealthConcurrencySchema,
  },
  getQueues: {
    method: 'GET',
    path: '/admin/system/queues',
    auth: HEALTH,
    description: 'Depth, age and failures of every background queue',
    response: HealthQueuesSchema,
  },
  getCapacity: {
    method: 'GET',
    path: '/admin/system/capacity',
    auth: HEALTH,
    description: 'Last measured capacity, and labelled estimates for larger audiences (NFR-PERF-13)',
    response: HealthCapacitySchema,
  },
  listDeadLetters: {
    method: 'GET',
    path: '/admin/system/dead-letters',
    auth: HEALTH,
    description: 'Jobs that failed for good and wait for a decision (BR-1231)',
    query: pageQuery({
      queue: text(1, 100).optional(),
      status: DeadLetterStatusSchema.default('OPEN'),
      sort: sortBy(['createdAt'], '-createdAt'),
    }),
    response: HealthDeadLetterPageSchema,
  },
  replayDeadLetter: {
    method: 'POST',
    path: '/admin/system/dead-letters/:deadLetterId/replay',
    auth: INFRA,
    description: 'Queue the job again. A paid AI job keeps its idempotency key and budget check',
    params: idParams('deadLetterId'),
    body: ResolveHealthDeadLetterRequestSchema,
    response: HealthDeadLetterSchema,
    status: 202,
    idempotent: true,
    audited: true,
    errors: ['INVALID_STATE', 'BUDGET_EXCEEDED', 'BUDGET_NOT_SET'],
  },
  discardDeadLetter: {
    method: 'POST',
    path: '/admin/system/dead-letters/:deadLetterId/discard',
    auth: INFRA,
    description: 'Close a failed job without running it again',
    params: idParams('deadLetterId'),
    body: ResolveHealthDeadLetterRequestSchema,
    response: HealthDeadLetterSchema,
    audited: true,
    errors: ['INVALID_STATE'],
  },
});
