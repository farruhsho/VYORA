'use client';

import { useMemo } from 'react';
import { useI18n } from '@/i18n/provider';
import { economyText, type EconomyText } from './text';

export function useEconomyText(): EconomyText {
  const { locale } = useI18n();
  return useMemo(() => economyText(locale.code), [locale.code]);
}
