'use client';

import type { AccessOffer, AccessResult, CatalogImage } from '@platform/contracts';
import {
  ChevronRight,
  Coins,
  Crown,
  Lock,
  LockOpen,
  LogIn,
  TvMinimalPlay,
  UserRoundPlus,
  type LucideIcon,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/Choice';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Spinner } from '@/components/ui/Spinner';
import type { Formatter } from '@/i18n/format';
import { useI18n } from '@/i18n/provider';
import type { Translator } from '@/i18n/translator';
import { useOnline } from '@/lib/utils/useOnline';
import { coverSize, faceOf, placeFace, type Placement } from './framing';
import { LockedSheetActionsContext } from './lockedSheetActions';
import { MediaImage } from './MediaImage';

export interface LockedEpisodeSheetProps {
  /** Fills the frame behind the sheet. */
  cover: CatalogImage | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Null for a film. */
  episodeNumber: number | null;
  /** Title of the episode or of the film. Null: the sheet is named after its number. */
  title: string | null;
  /** How many episodes are free: said when there is no way to open the others. */
  freeEpisodeCount?: number;
  /** Answer of `playback.getEpisodeAccess`. Undefined while it loads. This sheet never decides about access (BR-200). */
  access: AccessResult | undefined;
  error?: unknown;
  onRetry?: () => void;
  /** The offer that is running. The other buttons wait. */
  pending?: AccessOffer['type'];
  /** After PRICE_CHANGED: says that nothing was charged. `access` already holds the new price. */
  priceChanged?: boolean;
  /** Paid: the shackle opens and the balance after the payment shows, until the player takes the frame. */
  opened?: boolean;
  /**
   * The price on the button. The server refuses when it has changed. This and the next handlers are optional: an offer
   * without one has no screen behind it yet and is left out, so no button leads nowhere. Left out, they come from a
   * `LockedSheetActionsContext` above the sheet, if there is one.
   */
  onUnlockCoins?: (expectedPrice: number) => void;
  /** Coins that are missing. */
  onGetCoins?: (shortfall: number) => void;
  /** Also called when the offer has `consentRequired`: show the consent form of the network, then the ad. */
  onWatchAd?: () => void;
  onGetPremium?: () => void;
  onSignUp?: () => void;
  onSignIn?: () => void;
  /** Page with the episodes that can be watched. */
  seriesHref?: string;
  /** Left out for minors and when the feature is off. */
  autoUnlock?: { enabled: boolean; onChange: (enabled: boolean) => void };
}

const USUAL_RATIO = 9 / 16;
/** A flick, in pixels per millisecond. */
const FLICK = 0.5;
const CLOSE_PAST = 0.4;

/**
 * The locked episode (V11, QUALITY_BAR). It fills the frame of the player: the still of the episode, and over its lower
 * part a sheet with what the resolver returned, in the order of BR-204: coins, one rewarded ad, a plan. The price and
 * the conditions stand inside of each button, "Not now" is always there, and nothing counts down to push anybody.
 *
 * The picture moves together with the sheet, so that the face stays visible above it. Both follow the finger.
 */
export function LockedEpisodeSheet(given: LockedEpisodeSheetProps) {
  const props = useWiredActions(given);
  const { cover, open, onOpenChange, episodeNumber, title, access, error, onRetry, opened } = props;
  const { t } = useI18n();
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const scrim = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLElement>(null);
  const placement = useRef<Placement>({ scale: 1, shift: 0 });
  const focus = cover?.focus;
  const ratio = cover?.width && cover.height ? cover.width / cover.height : USUAL_RATIO;

  const denied = access?.decision.status === 'DENY';
  const state = denied
    ? t(episodeNumber === null ? 'access.unavailableFilm' : 'access.unavailableTitle')
    : episodeNumber === null
      ? t('access.lockedFilm')
      : t('access.lockedTitle', { n: episodeNumber });

  /** 0 = the sheet is open, 1 = it has gone and the picture has the whole frame. */
  const place = useCallback((progress: number) => {
    const { scale, shift } = placement.current;
    if (!picture.current) return;
    picture.current.style.transform = `translateY(${shift * (1 - progress)}px) scale(${scale + (1 - scale) * progress})`;
  }, []);
  const measure = useCallback(() => {
    const frame = root.current;
    if (!frame || !picture.current || !sheet.current) return;
    const size = { width: frame.clientWidth, height: frame.clientHeight };
    if (size.width === 0) return;
    const full = coverSize(size, ratio);
    Object.assign(picture.current.style, {
      width: `${full.width}px`,
      height: `${full.height}px`,
      marginInlineStart: `${-full.width / 2}px`,
    });
    placement.current = placeFace({ ...size, sheet: sheet.current.offsetHeight }, full, faceOf(focus));
  }, [focus, ratio]);

  const isOpen = useRef(open);
  const onResize = useEffectEvent(() => {
    measure();
    place(isOpen.current ? 0 : 1);
  });
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => onResize());
    observer.observe(root.current!);
    observer.observe(sheet.current!);
    return () => observer.disconnect();
  }, []);

  const opener = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    const was = isOpen.current;
    isOpen.current = open;
    measure();
    const show = () => {
      root.current?.setAttribute('data-state', open ? 'open' : 'closed');
      place(open ? 0 : 1);
      // The sheet is `invisible` until this state lands, and an invisible heading cannot take the focus: a sheet that
      // mounts already open (or a busy frame) gets it here, unless the person has moved into it already.
      if (open && !sheet.current?.contains(document.activeElement))
        heading.current?.focus({ preventScroll: true });
    };
    // The first frame shows the whole picture; then the sheet arrives and the picture makes room for it.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(show);
    });
    // A busy or hidden tab may paint no frame for a long time: the sheet still has to be there.
    const late = setTimeout(show, 150);
    if (!first.current && was !== open) (open ? heading : opener).current?.focus({ preventScroll: true });
    if (first.current && open) heading.current?.focus({ preventScroll: true });
    first.current = false;
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(late);
    };
  }, [open, measure, place]);

  // ---- dragging: 1:1 with the finger, resistance above the top, closes by distance or by speed ----
  const drag = useRef<{ id: number; from: number; start: number; y: number; points: [number, number][] }>(
    null,
  );
  const follow = (y: number) => {
    const progress = Math.min(1, Math.max(0, y / sheet.current!.offsetHeight));
    sheet.current!.style.transform = `translateY(${y}px)`;
    scrim.current!.style.opacity = String(0.48 * (1 - progress));
    place(progress);
  };
  const onPointerDown = (event: PointerEvent) => {
    if (drag.current || !open) return;
    const now = new DOMMatrix(getComputedStyle(sheet.current!).transform).m42;
    drag.current = {
      id: event.pointerId,
      from: event.clientY,
      start: now,
      y: now,
      points: [[event.timeStamp, event.clientY]],
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    root.current!.setAttribute('data-dragging', '');
    follow(now);
  };
  const onPointerMove = (event: PointerEvent) => {
    const { current } = drag;
    if (!current || current.id !== event.pointerId) return;
    current.points = [...current.points.slice(-4), [event.timeStamp, event.clientY]];
    const y = current.start + event.clientY - current.from;
    current.y = y < 0 ? -(-y * 90 * 0.55) / (90 + 0.55 * -y) : y;
    follow(current.y);
  };
  const onPointerEnd = (event: PointerEvent) => {
    const { current } = drag;
    if (!current || current.id !== event.pointerId) return;
    drag.current = null;
    const [from, to] = [current.points[0]!, current.points.at(-1)!];
    const speed = to[0] > from[0] ? (to[1] - from[1]) / (to[0] - from[0]) : 0;
    const past = current.y > sheet.current!.offsetHeight * CLOSE_PAST && speed > -0.11;
    const close = event.type === 'pointerup' && (speed > FLICK || past);
    root.current!.removeAttribute('data-dragging');
    // The transition starts from where the finger let go.
    void sheet.current!.offsetHeight;
    sheet.current!.style.transform = '';
    scrim.current!.style.opacity = '';
    if (close) onOpenChange(false);
    else place(0);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      onOpenChange(false);
    }
    if (event.key !== 'Tab') return;
    const stops = [
      ...sheet.current!.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled)'),
    ];
    const edge = event.shiftKey ? stops[0] : stops.at(-1);
    const focused = document.activeElement;
    if (focused !== edge && !(event.shiftKey && focused === heading.current)) return;
    event.preventDefault();
    (event.shiftKey ? stops.at(-1) : stops[0])?.focus();
  };

  return (
    <div
      ref={root}
      data-state="closed"
      className={clsx(
        'group/locked absolute inset-0 overflow-hidden bg-canvas text-fg',
        'data-dragging:*:transition-none!',
      )}
      data-theme="dark"
    >
      <div
        ref={picture}
        aria-hidden
        className={clsx(
          'absolute start-1/2 top-0 origin-top will-change-transform',
          'transition-transform duration-(--vy-duration-base) ease-standard',
          'group-data-[state=open]/locked:duration-(--vy-duration-moderate) group-data-[state=open]/locked:ease-enter',
          'motion-reduce:transition-none',
        )}
      >
        <MediaImage image={cover} alt="" sizes="(min-width: 840px) 60vh, 120vw" priority />
      </div>
      <div
        ref={scrim}
        aria-hidden
        onClick={() => open && onOpenChange(false)}
        className={clsx(
          'absolute inset-0 bg-black opacity-0 transition-opacity duration-(--vy-duration-base) ease-standard',
          'group-data-[state=open]/locked:opacity-[0.48] group-data-[state=open]/locked:duration-(--vy-duration-moderate) group-data-[state=open]/locked:ease-enter',
          !open && 'pointer-events-none',
        )}
      />

      <div
        inert={open}
        className={clsx(
          'absolute inset-x-4 bottom-[calc(1.5rem+env(safe-area-inset-bottom,0px))] opacity-0 transition-opacity duration-(--vy-duration-fade)',
          'group-data-[state=closed]/locked:opacity-100',
        )}
      >
        <Button
          ref={opener}
          variant="primary"
          size="lg"
          fullWidth
          iconStart={Lock}
          label={
            episodeNumber === null ? t('access.openFilm') : t('access.openEpisode', { n: episodeNumber })
          }
          onClick={() => onOpenChange(true)}
          testId="app-locked-reopen"
        />
      </div>

      <section
        ref={sheet}
        role="dialog"
        aria-labelledby={title ? `${id}-state ${id}-title` : `${id}-title`}
        data-testid="app-locked-sheet"
        inert={!open}
        onKeyDown={onKeyDown}
        className={clsx(
          'invisible absolute inset-x-0 bottom-0 max-h-[calc(100%-3.5rem)] translate-y-full overflow-y-auto overscroll-contain rounded-t-sheet bg-surface-2 pb-safe shadow-e4 will-change-transform',
          'transition-[transform,visibility,opacity] duration-(--vy-duration-base) ease-standard',
          // Opening shows the sheet at once (it slides in from below the frame), so its heading can take the focus in the
          // same frame; closing keeps it visible until it has slid out.
          'group-data-[state=open]/locked:visible group-data-[state=open]/locked:transition-[transform,opacity] group-data-[state=open]/locked:translate-y-0 group-data-[state=open]/locked:duration-(--vy-duration-moderate) group-data-[state=open]/locked:ease-enter',
          'motion-reduce:translate-y-0 motion-reduce:opacity-0 motion-reduce:duration-100! motion-reduce:group-data-[state=open]/locked:opacity-100',
        )}
      >
        <div
          className="cursor-grab touch-none px-5 pt-2.5 max-[23.4em]:px-4"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        >
          <span className="mx-auto block h-1 w-9 rounded-full bg-line-strong" aria-hidden />
          <h2
            ref={heading}
            id={`${id}-title`}
            tabIndex={-1}
            dir="auto"
            className="mt-3 type-headline-md text-balance hyphens-auto outline-none [overflow-wrap:break-word] max-h-[43em]:mt-2"
          >
            {title ?? state}
          </h2>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 text-body-md text-fg-muted">
            {title && (
              <span id={`${id}-state`} className="flex items-center gap-2">
                <Shackle opened={opened} />
                {state}
              </span>
            )}
            {access && <Balance access={access} />}
          </div>
        </div>
        {error && !access ? (
          <ErrorState error={error} onRetry={onRetry} compact />
        ) : access ? (
          <Offers {...props} access={access} />
        ) : (
          <LoadingRegion className="grid gap-2 px-5 pt-4 max-[23.4em]:px-4">
            <Skeleton className="h-16 rounded-control" />
            <Skeleton className="h-16 rounded-control" />
          </LoadingRegion>
        )}
        <div className="flex flex-wrap justify-between px-2 py-1">
          <Button
            variant="ghost"
            size="lg"
            label={t(denied ? 'common.close' : 'access.notNow')}
            onClick={() => onOpenChange(false)}
          />
        </div>
      </section>
    </div>
  );
}

