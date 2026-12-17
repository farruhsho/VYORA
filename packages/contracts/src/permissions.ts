/**
 * Single source of staff permissions, roles and the default role -> permission matrix.
 * The seed writes these into `permissions`, `roles` and `role_permissions`; the running system reads the database, so the
 * owner can edit the derived roles (ADM-006). The API denies by default (NFR-SEC-01).
 *
 * Brief 6: reward limits, payment and advertising providers, coin and plan prices, monetization rules, full financial
 * reports and the approval of sensitive finance actions belong to the owner alone. Those keys are `ownerOnly` and
 * `sensitive`; a role editor cannot hand them out, and every route behind them re-authenticates and writes an audit record.
 *
 * `row` is the numbered row of PRD 2.2 (13-39) and NAVIGATION 8.6 (40-51). Rows 1-12 are viewer capabilities, not
 * staff permissions: the route's auth level, the access resolver and the minor profile decide them.
 *
 * How the matrix letters map to keys:
 *   Y  the key (for ownable permissions the `:any` key)
 *   O  an `ownable` permission held without `:any`: only resources the person owns or is a member of
 *   R  a separate `.read` key
 *   L  the key plus `fourEyes`: above the configured limit the service creates an approval request (BR-853)
 */
import { z } from 'zod';
import type { ApprovalAction } from './generated/enums';

interface PermissionSpec {
  readonly row: number | null;
  readonly description: string;
  /** Held as `key` for own or assigned resources, as `key:any` for every resource. */
  readonly ownable?: true;
  /** Needs a fresh re-authentication (G-REAUTH). */
  readonly sensitive?: true;
  /** Some or all uses need a second approver (BR-853, BR-1103, BR-1506). */
  readonly fourEyes?: true;
  /** Held by the role `owner` only; may not be added to any other role. */
  readonly ownerOnly?: true;
}

