import type { AdminAuditRecord } from '@platform/contracts';
import type { BadgeVariant } from '@/components/ui/Badge';
import { flagLabel } from '@/features/economy/flagLabel';
import type { EconomyText } from '@/features/economy/text';
import type { MessageKey } from '@/i18n/messages';
import type { Translator } from '@/i18n/translator';

export type AuditResult = AdminAuditRecord['result'];

export const RESULT: Record<
  AuditResult,
  { variant: BadgeVariant; text: 'staff.success' | 'staff.denied' | 'staff.failed' }
> = {
  SUCCESS: { variant: 'success', text: 'staff.success' },
  DENIED: { variant: 'warning', text: 'staff.denied' },
  FAILED: { variant: 'danger', text: 'staff.failed' },
};

export const isResult = (value: string): value is AuditResult => value in RESULT;

/** `Other: Fewer ads in the launch week`. A code without words of its own stays as it is. */
export function reasonLine(
  e: EconomyText,
  { reasonCode, reasonText }: Pick<AdminAuditRecord, 'reasonCode' | 'reasonText'>,
): string {
  const key = `reason_${reasonCode}`;
  const code = reasonCode && e.has(key) ? e(key) : reasonCode;
  return [code, reasonText].filter(Boolean).join(': ');
}

type Translate = Translator;

const keyPart = (value: string) => value.replaceAll('.', '_').replaceAll('-', '_');

/** The area of an action: `content.episode.publish` is in `content`. */
export const actionGroup = (action: string): string => action.split('.')[0] ?? action;

/**
 * An action in words: `Episode published` for `content.episode.publish`. An action without words of its own shows its
 * area and the key, so a new action is never hidden: `Content: content.episode.archive`.
 */
export function actionLabel(t: Translate, action: string): string {
  const own = `staff.act_${keyPart(action)}`;
  if (t.has(own)) return t(own as MessageKey);
  const group = `staff.actGroup_${keyPart(actionGroup(action))}`;
  return t.has(group) ? `${t(group as MessageKey)}: ${action}` : action;
}

const SWITCH = 'feature_flag';

/**
 * What was done, in one line. A switch is named in it by the words of its page, because «Stopped» alone says nothing:
 * «Stopped: New AI generation jobs».
 */
export function recordLabel(
  t: Translate,
  e: EconomyText,
  { action, entityType, entityId }: Pick<AdminAuditRecord, 'action' | 'entityType' | 'entityId'>,
): string {
  const label = actionLabel(t, action);
  return entityType === SWITCH && entityId ? `${label}: ${flagLabel(e, entityId)}` : label;
}

/** `Episode 01a294a2`. The name of a switch is in `recordLabel`, and its key in the record. */
export const objectLabel = (
  t: Translate,
  { entityType, entityId }: Pick<AdminAuditRecord, 'entityType' | 'entityId'>,
): string =>
  entityId && entityType !== SWITCH
    ? `${entityLabel(t, entityType)} ${shortId(entityId)}`
    : entityLabel(t, entityType);

/** The areas the filter offers, in the order of the menu. Each matches the actions whose key starts with it. */
export const ACTION_GROUPS = [
  'users',
  'roles',
  'auth',
  'access',
  'content',
  'media',
  'studio',
  'ai',
  'localization',
  'rights',
  'playback',
  'ads',
  'billing',
  'wallet',
  'finance',
  'moderation',
  'support',
  'security',
  'legal',
  'platform',
  'integrations',
  'system',
  'approvals',
  'testing',
  'audit',
] as const;

export const groupLabel = (t: Translate, group: string): string => {
  const key = `staff.actGroup_${keyPart(group)}`;
  return t.has(key) ? t(key as MessageKey) : group;
};

/** `Content manager` for `content_manager`; an unknown role stays as its key. */
export function roleLabel(t: Translate, role: string): string {
  const key = `staff.role_${keyPart(role)}`;
  return t.has(key) ? t(key as MessageKey) : role;
}

/** `Owner`, or `Owner +2` for a person with three roles. All of them are in the drawer. */
export function rolesShort(t: Translate, roles: readonly string[]): string {
  if (roles.length === 0) return '';
  const first = roleLabel(t, roles[0]!);
  return roles.length === 1 ? first : t('staff.auditRolesMore', { first, n: roles.length - 1 });
}

export function entityLabel(t: Translate, type: string): string {
  const key = `staff.entity_${keyPart(type)}`;
  return t.has(key) ? t(key as MessageKey) : type;
}

/** The first eight characters of a UUID: enough to tell records apart on screen. Other ids stay whole. */
export const shortId = (id: string): string => (/^[0-9a-f]{8}-[0-9a-f]{4}-/i.test(id) ? id.slice(0, 8) : id);

/** Most records need no reason: their cell stays empty instead of saying "None" on every row. */
export const hasReason = ({ reasonCode, reasonText }: Pick<AdminAuditRecord, 'reasonCode' | 'reasonText'>) =>
  Boolean(reasonCode || reasonText);

/**
 * Object types the filter offers: every literal `entityType` the API passes to the audit log today (outside its tests).
 * `route` is the API route of a refused request. A type added later still shows in the log, and a link that names it
 * keeps it in the select.
 */
export const ENTITY_TYPES = [
  'user',
  'guest_session',
  'data_request',
  'route',
  'series',
  'episode',
  'collection',
  'genre',
  'home_rails',
  'media_asset',
  'video_asset',
  'subtitle_track',
  'audio_track',
  'language',
  'character',
  'character_reference',
  'script_version',
  'scene',
  'shot',
  'generation_job',
  'render_job',
  'stage_run',
  'ai_budget',
  'ai_provider',
  'gate_approval',
  'rights_checklist',
  'copyright_record',
  'copyright_notice',
  'moderation_case',
  'support_ticket',
  'risk_flag',
  'platform_setting',
  'feature_flag',
  'integration',
  'rewarded_unlock_policy',
  'rewarded_unlock',
  'episode_unlock',
  'ad_placement',
  'ad_provider',
  'ad_policy_rule',
  'plan',
  'product',
  'payment',
  'payment_provider',
  'refund',
  'subscription',
  'coin_wallet',
  'coin_transaction',
  'entitlement',
  'expense_record',
  'finance_report',
  'fx_rate',
  'tax_rate',
  'reconciliation_run',
  'reconciliation_item',
  'approval',
  'tester',
  'legal_document',
  'webhook_event',
  'dead_letter_job',
  'audit_chain',
] as const;
