import { Database, KeyRound, Languages, Play, UserRound, type LucideIcon } from 'lucide-react';

export interface SettingsEntry {
  id: 'account' | 'security' | 'language' | 'playback' | 'privacy';
  href: string;
  label:
    | 'account.title'
    | 'account.securityTitle'
    | 'account.languageTitle'
    | 'account.playbackTitle'
    | 'account.privacyTitle';
  hint:
    | 'account.titleHint'
    | 'account.securityHint'
    | 'account.languageHint'
    | 'account.playbackHint'
    | 'account.privacyHint';
  icon: LucideIcon;
  /** Nothing in it makes sense without an account. */
  needsAccount: boolean;
}

/** The settings that exist. Notifications join when something can be sent (plan, group U-06). */
export const SETTINGS: readonly SettingsEntry[] = [
  {
    id: 'account',
    href: '/settings/account',
    label: 'account.title',
    hint: 'account.titleHint',
    icon: UserRound,
    needsAccount: true,
  },
  {
    id: 'security',
    href: '/settings/security',
    label: 'account.securityTitle',
    hint: 'account.securityHint',
    icon: KeyRound,
    needsAccount: true,
  },
  {
    id: 'language',
    href: '/settings/language',
    label: 'account.languageTitle',
    hint: 'account.languageHint',
    icon: Languages,
    needsAccount: false,
  },
  {
    id: 'playback',
    href: '/settings/playback',
    label: 'account.playbackTitle',
    hint: 'account.playbackHint',
    icon: Play,
    needsAccount: false,
  },
  {
    id: 'privacy',
    href: '/settings/privacy',
    label: 'account.privacyTitle',
    hint: 'account.privacyHint',
    icon: Database,
    needsAccount: false,
  },
];