export const PERMISSIONS = {
  // ---- content and monetization config ----
  'content.preview': {
    row: 4,
    ownable: true,
    description: 'Play locked, premium and unpublished episodes in the review player (BR-206)',
  },
  'content.edit': {
    row: 21,
    ownable: true,
    description: 'Upload videos and edit series, episodes, metadata, posters and trailers',
  },
  'content.taxonomy.edit': { row: 21, description: 'Edit genres, categories, collections and home rails' },
  'content.publish': { row: 19, description: 'Approve, schedule and publish episodes (gate G8)' },
  'content.unpublish': { row: 20, description: 'Take content offline (emergency takedown)' },
  'content.remove': {
    row: 20,
    sensitive: true,
    description: 'Remove an episode permanently, which refunds coin unlocks (BR-260)',
  },
  'economy.config.read': { row: 22, description: 'View access rules, prices, rewards, plans and promotions' },
  'economy.config.edit': {
    row: 22,
    sensitive: true,
    ownerOnly: true,
    description:
      'Change monetization rules: access tier, free episodes, episode and film prices, rewards, promotions',
  },
  'economy.price.edit': {
    row: 22,
    sensitive: true,
    ownerOnly: true,
    description: 'Change coin packs, subscription plans, their prices and the web purchase limits',
  },
  'economy.reward_limit.edit': {
    row: 22,
    sensitive: true,
    ownerOnly: true,
    description:
      'Change the rules of rewarded unlocks: limits, reset time zone, duration, eligibility (BR-217)',
  },

  // ---- creator studio ----
  'studio.project.create': { row: 13, description: 'Create a production project' },
  'studio.project.read': { row: 14, ownable: true, description: 'View a project and its generation history' },
  'studio.project.edit': {
    row: 14,
    ownable: true,
    description: 'Edit project, Story Bible, script, scenes, characters, timeline and subtitles',
  },
  'studio.generate': {
    row: 15,
    ownable: true,
    description: 'Start AI generation and render jobs within the budget',
  },
  'studio.gate.decide': {
    row: 16,
    ownable: true,
    description: 'Approve script, characters, storyboard, scenes (G1-G4)',
  },
  'characters.identity.lock': {
    row: 16,
    ownable: true,
    description: 'Approve, lock or supersede a character identity version (UR-03)',
  },
  'quality.review.decide': { row: 16, ownable: true, description: 'Decide quality director reviews' },
  'quality.premium.start': {
    row: 15,
    ownable: true,
    description: 'Start premium generation of approved drafts',
  },
  'localization.approve': { row: 17, ownable: true, description: 'Approve a language version (G7)' },
  'localization.auto_publish.edit': {
    row: 17,
    fourEyes: true,
    ownerOnly: true,
    description: 'Enable auto-publish for a series, language and track type (BR-1103)',
  },
  'studio.publication.submit': { row: 18, ownable: true, description: 'Submit an episode for publication' },
  'studio.rights.verify': { row: 19, description: 'Verify the rights and compliance checklist (G6)' },

  // ---- trust and safety ----
  'moderation.case.manage': { row: 23, description: 'Review reports, decide cases and appeals' },
  'moderation.copyright.manage': {
    row: 24,
    description: 'Handle copyright notices, counter-notices and strikes',
  },
  'rights.record.manage': {
    row: 24,
    description: 'Maintain rights records, voice consents and likeness releases (BR-1015, BR-1335)',
  },

  // ---- people ----
  'users.read': { row: 25, description: 'Search users and guests and view profiles (PII-minimized)' },
  'users.suspend': { row: 26, description: 'Suspend and restore accounts' },
  'users.privacy.manage': {
    row: null,
    description: 'Handle data export, deletion and correction requests (NFR-PRIV-06)',
  },
  'users.support.manage': {
    row: null,
    description: 'Answer support tickets and send password resets (PROF-005)',
  },
  'roles.manage': {
    row: 27,
    sensitive: true,
    fourEyes: true,
    ownerOnly: true,
    description: 'Assign roles and edit derived roles (ROLE-002)',
  },

  // ---- wallet overrides and finance ----
  'finance.user_billing.read': {
    row: 28,
    description: "View a user's wallet ledger, subscriptions and payments",
  },
  'wallet.coins.adjust': { row: 29, fourEyes: true, description: 'Grant, deduct and reverse coins' },
  'access.unlock.grant': { row: 29, fourEyes: true, description: 'Grant episode or series access' },
  'access.unlock.revoke': {
    row: 29,
    fourEyes: true,
    description: 'Revoke an unlock for fraud or legal reasons (BR-856)',
  },
  'premium.comp.grant': {
    row: 29,
    fourEyes: true,
    description: 'Grant or revoke complimentary premium (BR-612)',
  },
  'finance.refund.manage': {
    row: 30,
    sensitive: true,
    fourEyes: true,
    description: 'Process web refunds and record chargebacks',
  },
  'finance.operations.read': {
    row: 31,
    description: 'View settlements, bank lines, expense records, exchange rates and reconciliation',
  },
  'finance.operations.export': {
    row: 31,
    sensitive: true,
    description: 'Export payments, refunds, settlements, bank lines and expense records for the accountant',
  },
  'finance.report.read': {
    row: 31,
    sensitive: true,
    ownerOnly: true,
    description:
      'View the full financial reports: revenue, cash flow, profit, margins and the owner overview',
  },
  'finance.report.export': {
    row: 31,
    sensitive: true,
    ownerOnly: true,
    description: 'Export the full financial reports',
  },
  'finance.approval.decide': {
    row: 30,
    sensitive: true,
    ownerOnly: true,
    fourEyes: true,
    description:
      'Approve sensitive finance actions: large refunds and grants, reversals, corrections (BR-853)',
  },
  'finance.expense.record': { row: 31, description: 'Record invoices and other costs' },
  'finance.reconciliation.manage': {
    row: 31,
    description:
      'Import settlement reports and bank statements, run reconciliations and resolve mismatches (BR-358, BR-892)',
  },

  // ---- AI gateway ----
  'ai.registry.read': { row: 32, description: 'View providers, models, routing and health' },
  'ai.registry.edit': { row: 32, description: 'Edit providers, models, prices, routing and fallbacks' },
  'ai.credential.manage': {
    row: 32,
    sensitive: true,
    ownerOnly: true,
    description: 'Create, rotate and revoke provider API keys (write-only)',
  },
  'ai.budget.read': { row: 33, ownable: true, description: 'View AI budgets and spend' },
  'ai.budget.edit': {
    row: 33,
    sensitive: true,
    ownerOnly: true,
    description: 'Set AI budgets and cost limits (BR-1201)',
  },
  'ai.spend.approve': {
    row: 33,
    ownable: true,
    description: 'Approve jobs above the cost threshold (BR-1204)',
  },
  'ai.queue.manage': {
    row: 34,
    ownable: true,
    description: 'Pause, resume, cancel, retry and re-prioritize AI jobs',
  },
  'ai.prompt.read': { row: 35, description: 'View prompt templates' },
  'ai.prompt.edit': { row: 35, description: 'Edit and activate prompt templates' },
  'ai.benchmark.read': { row: 49, description: 'View model benchmarks and recommendations' },
  'ai.benchmark.rate': { row: 49, description: 'Rate benchmark results' },
  'ai.benchmark.manage': { row: 49, description: 'Run benchmarks and publish a model recommendation' },

  // ---- platform ----
  'platform.settings.edit': { row: 36, ownerOnly: true, description: 'View and edit platform settings' },
  'platform.flags.edit': {
    row: 36,
    sensitive: true,
    fourEyes: true,
    ownerOnly: true,
    description: 'Change feature flags and kill switches',
  },
  'platform.integration.manage': {
    row: 36,
    sensitive: true,
    description:
      'Configure sign-in, email, push, storage, streaming and CDN. Payment and ad providers are separate',
  },
  'platform.payment_provider.manage': {
    row: 36,
    sensitive: true,
    ownerOnly: true,
    description: 'Configure payment providers, their credentials and where each one is offered (BR-417)',
  },
  'platform.ads.edit': {
    row: 36,
    sensitive: true,
    ownerOnly: true,
    description:
      'Configure ad providers per platform, their credentials, placements, caps and regions (BR-520)',
  },
  'platform.languages.edit': { row: 36, description: 'Configure languages' },
  'platform.legal.edit': { row: 36, description: 'Publish versions of legal documents (BR-1411)' },
  'platform.infra.read': { row: 36, description: 'View storage and CDN usage and cost' },
  'platform.infra.manage': { row: 36, description: 'Purge the CDN and clean up storage' },
  'notifications.campaign.manage': {
    row: 36,
    fourEyes: true,
    description: 'Create and send notification campaigns (BR-1506)',
  },

  // ---- audit, analytics, testing ----
  'audit.read': { row: 37, description: 'View the whole audit log' },
  'audit.moderation.read': { row: 37, description: 'View audit records of the moderation domain' },
  'audit.finance.read': { row: 37, description: 'View audit records of the finance domain' },
  'audit.export': { row: 37, sensitive: true, description: 'Export audit records' },
  'analytics.platform.read': { row: 38, description: 'View the executive dashboard and viewer analytics' },
  'analytics.content.read': { row: 38, ownable: true, description: 'View content analytics' },
  'analytics.trust.read': { row: 38, description: 'View trust and safety metrics' },
  'analytics.production.read': {
    row: 38,
    ownable: true,
    description: 'View production cost and model performance',
  },
  'analytics.test_data.read': {
    row: 38,
    ownerOnly: true,
    description: 'Include test data in reports (BI-007)',
  },
  'testing.account.read': { row: 39, description: 'View test accounts and the tester allowlist' },
  'testing.account.manage': {
    row: 39,
    ownerOnly: true,
    description: 'Mark test accounts and edit the tester allowlist (BR-804)',
  },

  // ---- branding, marketing, SEO ----
  'brand.corporate.edit': { row: 40, description: 'Create and edit corporate brand kit drafts' },
  'brand.corporate.approve': { row: 41, description: 'Approve and activate a corporate brand kit version' },
  'brand.production.manage': {
    row: 42,
    ownable: true,
    description: 'Create, edit and approve production branding and promo assets',
  },
  'marketing.read': {
    row: 47,
    ownable: true,
    description: 'View marketing, SEO, media library and brand kits',
  },
  'marketing.campaign.edit': {
    row: 43,
    ownable: true,
    description: 'Create and edit campaigns, posts, calendar, links and experiments',
  },
  'marketing.campaign.approve': { row: 44, description: 'Approve campaigns and posts for publication' },
  'marketing.account.manage': {
    row: 45,
    sensitive: true,
    description: 'Connect social accounts and change their automation switch (UR-07)',
  },
  'marketing.spend.record': {
    row: 46,
    description: 'Record marketing spend from invoices or imports (UR-13)',
  },
  'seo.manage': { row: 48, description: 'Edit SEO metadata, the review gate, redirects and editorial pages' },

  // ---- security and operations ----
  'security.center': {
    row: 50,
    description: 'Use the security center: sessions, sign-in activity, upload scans and webhooks',
  },
  'security.risk.read': { row: 50, description: 'View all risk flags' },
  'security.risk.payment.read': { row: 50, description: 'View risk flags about payments and refunds' },
  'security.risk.decide': { row: 50, description: 'Clear or confirm risk flags' },
  'security.session.revoke': { row: 50, description: 'End sessions of viewer accounts' },
  'security.staff_session.revoke': {
    row: 50,
    sensitive: true,
    description: 'End sessions of staff accounts',
  },
  'security.scan.release': { row: 50, sensitive: true, description: 'Release a quarantined file' },
  'security.mfa.reset': { row: 50, sensitive: true, description: "Reset a user's two-step sign-in" },
  'system.health.read': { row: 51, description: 'View system health, queues and capacity' },
} as const satisfies Record<string, PermissionSpec>;

