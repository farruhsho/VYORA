import type { SessionSummary } from '@platform/contracts';
import type { Translator } from '@/i18n/translator';

const PLATFORM = {
  WEB: 'account.platformWeb',
  ANDROID: 'account.platformAndroid',
  IOS: 'account.platformIos',
} as const;

/** "Chrome on Windows (Web)". */
export function deviceLabel(t: Translator, session: Pick<SessionSummary, 'deviceName' | 'platform'>): string {
  const platform = t(PLATFORM[session.platform]);
  return session.deviceName ? `${session.deviceName} (${platform})` : platform;
}