/** Handlers the page did not pass come from the provider above, bound to this episode and its address. */
function useWiredActions(props: LockedEpisodeSheetProps): LockedEpisodeSheetProps {
  const actions = use(LockedSheetActionsContext);
  const { access, seriesHref } = props;
  if (!actions || !access) return props;
  const here = () =>
    seriesHref && access.number !== null ? `${seriesHref}/ep/${access.number}` : window.location.pathname;
  const given = Object.fromEntries(Object.entries(props).filter(([, value]) => value !== undefined));
  return {
    ...actions.stateOf(access.episodeId),
    onUnlockCoins: (price) => actions.unlockCoins(access, price, here()),
    onGetCoins: (shortfall) => actions.getCoins(access, shortfall, here()),
    onWatchAd: () => actions.watchAd(access, here()),
    onGetPremium: () => actions.getPremium(access, here()),
    onSignUp: () => actions.signUp(access, here()),
    onSignIn: () => actions.signIn(access, here()),
    ...(given as Partial<LockedEpisodeSheetProps>),
    access,
  } as LockedEpisodeSheetProps;
}

/** The closed lock, and after paying the open one: the shackle lifts while the closed one fades. */
function Shackle({ opened }: { opened?: boolean }) {
  const motion =
    'transition-[opacity,translate] duration-(--vy-duration-slow) ease-cinematic motion-reduce:duration-100';
  return (
    <span className="relative size-[18px] shrink-0 text-accent-fg" aria-hidden>
      <Lock size={18} strokeWidth={2} className={clsx('absolute inset-0', motion, opened && 'opacity-0')} />
      <LockOpen
        size={18}
        strokeWidth={2}
        className={clsx(
          'absolute inset-0',
          motion,
          opened ? 'opacity-100' : 'translate-y-0.5 opacity-0 motion-reduce:translate-y-0',
        )}
      />
    </span>
  );
}