/** A permission without its scope. Routes name this; the service checks ownership when the caller lacks `:any`. */
export type PermissionName = keyof typeof PERMISSIONS;
type OwnableName = {
  [K in PermissionName]: (typeof PERMISSIONS)[K] extends { ownable: true } ? K : never;
}[PermissionName];

/** A grantable key, as stored in `permissions.key`. */
export type PermissionKey = PermissionName | `${OwnableName}:any`;

export const PERMISSION_NAMES = Object.keys(PERMISSIONS) as PermissionName[];

export const isOwnable = (name: PermissionName): name is OwnableName =>
  (PERMISSIONS[name] as PermissionSpec).ownable === true;

export const PERMISSION_KEYS: readonly PermissionKey[] = PERMISSION_NAMES.flatMap((name): PermissionKey[] =>
  isOwnable(name) ? [name, `${name}:any`] : [name],
);
export const PermissionKeySchema = z.enum(PERMISSION_KEYS as [PermissionKey, ...PermissionKey[]]);

/** Specification of a key, `:any` included. `domain` is the first segment (`permissions.domain`). */
export function permissionSpec(key: PermissionKey): PermissionSpec & { domain: string } {
  const name = key.replace(/:any$/, '') as PermissionName;
  return { ...PERMISSIONS[name], domain: name.slice(0, name.indexOf('.')) };
}

