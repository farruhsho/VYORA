import type { ModerationPriority, ReportCategory } from '@platform/contracts';
import { HOUR, DAY, addMs, addWorkingDays } from '../../kernel/util/time';

/** BR-1310: the priority follows from the category. */
const PRIORITY: Readonly<Record<ReportCategory, ModerationPriority>> = {
  CSAM: 'P0',
  IMMINENT_HARM: 'P0',
  TERRORISM: 'P0',
  COPYRIGHT: 'P1',
  LIKENESS_PRIVACY: 'P1',
  NON_CONSENSUAL_INTIMATE: 'P1',
  ILLEGAL_OTHER: 'P1',
  VIOLENCE: 'P2',
  HATE: 'P2',
  HARASSMENT: 'P2',
  SEXUAL_BEYOND_RATING: 'P2',
  MISLEADING_DEEPFAKE: 'P2',
  SPAM: 'P3',
  QUALITY: 'P3',
  OTHER: 'P3',
};

/** BR-1310: time to act, from the receipt of the report. */
const SLA_MS: Readonly<Record<ModerationPriority, number>> = {
  P0: HOUR,
  P1: 24 * HOUR,
  P2: 72 * HOUR,
  P3: 7 * DAY,
};

export const PRIORITIES: readonly ModerationPriority[] = ['P0', 'P1', 'P2', 'P3'];

export const priorityOf = (category: ReportCategory): ModerationPriority => PRIORITY[category];

/** The more urgent of two priorities. */
export const morePressing = (a: ModerationPriority, b: ModerationPriority): ModerationPriority =>
  PRIORITIES.indexOf(a) <= PRIORITIES.indexOf(b) ? a : b;

/**
 * BR-1310: the SLA of the priority, or the legal answer time of a complaint (`support.answer_due_working_days`), whichever
 * comes first. The date is stored when the report arrives.
 */
export function dueAt(receivedAt: Date, priority: ModerationPriority, answerWorkingDays: number): Date {
  const sla = addMs(receivedAt, SLA_MS[priority]);
  const legal = addWorkingDays(receivedAt, answerWorkingDays);
  return sla < legal ? sla : legal;
}

/** BR-1315: at most this many reports a day from one person or device. */
export const REPORTS_PER_DAY = 10;
/** BR-1315: a reporter is deprioritized when more than 80 % of at least the last 30 reports were rejected. */
export const DEPRIORITIZE_WINDOW = 30;
export const DEPRIORITIZE_SHARE = 0.8;
/** BR-1312: an appeal is possible within 6 months of the decision. */
export const APPEAL_WINDOW_MS = 183 * DAY;
/** BR-1326: notices and their decisions are kept 3 years. */
export const NOTICE_RETENTION_MS = 3 * 365 * DAY;
/** BR-1321: a complete notice is acted upon within 24 hours. */
export const NOTICE_ACTION_MS = 24 * HOUR;

/**
 * Measures that this build may apply. The others change paid access or accounts and wait for the founder's moderation
 * rules (NEEDS_DECISION in docs/KNOWN_ISSUES.md): take-down of a paid episode with the refund of unlocks (W3-5),
 * suspension or termination from a case, age and region limits on paid content.
 */
export const APPLICABLE_MEASURES = ['NONE', 'WARN'] as const;
export type ApplicableMeasure = (typeof APPLICABLE_MEASURES)[number];
export const isApplicable = (action: string): action is ApplicableMeasure =>
  (APPLICABLE_MEASURES as readonly string[]).includes(action);

/** "R-1A2B3C": the last six hex digits of the id, enough for support to find it. */
export const shortReference = (prefix: string, id: string): string =>
  `${prefix}-${id.replaceAll('-', '').slice(-6).toUpperCase()}`;
