'use client';

import { useMemo } from 'react';
import { useI18n } from '@/i18n/provider';
import { financeText, type FinanceText } from './text';

export function useFinanceText(): FinanceText {
  const { locale } = useI18n();
  return useMemo(() => financeText(locale.code), [locale.code]);
}
