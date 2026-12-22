'use client';

import { useMemo } from 'react';
import type { MessageValues } from '@/i18n/icu';
import type { MessageKey } from '@/i18n/messages';
import type en from '@/i18n/messages/en/insights.json';
import { useI18n } from '@/i18n/provider';

export type InsightsKey = keyof typeof en;
export interface InsightsText {
  (key: InsightsKey, values?: MessageValues): string;
  /** Keys built from codes (`metric_dau`, `alert_DEAD_LETTERS`): a code this build does not know has no text. */
  has(key: string): key is InsightsKey;
}

export function useInsightsText(): InsightsText {
  const { t } = useI18n();
  return useMemo(
    () =>
      Object.assign(
        (key: InsightsKey, values?: MessageValues) => t(`insights.${key}` as MessageKey, values),
        {
          has: (key: string): key is InsightsKey => t.has(`insights.${key}`),
        },
      ),
    [t],
  );
}

/** A code of the server in words; a code this build does not know is shown as it is. */
export const codeLabel = (r: InsightsText, prefix: string, code: string): string => {
  const key = `${prefix}${code}`;
  return r.has(key) ? r(key) : code;
};

/** Why a rewarded attempt failed or a reward was refused: both use the codes of RewardFailureCode. */
export const failureLabel = (r: InsightsText, code: string): string => {
  const key = `failure_${code}`;
  return r.has(key) ? r(key) : r('failureOther', { code });
};

export const platformLabel = (r: InsightsText, platform: string): string =>
  codeLabel(r, 'platform_', platform);
