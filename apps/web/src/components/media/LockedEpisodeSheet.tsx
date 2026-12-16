'use client';

import type { AccessOffer, AccessResult } from '@platform/contracts';
import { Clapperboard, Lock } from 'lucide-react';
import { Banner } from '@/components/ui/Banner';
import { Button, type ButtonProps } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Choice';
import { ErrorState } from '@/components/ui/ErrorState';
import { Sheet } from '@/components/ui/Sheet';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import type { Formatter } from '@/i18n/format';
import { useI18n } from '@/i18n/provider';
import type { Translator } from '@/i18n/translator';

export interface LockedEpisodeSheetProps {
  open: boolean;
  onClose: () => void;
  /** Null for a film. */
  episodeNumber: number | null;
  /** Answer of `playback.getEpisodeAccess`. Undefined while it loads. This sheet never decides about access (BR-200). */
  access: AccessResult | undefined;
  error?: unknown;
  onRetry?: () => void;
  /** The offer that is running. The other buttons wait. */
  pending?: AccessOffer['type'];
  /** After PRICE_CHANGED: says that nothing was charged. `access` already holds the new price. */
  priceChanged?: boolean;
  /** The price on the button. The server refuses when it has changed. */
  onUnlockCoins: (expectedPrice: number) => void;
  /** Coins that are missing. */
  onGetCoins: (shortfall: number) => void;
  /** Also called for CONSENT_REQUIRED: ask for the consent, then show the ad. */
  onWatchAd: () => void;
  onGetPremium: () => void;
  onSignUp: () => void;
  onSignIn: () => void;
  /** Left out for minors and when the feature is off. */
  autoUnlock?: { enabled: boolean; onChange: (enabled: boolean) => void };
}

type Offers = { [T in AccessOffer['type']]?: Extract<AccessOffer, { type: T }> };

/**
 * The locked episode (V11). It offers what the resolver returned, in the order of BR-204: coins, one rewarded ad, a
 * plan. The price is part of each button, "Not now" is always there, and nothing counts down to push anybody.
 */
export function LockedEpisodeSheet(props: LockedEpisodeSheetProps) {
  const { open, onClose, episodeNumber, access, error, onRetry } = props;
  const { t } = useI18n();
  const denied = access?.decision.status === 'DENY';
  const title = denied
    ? t('access.unavailableTitle')
    : episodeNumber === null
      ? t('access.lockedFilm')
      : t('access.lockedTitle', { n: episodeNumber });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      variant="bottom"
      media
      hideTitle
      testId="app-locked-sheet"
    >
      <div className="flex flex-col items-center pt-3 text-center">
        <span className="grid size-(--vy-locked-episode-lock-badge-size) place-items-center rounded-full bg-(--vy-locked-episode-lock-badge-bg)">
          <Lock size={28} strokeWidth={1.75} className="text-(--vy-locked-episode-lock-icon)" aria-hidden />
        </span>
        {/* The dialog already has this name. */}
        <p className="mt-4 type-title-lg" aria-hidden>
          {title}
        </p>
        {error && !access ? (
          <ErrorState error={error} onRetry={onRetry} compact />
        ) : access ? (
          <Offers {...props} access={access} />
        ) : (
          <LoadingRegion className="mt-6 grid w-full gap-3">
            <Skeleton shape="row" />
            <Skeleton shape="row" />
          </LoadingRegion>
        )}
      </div>
    </Sheet>
  );
}