function Balance({ access }: { access: AccessResult }) {
  const { t } = useI18n();
  const { decision, spendableCoins } = access;
  const coins = 'offers' in decision && decision.offers.some((offer) => offer.type === 'COINS');
  if (!coins || spendableCoins === null) return null;
  return (
    <span className="ms-auto whitespace-nowrap text-fg tabular-nums">
      {t('access.youHave', { coins: t('common.coins', { n: spendableCoins }) })}
    </span>
  );
}

interface Choice {
  id: AccessOffer['type'] | 'GET_COINS' | 'SIGN_UP' | 'SIGN_IN';
  icon: LucideIcon;
  label: string;
  /** Price, duration and conditions: they are read before the tap. */
  notes: (string | undefined)[];
  onClick: () => void;
  disabled?: boolean;
  premium?: boolean;
}

type OfferMap = { [T in AccessOffer['type']]?: Extract<AccessOffer, { type: T }> };

function Offers({
  access,
  pending,
  priceChanged,
  opened,
  autoUnlock,
  freeEpisodeCount,
  episodeNumber,
  seriesHref,
  onUnlockCoins,
  onGetCoins,
  onWatchAd,
  onGetPremium,
  onSignUp,
  onSignIn,
}: LockedEpisodeSheetProps & { access: AccessResult }) {
  const { t, format } = useI18n();
  const online = useOnline();
  const { decision, spendableCoins, isWalletFrozen } = access;
  const coins = (n: number) => t('common.coins', { n });
  const padding = 'px-5 max-[23.4em]:px-4';

  if (decision.status === 'ALLOW' || opened) {
    return (
      <p
        className={clsx('flex items-center gap-3 pt-4 pb-2 text-body-md text-fg-muted', padding)}
        role="status"
        data-testid="app-locked-opening"
      >
        <Spinner size={20} />
        {t(opened ? 'access.unlockedOpening' : 'access.opening')}
      </p>
    );
  }
  if (decision.status === 'DENY') {
    return (
      <p className={clsx('pt-3 pb-2 text-body-md text-fg-muted', padding)}>
        {t(`errors.${decision.reason}`)}
      </p>
    );
  }

  const offers: OfferMap = Object.fromEntries(decision.offers.map((offer) => [offer.type, offer]));
  const { COINS: coinOffer, REWARDED_AD: adOffer, PREMIUM: premiumOffer } = offers;
  const choices: Choice[] = [];
  const lead =
    decision.status !== 'LOCKED_PREMIUM'
      ? undefined
      : decision.reason === 'EARLY_RELEASE' && decision.opensAt
        ? t('access.lockedEarly', { date: format.date(decision.opensAt, 'dayLong') })
        : t('access.lockedPremiumOnly');

  // A guest whom the owner lets watch rewarded ads (D-035) gets a real ad offer: its `quota` is set. Then the ad comes
  // first and an account is only an option, for purchases.
  const guestAd =
    decision.requiresAccount && adOffer && adOffer.quota !== null && onWatchAd ? adOffer : undefined;
  if (guestAd && onWatchAd) {
    const blocked = adBlockText(guestAd, t, format);
    choices.push({
      id: 'REWARDED_AD',
      icon: TvMinimalPlay,
      label: t(episodeNumber === null ? 'access.watchAdFilm' : 'access.watchAd'),
      notes: blocked ? [blocked] : adTerms(guestAd, t, format),
      onClick: onWatchAd,
      disabled: blocked !== undefined,
    });
  }
  if (decision.requiresAccount) {
    // An account opens nothing by itself: without an offer behind it the sheet does not ask for one. Next to an ad for
    // guests it is only a quiet line below the offers: nobody has to register to watch (founder, 2026-12-22).
    if (decision.offers.length > 0 && onSignUp && onSignIn && !guestAd) {
      choices.push(
        {
          id: 'SIGN_UP',
          icon: UserRoundPlus,
          label: t('access.createAccount'),
          notes: [
            coinOffer || adOffer
              ? t('access.guestPrice', {
                  coins: coinOffer ? coins(coinOffer.price) : '',
                  way: coinOffer && adOffer ? 'both' : coinOffer ? 'coins' : 'ad',
                })
              : undefined,
            t('access.keepsProgress'),
          ],
          onClick: onSignUp,
        },
        { id: 'SIGN_IN', icon: LogIn, label: t('access.signIn'), notes: [], onClick: onSignIn },
      );
    }
  } else {
    if (coinOffer && !isWalletFrozen) {
      const left = (spendableCoins ?? 0) - coinOffer.price;
      if (left >= 0 && onUnlockCoins) {
        choices.push({
          id: 'COINS',
          icon: Coins,
          label: t('access.unlockFor', { coins: coins(coinOffer.price) }),
          notes: [
            t('access.unlockForever', { coins: coins(left) }),
            coinOffer.approximateMoney
              ? t('access.approx', { money: format.money(coinOffer.approximateMoney) })
              : undefined,
          ],
          onClick: () => onUnlockCoins(coinOffer.price),
        });
      } else if (left < 0 && onGetCoins) {
        choices.push({
          id: 'GET_COINS',
          icon: Coins,
          label: t('access.getCoins'),
          notes: [t('access.youNeed', { price: coins(coinOffer.price), missing: coins(-left) })],
          onClick: () => onGetCoins(-left),
        });
      }
    }
    if (adOffer && onWatchAd) {
      const blocked = adBlockText(adOffer, t, format);
      choices.push({
        id: 'REWARDED_AD',
        icon: TvMinimalPlay,
        label: t(episodeNumber === null ? 'access.watchAdFilm' : 'access.watchAd'),
        notes: blocked ? [blocked] : adTerms(adOffer, t, format),
        onClick: onWatchAd,
        disabled: blocked !== undefined,
      });
    }
    if (premiumOffer && onGetPremium) {
      choices.push({
        id: 'PREMIUM',
        icon: Crown,
        label: t('access.seePlans'),
        notes: isNamedPlan(premiumOffer.fromTier)
          ? [t('access.planFrom', { plan: t(`access.plan${premiumOffer.fromTier}`) })]
          : [],
        onClick: onGetPremium,
        premium: true,
      });
    }
  }

  return (
    <div className={clsx('pt-4 max-h-[43em]:pt-3', padding)}>
      {lead && <p className="mb-3 text-body-md text-fg-muted">{lead}</p>}
      {/* Money, ads and accounts fail closed without a network (SCREENS 0.2 Off): every way in waits, and says why. */}
      {!online && (
        <p className="mb-3 text-body-md text-fg-muted" role="status" data-testid="app-locked-offline">
          {t(choices.length > 0 ? 'access.offline' : 'common.offlineTitle')}
        </p>
      )}
      {(priceChanged || isWalletFrozen) && (
        <div className="mb-3">
          {priceChanged && coinOffer && (
            <Banner variant="info" body={t('access.priceChanged', { coins: coins(coinOffer.price) })} />
          )}
          {isWalletFrozen && <Banner variant="warning" body={t('errors.WALLET_FROZEN')} />}
        </div>
      )}
      {choices.length === 0 ? (
        <>
          <p className="text-body-md text-fg-muted" data-testid="app-locked-reason">
            {episodeNumber === null
              ? t('access.noWayYetFilm')
              : t('access.noWayYet', {
                  free: freeEpisodeCount ?? 0,
                  episodes:
                    freeEpisodeCount === 1
                      ? t('access.episode', { n: 1 })
                      : t('viewer.episodeRange', { from: 1, to: freeEpisodeCount ?? 0 }),
                })}
          </p>
          {seriesHref && (
            <div className="pt-4">
              <Button
                fullWidth
                size="lg"
                label={t(episodeNumber === null ? 'access.backToFilm' : 'access.backToSeries')}
                iconEnd={ChevronRight}
                href={seriesHref}
              />
            </div>
          )}
        </>
      ) : (
        <div className="grid gap-2">
          {choices.map(({ id, ...choice }, index) => (
            <OfferButton
              key={id}
              {...choice}
              main={index === 0 && !choice.premium}
              loading={pending === id}
              disabled={!online || choice.disabled || (pending !== undefined && pending !== id)}
              testId={`app-unlock-${id.toLowerCase()}`}
            />
          ))}
        </div>
      )}
      {guestAd && onSignUp && onSignIn && (
        <div className="mt-3 text-center text-body-sm text-fg-muted">
          <p>{t('access.accountOptional')}</p>
          <div className="flex flex-wrap justify-center gap-x-6">
            <Button
              variant="link"
              label={t('access.signIn')}
              disabled={!online || pending !== undefined}
              onClick={onSignIn}
              testId="app-unlock-sign_in"
            />
            <Button
              variant="link"
              label={t('access.createAccountShort')}
              disabled={!online || pending !== undefined}
              onClick={onSignUp}
              testId="app-unlock-sign_up"
            />
          </div>
        </div>
      )}
      {autoUnlock && coinOffer && !decision.requiresAccount && onUnlockCoins && (
        <div className="mt-3 border-t border-line-subtle pt-1">
          <Switch
            checked={autoUnlock.enabled}
            onChange={autoUnlock.onChange}
            disabled={!online}
            label={t('access.autoUnlock')}
            description={t('access.autoUnlockHelp')}
          />
        </div>
      )}
    </div>
  );
}

