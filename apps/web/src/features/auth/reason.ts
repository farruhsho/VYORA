import type { Translator } from '@/i18n/translator';

/** Why a page asked for an account (`?reason=`). Screens link with one of these, never with free text. */
export const REASONS = ['unlock', 'follow', 'library', 'wallet', 'settings'] as const;
export type Reason = (typeof REASONS)[number];

export const parseReason = (value: string | string[] | undefined): Reason | undefined =>
  REASONS.find((reason) => reason === value);

const TEXT = {
  unlock: 'auth.reasonUnlock',
  follow: 'auth.reasonFollow',
  library: 'auth.reasonLibrary',
  wallet: 'auth.reasonWallet',
  settings: 'auth.reasonSettings',
} as const satisfies Record<Reason, string>;

export const reasonText = (t: Translator, reason: Reason): string => t(TEXT[reason]);
