/** Paths after the locale that need an account (NAVIGATION 5.3). The layout of `(account)` checks the session itself. */
const ACCOUNT_PATHS = [
  '/wallet',
  '/notifications',
  '/settings/account',
  '/settings/security',
  '/settings/devices',
];

const within = (path: string, area: string): boolean => path === area || path.startsWith(`${area}/`);

export const isAccountPath = (path: string): boolean => ACCOUNT_PATHS.some((area) => within(path, area));

export const isStaffPath = (path: string): boolean => within(path, '/studio') || within(path, '/admin');