/**
 * One shape for every offer: the sign says what you pay with, the text has the price and the conditions. Only the first
 * one is Lumen and acts at once; the others lead to a next step and carry a chevron.
 */
function OfferButton({
  icon: Icon,
  label,
  notes,
  main,
  premium,
  loading,
  disabled,
  onClick,
  testId,
}: Omit<Choice, 'id'> & { main: boolean; loading: boolean; testId: string }) {
  const id = useId();
  const lines = notes.filter((note) => note !== undefined);
  return (
    <button
      type="button"
      // The offer is the name, its conditions are the description: a list of buttons stays short to hear.
      aria-labelledby={id}
      aria-describedby={lines.length > 0 ? lines.map((_, index) => `${id}-${index}`).join(' ') : undefined}
      disabled={disabled}
      aria-busy={loading || undefined}
      onClick={() => !loading && onClick()}
      data-testid={testId}
      className={clsx(
        'grid w-full grid-cols-[1.5rem_1fr_1.25rem] items-center gap-x-3 rounded-control border px-3.5 py-2.5 text-start tabular-nums max-h-[43em]:py-2 max-[23.4em]:px-3',
        'transition-[scale,background-color] duration-(--vy-duration-base) ease-enter active:scale-[0.98] active:duration-(--vy-duration-instant)',
        disabled
          ? 'border-(--vy-button-disabled-border) bg-(--vy-button-disabled-bg) text-fg-muted active:scale-100'
          : main
            ? 'border-transparent bg-accent text-fg-on-accent hover:bg-accent-hover active:bg-accent-pressed'
            : 'border-line bg-surface-3 hover:bg-surface-raised active:bg-surface-raised',
      )}
    >
      {loading ? (
        <Spinner size={24} />
      ) : (
        <Icon
          size={24}
          strokeWidth={1.75}
          aria-hidden
          className={clsx(!main && !disabled && (premium ? 'text-premium' : 'text-fg-muted'))}
        />
      )}
      <span id={id} className="type-title-md">
        {label}
      </span>
      {!main && !disabled ? (
        <ChevronRight size={20} strokeWidth={2} className="flip-rtl text-fg-subtle" aria-hidden />
      ) : (
        <span />
      )}
      {lines.map((note, index) => (
        <span
          key={note}
          id={`${id}-${index}`}
          className={clsx('col-span-2 col-start-2 text-body-sm', !main && 'text-fg-muted')}
        >
          {note}
        </span>
      ))}
    </button>
  );
}

