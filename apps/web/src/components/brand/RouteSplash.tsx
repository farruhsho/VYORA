'use client';

import { useI18n } from '@/i18n/provider';
import { BrandSplash, type BrandSplashProps } from './BrandLoader';

/** BrandSplash that says "Loading" in the reader's language. For client screens and loading.tsx (which get no params). */
export function RouteSplash(props: Omit<BrandSplashProps, 'label'>) {
  const { t } = useI18n();
  return <BrandSplash label={t('common.loading')} {...props} />;
}
