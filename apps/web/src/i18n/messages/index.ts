/**
 * All message catalogs. Server code and scripts only: a client component gets the few namespaces it needs from
 * `I18nProvider` (see ../server.ts).
 *
 * English is the source. Russian must be complete: `ru` fails to compile when a key is missing. Every other language may
 * be partial; a missing message shows in English, is counted by `npm run i18n:report` and is logged by the server.
 */
import type { LaunchLocale } from '@platform/contracts/dist/common';
import ar from './ar';
import en from './en';
import ru from './ru';

export type SourceMessages = typeof en;
export type Namespace = keyof SourceMessages;
export type MessageKey = { [N in Namespace]: `${N}.${keyof SourceMessages[N] & string}` }[Namespace];

type Complete = { readonly [N in Namespace]: { readonly [K in keyof SourceMessages[N]]: string } };
export type Catalog = { readonly [N in Namespace]?: { readonly [K in keyof SourceMessages[N]]?: string } };

/** Languages that must have every message. */
export const COMPLETE_LOCALES = ['en-US', 'ru'] as const satisfies readonly LaunchLocale[];

/** Drafts that no native speaker has reviewed. The report marks them. */
export const DRAFT_LOCALES = ['ar'] as const satisfies readonly LaunchLocale[];

export const CATALOGS: { readonly [L in LaunchLocale]?: Catalog } & {
  readonly [L in (typeof COMPLETE_LOCALES)[number]]: Complete;
} = { 'en-US': en, ru, ar };