/** `any` = every resource, `own` = only owned or assigned ones, null = denied. */
export function permissionScope(held: readonly string[], name: PermissionName): 'any' | 'own' | null {
  if (!isOwnable(name)) return held.includes(name) ? 'any' : null;
  if (held.includes(`${name}:any`)) return 'any';
  return held.includes(name) ? 'own' : null;
}

/** True when the caller holds at least one of the required permissions in some scope. */
export function hasPermission(
  held: readonly string[],
  required: PermissionName | readonly PermissionName[],
): boolean {
  const names: readonly PermissionName[] = typeof required === 'string' ? [required] : required;
  return names.some((name) => permissionScope(held, name) !== null);
}

// ---- roles -------------------------------------------------------------------------------------

interface RoleSpec {
  readonly name: string;
  readonly description: string;
  /** System roles are read-only in the admin panel; the others are editable bundles (A04). */
  readonly isSystem: boolean;
}

/**
 * Who decides a request of BR-853. The service that starts the action cannot choose another permission, so a finance
 * manager never ends up deciding a finance action.
 */
export const APPROVAL_PERMISSIONS = {
  COIN_GRANT: 'finance.approval.decide',
  BULK_COIN_ACTION: 'finance.approval.decide',
  LEDGER_REVERSAL: 'finance.approval.decide',
  UNLOCK_REVOKE: 'finance.approval.decide',
  ACCESS_GRANT: 'finance.approval.decide',
  COMP_PREMIUM: 'finance.approval.decide',
  SUBSCRIPTION_TRANSFER: 'finance.approval.decide',
  WEB_REFUND: 'finance.approval.decide',
  FINANCE_ADJUSTMENT: 'finance.approval.decide',
  ROLE_GRANT_OWNER: 'roles.manage',
  DISABLE_PROTECTION: 'platform.flags.edit',
  LOC_AUTO_PUBLISH: 'localization.auto_publish.edit',
  NOTIFICATION_CAMPAIGN: 'notifications.campaign.manage',
} as const satisfies Record<ApprovalAction, PermissionKey>;