function Offers({
  access,
  pending,
  priceChanged,
  autoUnlock,
  onClose,
  onUnlockCoins,
  onGetCoins,
  onWatchAd,
  onGetPremium,
  onSignUp,
  onSignIn,
}: LockedEpisodeSheetProps & { access: AccessResult }) {
  const { t, format } = useI18n();
  const { decision, spendableCoins, isWalletFrozen } = access;
  const coins = (n: number) => t('common.coins', { n });
  const quiet = (
    <div className="mt-1">
      <Button variant="ghost" label={t('access.notNow')} onClick={onClose} />
    </div>
  );

  if (decision.status === 'ALLOW') {
    return <p className="mt-2 text-body-md text-fg-muted">{t('access.opening')}</p>;
  }
  if (decision.status === 'DENY') {
    return (
      <>
        <p className="mt-2 text-body-md text-fg-muted">{t(`errors.${decision.reason}`)}</p>
        <div className="mt-6">
          <Button label={t('common.close')} onClick={onClose} />
        </div>
      </>
    );
  }

  const offers: Offers = Object.fromEntries(decision.offers.map((offer) => [offer.type, offer]));
  const { COINS: coinOffer, REWARDED_AD: adOffer, PREMIUM: premiumOffer } = offers;
  const affordable = coinOffer && spendableCoins !== null && spendableCoins >= coinOffer.price;
  const adBlock = adOffer && adBlockText(adOffer, t, format);

  const lead =
    decision.status === 'LOCKED_PREMIUM'
      ? decision.reason === 'EARLY_RELEASE' && decision.opensAt
        ? t('access.lockedEarly', { date: format.date(decision.opensAt, 'dayLong') })
        : t('access.lockedPremiumOnly')
      : decision.requiresAccount
        ? t('access.lockedGuest')
        : coinOffer && spendableCoins !== null
          ? affordable
            ? t('access.youHave', { coins: coins(spendableCoins) })
            : t('access.youNeed', { coins: coins(spendableCoins), price: coins(coinOffer.price) })
          : undefined;

  const buttons: (ButtonProps & { id: AccessOffer['type'] | 'SIGN_UP' | 'SIGN_IN' })[] = [];
  if (decision.requiresAccount) {
    buttons.push(
      { id: 'SIGN_UP', label: t('access.createAccount'), onClick: onSignUp },
      { id: 'SIGN_IN', label: t('access.signIn'), onClick: onSignIn },
    );
  } else {
    if (coinOffer && !isWalletFrozen) {
      buttons.push(
        affordable
          ? {
              id: 'COINS',
              label: t('access.unlockFor', { coins: coins(coinOffer.price) }),
              onClick: () => onUnlockCoins(coinOffer.price),
            }
          : {
              id: 'COINS',
              label: t('access.getCoins'),
              onClick: () => onGetCoins(coinOffer.price - (spendableCoins ?? 0)),
            },
      );
    }
    if (adOffer) {
      buttons.push({
        id: 'REWARDED_AD',
        iconStart: Clapperboard,
        label: t('access.watchAd'),
        onClick: onWatchAd,
        disabled: adBlock !== undefined,
        describedBy: 'app-ad-note',
      });
    }
    if (premiumOffer) {
      buttons.push({
        id: 'PREMIUM',
        variant: 'premium',
        label: t(premiumOffer.fromTier === 'PREMIUM' ? 'access.getPremium' : 'access.seePlans'),
        onClick: onGetPremium,
      });
    }
  }

  return (
    <>
      {lead && <p className="mt-2 max-w-sm text-body-md text-fg-muted">{lead}</p>}
      {(priceChanged || isWalletFrozen) && (
        <div className="mt-4 w-full text-start">
          {priceChanged && coinOffer && (
            <Banner variant="info" body={t('access.priceChanged', { coins: coins(coinOffer.price) })} />
          )}
          {isWalletFrozen && <Banner variant="warning" body={t('errors.WALLET_FROZEN')} />}
        </div>
      )}
      <div className="mt-6 grid w-full gap-(--vy-locked-episode-cta-gap)">
        {buttons.map(({ id, ...button }, index) => (
          <div key={id} className="grid gap-1.5">
            <Button
              size="lg"
              fullWidth
              variant={index === 0 && id !== 'PREMIUM' ? 'primary' : 'secondary'}
              testId={`app-unlock-${id.toLowerCase()}`}
              {...button}
              loading={pending === id}
              disabled={button.disabled || (pending !== undefined && pending !== id)}
            />
            {id === 'COINS' && affordable && coinOffer?.approximateMoney && (
              <span className="text-caption text-fg-subtle">
                {t('access.approx', { money: format.money(coinOffer.approximateMoney) })}
              </span>
            )}
            {id === 'REWARDED_AD' && adOffer && (
              <span id="app-ad-note" className="text-caption text-fg-subtle">
                {adBlock ?? adTerms(adOffer, t, format)}
              </span>
            )}
            {id === 'PREMIUM' && premiumOffer && isNamedPlan(premiumOffer.fromTier) && (
              <span className="text-caption text-fg-subtle">
                {t('access.planFrom', { plan: t(`access.plan${premiumOffer.fromTier}`) })}
              </span>
            )}
          </div>
        ))}
      </div>
      {decision.requiresAccount && coinOffer && (
        <p className="mt-4 max-w-sm text-body-sm text-fg-subtle">
          {t('access.guestPrice', { coins: coins(coinOffer.price), ad: adOffer ? 'yes' : 'no' })}
        </p>
      )}
      {autoUnlock && coinOffer && !decision.requiresAccount && (
        <div className="mt-4 w-full border-t border-line-subtle pt-2 text-start">
          <Switch
            checked={autoUnlock.enabled}
            onChange={autoUnlock.onChange}
            label={t('access.autoUnlock')}
            description={t('access.autoUnlockHelp')}
          />
        </div>
      )}
      {quiet}
    </>
  );
}

const isNamedPlan = (tier: string): tier is 'BASIC' | 'STANDARD' | 'PREMIUM' =>
  tier === 'BASIC' || tier === 'STANDARD' || tier === 'PREMIUM';

type AdOffer = NonNullable<Offers['REWARDED_AD']>;

/** What one ad gives, before anybody watches it: how much, for how long, and what is left of today (BR-214). */
function adTerms({ scope, duration, quota }: AdOffer, t: Translator, format: Formatter): string {
  return [
    scope === 'SEASON' ? t('access.adForSeason') : scope === 'BUNDLE' ? t('access.adForBundle') : undefined,
    duration.mode === 'PERIOD'
      ? t('access.adFor', { n: duration.hours })
      : duration.mode === 'FIXED_END'
        ? t('access.adUntil', { date: format.date(duration.endsAt, 'dateTime') })
        : undefined,
    quota ? t('access.adsLeft', { left: quota.remainingToday, limit: quota.dailyLimit }) : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Why no ad can be watched now. A missing consent does not block: the click asks for it. */
function adBlockText(
  { blockedBy, quota, retryAt }: AdOffer,
  t: Translator,
  format: Formatter,
): string | undefined {
  switch (blockedBy) {
    case null:
    case 'CONSENT_REQUIRED':
      return undefined;
    case 'LIMIT_DAILY':
      return quota
        ? t('access.adLimitDaily', {
            limit: quota.dailyLimit,
            date: format.date(quota.resetsAt, 'dateTime'),
          })
        : t('errors.AD_CAP_DAILY');
    case 'LIMIT_WEEKLY':
      return t('access.adLimitWeekly');
    case 'LIMIT_TITLE':
      return t('access.adLimitTitle');
    case 'COOLDOWN':
      return retryAt ? t('access.adWait', { time: format.date(retryAt, 'time') }) : t('errors.AD_COOLDOWN');
    case 'ATTEMPT_IN_PROGRESS':
      return t('errors.SESSION_IN_PROGRESS');
    default:
      return t('errors.AD_NOT_ELIGIBLE');
  }
}
