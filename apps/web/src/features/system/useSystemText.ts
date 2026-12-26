'use client';

import { useMemo } from 'react';
import { useI18n } from '@/i18n/provider';
import { systemText, type SystemText } from './text';

export function useSystemText(): SystemText {
  const { locale } = useI18n();
  return useMemo(() => systemText(locale.code), [locale.code]);
}