/** Every role is a staff role and requires MFA (ROLE-003). A viewer has no role; premium is an entitlement (ROLE-001). */
export const ROLES = {
  /** At least one account holds it (LAST_OWNER). Staff without this role cannot act on an owner's account (BR-860). */
  owner: { name: 'Owner', isSystem: true, description: 'Full control, all money settings and reports' },
  creator: { name: 'Creator', isSystem: true, description: 'Produces own or assigned series' },
  moderator: { name: 'Moderator', isSystem: true, description: 'Reports, copyright and content actions' },
  finance: {
    name: 'Finance manager',
    isSystem: true,
    description: 'Payments, refunds, settlements, bank lines, expenses and reconciliation',
  },
  content_manager: {
    name: 'Content manager',
    isSystem: false,
    description: 'Catalog and publication, no finance',
  },
  localization_reviewer: {
    name: 'Localization reviewer',
    isSystem: false,
    description: 'Language QC and approval only',
  },
  support_agent: {
    name: 'Support manager',
    isSystem: false,
    description: 'Reads users, wallets and subscriptions; grants unlocks',
  },
  ai_ops: { name: 'AI operations', isSystem: false, description: 'AI queue and provider health, no keys' },
  marketing_manager: {
    name: 'Marketing manager',
    isSystem: false,
    description: 'Campaigns, branding and SEO',
  },
  security_analyst: {
    name: 'Security analyst',
    isSystem: false,
    description: 'Security center and system health',
  },
  tech_admin: {
    name: 'Technical administrator',
    isSystem: true,
    description:
      'Infrastructure, integrations, AI gateway and security; no prices, payment secrets or reports',
  },
} as const satisfies Record<string, RoleSpec>;

export type RoleKey = keyof typeof ROLES;
export const ROLE_KEYS = Object.keys(ROLES) as RoleKey[];
export const RoleKeySchema = z.enum(ROLE_KEYS as [RoleKey, ...RoleKey[]]);

/** Seed matrix. A person with several roles holds the union (ROLE-001). */
export const DEFAULT_ROLE_PERMISSIONS: Readonly<Record<RoleKey, readonly PermissionKey[]>> = {
  owner: PERMISSION_KEYS,
  creator: [
    'content.preview',
    'content.edit',
    'studio.project.create',
    'studio.project.read',
    'studio.project.edit',
    'studio.generate',
    'studio.gate.decide',
    'characters.identity.lock',
    'quality.review.decide',
    'quality.premium.start',
    'localization.approve', // effective only with studio.allow_self_approval (ROLE-005)
    'studio.publication.submit',
    'ai.budget.read',
    'ai.queue.manage',
    'ai.prompt.read',
    'ai.benchmark.read',
    'ai.benchmark.rate',
    'analytics.content.read',
    'analytics.production.read',
    'brand.production.manage',
    'marketing.read',
    'marketing.campaign.edit',
  ],
  moderator: [
    'content.preview:any',
    'content.unpublish',
    'moderation.case.manage',
    'moderation.copyright.manage',
    'users.read',
    'users.suspend',
    'audit.moderation.read',
    'analytics.trust.read',
    'security.risk.read',
  ],
  finance: [
    'economy.config.read',
    'users.read',
    'finance.user_billing.read',
    'wallet.coins.adjust',
    'access.unlock.grant',
    'access.unlock.revoke',
    'premium.comp.grant',
    'finance.refund.manage',
    'finance.operations.read',
    'finance.operations.export',
    'finance.expense.record',
    'finance.reconciliation.manage',
    'ai.budget.read:any',
    'platform.infra.read',
    'audit.finance.read',
    'testing.account.read',
    'marketing.read:any',
    'marketing.spend.record',
    'security.risk.payment.read',
  ],
  content_manager: [
    'content.preview:any',
    'content.edit:any',
    'content.taxonomy.edit',
    'content.publish',
    'content.unpublish',
    'analytics.content.read:any',
    'marketing.read:any',
    'seo.manage',
  ],
  localization_reviewer: ['content.preview:any', 'localization.approve:any'],
  support_agent: ['users.read', 'users.support.manage', 'finance.user_billing.read', 'access.unlock.grant'],
  ai_ops: ['ai.registry.read', 'ai.queue.manage:any', 'ai.benchmark.read', 'system.health.read'],
  marketing_manager: [
    'brand.corporate.edit',
    'brand.production.manage:any',
    'marketing.read:any',
    'marketing.campaign.edit:any',
    'seo.manage',
  ],
  security_analyst: [
    'security.center',
    'security.risk.read',
    'security.risk.decide',
    'security.session.revoke',
    'system.health.read',
  ],
  tech_admin: [
    'ai.registry.read',
    'ai.registry.edit',
    'ai.queue.manage:any',
    'ai.benchmark.read',
    'ai.benchmark.manage',
    'platform.integration.manage',
    'platform.languages.edit',
    'platform.infra.read',
    'platform.infra.manage',
    'audit.read',
    'testing.account.read',
    'security.center',
    'security.risk.read',
    'security.risk.decide',
    'security.session.revoke',
    'security.staff_session.revoke',
    'security.scan.release',
    'security.mfa.reset',
    'system.health.read',
  ],
};