const isNamedPlan = (tier: string): tier is 'BASIC' | 'STANDARD' | 'PREMIUM' =>
  tier === 'BASIC' || tier === 'STANDARD' || tier === 'PREMIUM';

type AdOffer = NonNullable<OfferMap['REWARDED_AD']>;

/** What one ad gives, before anybody watches it: how much, for how long, and what is left of today (BR-214). */
function adTerms(
  { scope, duration, quota }: AdOffer,
  t: Translator,
  format: Formatter,
): (string | undefined)[] {
  const time =
    duration.mode === 'PERIOD'
      ? t('access.adFor', { n: duration.hours })
      : duration.mode === 'FIXED_END'
        ? t('access.adUntil', { date: format.date(duration.endsAt, 'dateTime') })
        : undefined;
  return [
    scope === 'SEASON' ? t('access.adForSeason') : scope === 'BUNDLE' ? t('access.adForBundle') : undefined,
    time,
    quota
      ? t('access.adsLeft', {
          left: quota.remainingToday,
          limit: quota.dailyLimit,
          time: format.date(quota.resetsAt, 'time'),
        })
      : undefined,
  ];
}

/** Why no ad can be watched now. A consent form to answer (`consentRequired`) is no block: the click shows it. */
function adBlockText(
  { blockedBy, quota, retryAt }: AdOffer,
  t: Translator,
  format: Formatter,
): string | undefined {
  switch (blockedBy) {
    case null:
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
