import type {
  CopyrightNoticeStatus,
  ModerationActionType,
  ModerationCaseStatus,
  ModerationPriority,
  ModerationTarget,
  ReportCategory,
  ReportStatus,
  SupportTicketCategory,
  SupportTicketStatus,
} from '@platform/contracts';
import type { BadgeVariant } from '@/components/ui/Badge';
import type { MessageKey } from '@/i18n/messages';
import type { Translator } from '@/i18n/translator';

type T = Translator;

export const PRIORITY_TONE: Record<ModerationPriority, BadgeVariant> = {
  P0: 'danger',
  P1: 'warning',
  P2: 'info',
  P3: 'neutral',
};
export const CASE_TONE: Record<ModerationCaseStatus, BadgeVariant> = {
  OPEN: 'warning',
  IN_REVIEW: 'info',
  DECIDED: 'success',
  APPEALED: 'warning',
  CLOSED: 'neutral',
};
export const TICKET_TONE: Record<SupportTicketStatus, BadgeVariant> = {
  OPEN: 'warning',
  IN_PROGRESS: 'info',
  PENDING_USER: 'neutral',
  RESOLVED: 'success',
  CLOSED: 'neutral',
};

/** Measures this build may apply. The others wait for the founder's moderation rules. */
export const APPLICABLE: readonly ModerationActionType[] = ['NONE', 'WARN'];
export const AWAITING_RULES: readonly ModerationActionType[] = [
  'UNPUBLISH',
  'AGE_RESTRICT',
  'GEO_RESTRICT',
  'REMOVE',
  'SUSPEND_7D',
  'SUSPEND_30D',
  'TERMINATE',
];

export const priorityText = (t: T, value: ModerationPriority) => t(`trust.priority_${value}` as MessageKey);
export const categoryText = (t: T, value: ReportCategory) => t(`trust.category_${value}` as MessageKey);
export const caseStatusText = (t: T, value: ModerationCaseStatus) => t(`trust.caseStatus_${value}` as MessageKey);
export const reportStatusText = (t: T, value: ReportStatus) => t(`trust.reportStatus_${value}` as MessageKey);
export const actionText = (t: T, value: ModerationActionType) => t(`trust.action_${value}` as MessageKey);
export const ticketStatusText = (t: T, value: SupportTicketStatus) => t(`trust.ticketStatus_${value}` as MessageKey);
export const ticketCategoryText = (t: T, value: SupportTicketCategory) => t(`trust.ticketCategory_${value}` as MessageKey);
export const noticeStatusText = (t: T, value: CopyrightNoticeStatus) => t(`trust.noticeStatus_${value}` as MessageKey);

/** "Ash Rank, S1 E3: The fire" or the name of a person, as the target shows best. */
export function targetText(t: T, target: ModerationTarget): string {
  switch (target.type) {
    case 'SERIES':
      return target.title || t('trust.targetGone');
    case 'EPISODE': {
      const { seriesTitle, seasonNumber, episodeNumber, title } = target.episode;
      if (!seriesTitle && !title) return t('trust.targetGone');
      return t('trust.targetEpisode', { series: seriesTitle, season: seasonNumber, episode: episodeNumber, title });
    }
    case 'COMMENT':
      return target.body ?? t('trust.commentDeleted');
    case 'USER':
      return target.user.displayName;
  }
}

export const targetTypeText = (t: T, target: Pick<ModerationTarget, 'type'>) =>
  t(`trust.targetType_${target.type}` as MessageKey);
