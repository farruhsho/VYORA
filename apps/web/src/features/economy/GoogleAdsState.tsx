import type { AdminAdConfig, AdminAdPlacement, AdminAdProvider } from '@platform/contracts';
import type { Environment } from '@/components/shell/StaffShell';
import type { EconomyKey } from './text';

/** Google's public samples (docs/research/monetization.md 1.2): they serve only test ads and earn nothing. */
const SAMPLE = 'ca-app-pub-3940256099942544';
const APP_ID = /^(ca-app-pub-\d{16})~\d{10}$/;
const UNIT_ID = /^(ca-app-pub-\d{16})\/\d{10}$/;

/** What the two numbers look like, for the placeholders and the errors. */
export const APP_ID_SAMPLE = 'ca-app-pub-1234567890123456~1234567890';
export const UNIT_ID_SAMPLE = 'ca-app-pub-1234567890123456/1234567890';

const accountOf = (form: RegExp, id: string): string | undefined => form.exec(id)?.[1];

/** A copy from a web page can bring spaces and marks that nobody sees. */
const clean = (text: string): string => text.replace(/[\s\u200B-\u200F\u2060\uFEFF]/g, '');

export interface GoogleAdIds {
  appId: string;
  unitId: string;
}
export type GoogleAdIdsCheck =
  | ({ kind: 'OK' } & GoogleAdIds)
  /** Both are right and each stands in the field of the other. */
  | { kind: 'SWAPPED' }
  | { kind: 'BAD'; app?: EconomyKey; unit?: EconomyKey };

/** The form of the App ID and of the ad unit ID. Whether AdMob knows them, only AdMob can say. */
export function checkGoogleAdIds(app: string, unit: string): GoogleAdIdsCheck {
  const appId = clean(app);
  const unitId = clean(unit);
  if (UNIT_ID.test(appId) && APP_ID.test(unitId)) return { kind: 'SWAPPED' };
  const appAccount = accountOf(APP_ID, appId);
  const unitAccount = accountOf(UNIT_ID, unitId);
  const appError: EconomyKey | undefined = !appId
    ? 'googleAdsError_APP_EMPTY'
    : UNIT_ID.test(appId)
      ? 'googleAdsError_APP_IS_UNIT'
      : !appAccount
        ? 'googleAdsError_APP_FORM'
        : appAccount === SAMPLE
          ? 'googleAdsError_SAMPLE'
          : undefined;
  const unitError: EconomyKey | undefined = !unitId
    ? 'googleAdsError_UNIT_EMPTY'
    : APP_ID.test(unitId)
      ? 'googleAdsError_UNIT_IS_APP'
      : !unitAccount
        ? 'googleAdsError_UNIT_FORM'
        : unitAccount === SAMPLE
          ? 'googleAdsError_SAMPLE'
          : !appError && unitAccount !== appAccount
            ? 'googleAdsError_ACCOUNTS'
            : undefined;
  if (appError || unitError) {
    return { kind: 'BAD', ...(appError ? { app: appError } : {}), ...(unitError ? { unit: unitError } : {}) };
  }
  return { kind: 'OK', appId, unitId };
}

/** An ad unit of our own AdMob account that opens an episode in the Android app; never a test unit. */
export const isOwnUnit = (placement: AdminAdPlacement): boolean =>
  placement.network === 'ADMOB' &&
  placement.platform === 'ANDROID' &&
  placement.format === 'REWARDED' &&
  !placement.isTestUnit &&
  UNIT_ID.test(placement.adUnitId) &&
  accountOf(UNIT_ID, placement.adUnitId) !== SAMPLE;

/** Why the card says what it says; the first thing in the way comes first, one at a time. */
export type GoogleAdsReason =
  | 'NO_NETWORK'
  | 'NO_IDS'
  | 'STOPPED'
  | 'RULE_OFF'
  | 'NETWORK_STOPPED'
  | 'OFFLINE'
  | 'NETWORK_OFF'
  | 'NOT_APPROVED'
  | 'UNIT_OFF'
  | 'NO_PROOF'
  | 'PROOF_UNKNOWN'
  | 'LIVE';

export interface GoogleAds {
  state: 'NONE' | 'TEST' | 'STOPPED' | 'LIVE';
  reason: GoogleAdsReason;
  provider: AdminAdProvider | undefined;
  /** The saved ad unit of our own account. */
  unit: AdminAdPlacement | undefined;
}

/**
 * The honest state of AdMob in the Android app. "Works" needs more than switches: a signed callback of Google must have
 * reached this server (`lastProofAt`). A stand on a developer's computer (DEV) has no public address, so Google cannot
 * reach it, whatever its rows say.
 */
export function googleAdsOf(
  { providers, placements }: Pick<AdminAdConfig, 'providers' | 'placements'>,
  {
    environment,
    stopped,
    ruleOff,
    lastProofAt,
  }: {
    environment: Environment;
    /** The stop switch of all ads or of the unlocks is on. */
    stopped: boolean;
    /** The reward policy that serves Android is switched off. */
    ruleOff: boolean;
    /** The last signed callback of AdMob; null when none came, undefined when it could not be read. */
    lastProofAt: string | null | undefined;
  },
): GoogleAds {
  const provider = providers.find(({ network, platform }) => network === 'ADMOB' && platform === 'ANDROID');
  const own = placements.filter(isOwnUnit);
  const unit = own.find(({ enabled }) => enabled) ?? own[0];
  const appAccount = accountOf(APP_ID, provider?.config.appId ?? '');
  const say = (state: GoogleAds['state'], reason: GoogleAdsReason): GoogleAds => ({
    state,
    reason,
    provider,
    unit,
  });
  if (!provider) return say('NONE', 'NO_NETWORK');
  if (!appAccount || appAccount === SAMPLE || !unit) return say('NONE', 'NO_IDS');
  if (stopped) return say('STOPPED', 'STOPPED');
  if (ruleOff) return say('STOPPED', 'RULE_OFF');
  if (provider.status === 'DISABLED') return say('STOPPED', 'NETWORK_STOPPED');
  if (environment === 'DEV') return say('TEST', 'OFFLINE');
  if (provider.status !== 'ACTIVE') return say('TEST', 'NETWORK_OFF');
  if (!provider.contentUnlockApproved) return say('TEST', 'NOT_APPROVED');
  if (!unit.enabled) return say('TEST', 'UNIT_OFF');
  if (lastProofAt === undefined) return say('TEST', 'PROOF_UNKNOWN');
  if (lastProofAt === null) return say('TEST', 'NO_PROOF');
  return say('LIVE', 'LIVE');
}
