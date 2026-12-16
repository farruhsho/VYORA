import type { Environment } from '@/components/shell/StaffShell';

/** What the banner above Studio and Admin says. An unknown value counts as production: the careful reading. */
export function environmentLabel(): Environment {
  const value = (
    process.env.APP_ENV_LABEL ?? (process.env.NODE_ENV === 'production' ? '' : 'DEV')
  ).toUpperCase();
  return value === 'DEV' || value === 'STAGING' ? value : 'PRODUCTION';
}
