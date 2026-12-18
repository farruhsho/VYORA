import type { CoinSource, LedgerEntry, LedgerFilter } from '@platform/contracts';
import {
  Ban,
  CalendarCheck,
  CircleSlash,
  Coins,
  CreditCard,
  FlaskConical,
  Gift,
  Hourglass,
  LifeBuoy,
  LockOpen,
  Megaphone,
  RotateCcw,
  Scale,
  ShieldAlert,
  Sparkles,
  Ticket,
  Undo2,
  UserRoundPlus,
  UsersRound,
  type LucideIcon,
} from 'lucide-react';
import type { Translator } from '@/i18n/translator';

/** Tabs of the history (V12), in the order of SCREENS. `undefined` = all. */
export const LEDGER_TABS = [
  undefined,
  'PURCHASED',
  'EARNED',
  'SPENT',
  'EXPIRED',
] as const satisfies readonly (LedgerFilter | undefined)[];

export const parseLedgerFilter = (value: string | string[] | undefined): LedgerFilter | undefined =>
  LEDGER_TABS.find((tab) => tab !== undefined && tab.toLowerCase() === value);

export const ledgerTabLabel = (t: Translator, tab: LedgerFilter | undefined): string =>
  t(tab === undefined ? 'access.ledgerAll' : `access.ledger${tab}`);

const SOURCE_ICON: Record<CoinSource, LucideIcon> = {
  PURCHASE: CreditCard,
  PLAN_BONUS: Sparkles,
  DAILY: CalendarCheck,
  TASK: Gift,
  AD_REWARD: Megaphone,
  REFERRAL: UsersRound,
  PROMO: Ticket,
  ADMIN_GRANT: LifeBuoy,
  COMPENSATION: LifeBuoy,
  TEST: FlaskConical,
  EPISODE_UNLOCK: LockOpen,
  FILM_UNLOCK: LockOpen,
  EXPIRY: Hourglass,
  REFUND: RotateCcw,
  CHARGEBACK: ShieldAlert,
  DEBT: Scale,
  CONTENT_REMOVAL: Undo2,
  REVERSAL: Undo2,
  MERGE: UserRoundPlus,
  ACCOUNT_DELETION: Ban,
};

export const ledgerIcon = (entry: Pick<LedgerEntry, 'source' | 'type'>): LucideIcon =>
  entry.type === 'FORFEIT' ? CircleSlash : (SOURCE_ICON[entry.source] ?? Coins);

/** What happened, in the words of the person: "Episode 12 unlocked", "Coins bought", "Bonus coins expired". */
export function ledgerLabel(t: Translator, entry: Pick<LedgerEntry, 'source' | 'type' | 'episode'>): string {
  const { source, type, episode } = entry;
  if (type === 'DEBT_REPAYMENT') return t('access.ledgerDebtRepaid');
  if (type === 'REFUND_CLAWBACK') return t('access.ledgerRefundTaken');
  if (type === 'CHARGEBACK_CLAWBACK') return t('access.ledgerChargebackTaken');
  if (type === 'REFUND_REVERSAL_CREDIT') return t('access.ledgerRefundReversed');
  if (type === 'FORFEIT') return t('access.ledgerForfeit');
  if (source === 'EPISODE_UNLOCK' && episode) return t('access.ledgerEpisodeUnlock', { n: episode.number });
  return t(`access.ledgerSource${source}`);
}
