'use client';

import type { Me } from '@platform/contracts';
import { clsx } from 'clsx';
import {
  ChevronRight,
  Crown,
  Download,
  ExternalLink,
  Heart,
  History,
  Lock,
  LockOpen,
  LogOut,
  type LucideIcon,
} from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { CoinIcon } from '@/components/ui/CoinIcon';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { authPaths } from '@/features/auth/addresses';
import { documentTitle, PUBLIC_DOCUMENTS } from '@/features/legal/documents';
import { useFavorites, useHistory } from '@/features/library/queries';
import { ContinueRail } from '@/features/discover/ContinueRail';
import { useEntitlements } from '@/features/store/queries';
import { useUnlockedSeries, useWallet } from '@/features/wallet/queries';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { AccountNotices } from './AccountNotices';
import { EditProfile } from './EditProfile';
import { listCount, maskEmail, useAdQuota, useSessionList } from './hub';
import { OfflineNotice } from './OfflineNotice';

/**
 * V18, "My profile" as a hub: who I am, my coins and today's bonuses, then one tap to everything that is mine. Every
 * number is the server's; an entry whose screen does not exist is not shown (notifications, help: their pages are not
 * built yet).
 */
export function Profile() {
  const { status, me, error, retry } = useSession();

  if (status === 'error') return <ErrorState error={error} onRetry={retry} />;
  if (status === 'loading') {
    return (
      <LoadingRegion className="mx-auto grid w-full max-w-140 gap-5">
        <Skeleton shape="title" />
        <Skeleton shape="row" />
        <Skeleton shape="row" />
        <Skeleton shape="row" />
      </LoadingRegion>
    );
  }

  return (
    <div
      className="mx-auto grid w-full max-w-140 grid-cols-[minmax(0,1fr)] gap-8 lg:max-w-260 lg:grid-cols-[21rem_minmax(0,1fr)] lg:items-start lg:gap-16"
      data-testid="app-profile-hub"
    >
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
        <OfflineNotice />
        {me ? <Identity me={me} /> : <GuestHead />}
        {me && <AccountNotices me={me} />}
        {me && <WalletPart me={me} />}
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8">
        {/* The rail brings the side padding of a page; here the page has it already. */}
        <div>
          <div className="-mx-4 has-[section]:mb-8 md:-mx-8">
            <ContinueRail />
          </div>
          <Mine signedIn={me !== null} />
        </div>
        <Settings me={me} />
        <Documents />
        {me && <SignOut />}
      </div>
    </div>
  );
}

// ---- header ----------------------------------------------------------------------------------------

function Identity({ me }: { me: Me }) {
  const { t, format } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <header>
      <div className="flex items-center gap-4">
        <Avatar name={me.displayName} size="xl" />
        <div className="min-w-0 flex-1">
          <h1 className="line-clamp-2 type-display-md" dir="auto">
            {me.displayName}
          </h1>
          {me.email && (
            <p className="mt-0.5 truncate text-body-md text-fg-muted">
              {/* Masked against a glance over the shoulder; screen readers get the address itself. */}
              <bdi aria-hidden>{maskEmail(me.email)}</bdi>
              <span className="sr-only">{me.email}</span>
            </p>
          )}
        </div>
      </div>
      <div className="mt-4 flex items-center justify-between gap-4">
        <p className="min-w-0 text-body-sm text-fg-muted">
          <PlanName vip={me.premium.isActive} />
          <span className="block">{t('account.memberSince', { date: format.date(me.createdAt) })}</span>
        </p>
        <Button size="sm" label={t('account.editProfile')} onClick={() => setOpen(true)} />
      </div>
      {open && <EditProfile me={me} onClose={() => setOpen(false)} />}
    </header>
  );
}

function PlanName({ vip }: { vip: boolean }) {
  const { t } = useI18n();
  return (
    <span
      className={clsx('flex items-center gap-1.5 font-medium', vip ? 'text-premium' : 'text-fg')}
      data-testid="app-profile-plan"
    >
      {vip && <Crown size={14} strokeWidth={2} aria-hidden />}
      {t(vip ? 'account.hubPlanVip' : 'account.hubPlanFree')}
    </span>
  );
}

/** A guest has everything of a viewer, so the account is a quiet offer, not the first thing to do (founder, 2026-12-22). */
function GuestHead() {
  const { t, path } = useI18n();
  return (
    <header>
      <h1 className="type-display-md text-balance">{t('account.guestTitle')}</h1>
      <p className="mt-2 mb-4 text-body-md text-fg-muted">{t('account.hubSignInBody')}</p>
      {/* One way in: the sign-in page links to sign-up. */}
      <Button
        variant="secondary"
        label={t('account.hubSignIn')}
        href={path(authPaths.login('/profile'))}
        testId="app-profile-sign-in"
      />
    </header>
  );
}

// ---- wallet ----------------------------------------------------------------------------------------

function WalletPart({ me }: { me: Me }) {
  const { t, path, format } = useI18n();
  const wallet = useWallet();
  const quota = useAdQuota();
  const frozen = wallet.data?.status === 'FROZEN';
  // Web purchases need an adult account (BR-409) and a wallet that is not frozen (BR-358); the wallet says why not.
  const topUp = me.ageBand === 'ADULT' && !frozen ? routes.coinStore : routes.wallet;
  const bonus = wallet.data?.bonus;
  const expiry = wallet.data?.nextExpiry;

  return (
    <section
      aria-labelledby="hub-wallet"
      className="border-t border-line-subtle pt-4"
      data-testid="app-profile-wallet"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="hub-wallet" className="type-title-lg">
          {t('account.hubWallet')}
        </h2>
        <Link
          href={path(routes.walletHistory)}
          className="-me-2 inline-flex min-h-11 items-center rounded-lg px-2 text-body-md text-fg-muted hover:text-fg"
        >
          {t('access.historyTitle')}
        </Link>
      </div>
      <div className="mt-1 flex items-center justify-between gap-3">
        <Link
          href={path(routes.wallet)}
          className="flex min-h-11 min-w-0 items-center gap-2 rounded-lg"
          aria-label={
            wallet.data
              ? t('account.hubBalanceLabel', { coins: t('common.coins', { n: wallet.data.balance }) })
              : t('account.hubWallet')
          }
        >
          <CoinIcon size={26} className="shrink-0 text-coin" />
          <span
            className="truncate text-[2rem] leading-10 font-semibold tabular-nums"
            data-testid="app-profile-balance"
          >
            {wallet.data ? format.number(wallet.data.balance) : wallet.isError ? '—' : '…'}
          </span>
        </Link>
        <Button
          variant="primary"
          label={t('account.hubTopUp')}
          href={path(topUp)}
          testId="app-profile-top-up"
        />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-6">
        <Link
          href={path(`${routes.walletHistory}?type=earned`)}
          className="group block"
          data-testid="app-profile-bonuses"
        >
          <span className="block text-body-sm text-fg-muted group-hover:text-fg">
            {t('account.hubBonuses')}
          </span>
          <span className="mt-1 block text-[15px] font-semibold tabular-nums">
            {bonus === undefined ? '…' : t('common.coins', { n: bonus })}
          </span>
          <span className="mt-0.5 block text-body-sm text-fg-muted">
            {expiry
              ? t('account.hubBonusesExpire', {
                  coins: t('common.coins', { n: expiry.coins }),
                  date: format.date(expiry.expiresAt, 'day'),
                })
              : t('account.hubBonusesHint')}
          </span>
        </Link>
        <div data-testid="app-profile-ad-quota">
          <span className="block text-body-sm text-fg-muted">{t('account.hubAdUnlocks')}</span>
          {quota.data ? (
            <>
              <span className="mt-1 block text-[15px] font-semibold tabular-nums">
                {t('account.hubAdUnlocksValue', {
                  left: quota.data.remainingToday,
                  limit: quota.data.dailyLimit,
                })}
              </span>
              <span
                className="mt-1.5 block h-1 overflow-hidden rounded-full bg-track"
                role="meter"
                aria-label={t('account.hubAdUnlocks')}
                aria-valuemin={0}
                aria-valuemax={quota.data.dailyLimit}
                aria-valuenow={quota.data.remainingToday}
              >
                <span
                  className="block h-full rounded-full bg-fg-muted"
                  style={{
                    width: `${quota.data.dailyLimit ? (quota.data.remainingToday / quota.data.dailyLimit) * 100 : 0}%`,
                  }}
                />
              </span>
              <span className="mt-1 block text-body-sm text-fg-muted">
                {quota.data.remainingToday > 0
                  ? t('account.hubAdUnlocksLeft')
                  : t('account.hubAdUnlocksReset', { time: format.date(quota.data.resetsAt, 'time') })}
              </span>
            </>
          ) : (
            <span className="mt-1 block text-[15px] font-semibold">{quota.isError ? '—' : '…'}</span>
          )}
        </div>
      </div>
    </section>
  );
}

// ---- the lists -------------------------------------------------------------------------------------

interface Entry {
  key: string;
  label: string;
  /** Only on the person's own lists. Settings are words: an icon on every row says nothing about any of them. */
  icon?: LucideIcon;
  /** A link, or a disclosure that opens `details` below the row. */
  href?: string;
  details?: string;
  hint?: string;
  /** A count or a state at the end of the row. */
  value?: ReactNode;
  leaves?: boolean;
}

function Group({ label, entries }: { label: string; entries: readonly Entry[] }) {
  if (entries.length === 0) return null;
  return (
    <section aria-label={label}>
      <h2 className="mb-1 type-title-lg">{label}</h2>
      <ul className="divide-y divide-line-subtle">
        {entries.map((entry) => (
          <li key={entry.key}>
            <HubRow entry={entry} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function HubRow({ entry }: { entry: Entry }) {
  const { label, icon: Icon, href, details, hint, value, leaves } = entry;
  const [open, setOpen] = useState(false);
  const End = leaves ? ExternalLink : ChevronRight;
  const body = (
    <>
      {Icon && <Icon size={20} strokeWidth={1.75} className="shrink-0 text-fg-muted" aria-hidden />}
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] leading-5">{label}</span>
        {hint && <span className="mt-0.5 block text-body-sm text-fg-muted">{hint}</span>}
      </span>
      {value !== undefined && (
        <span className="shrink-0 text-body-md text-fg-muted tabular-nums">{value}</span>
      )}
      <End
        size={16}
        strokeWidth={1.75}
        className={clsx(
          'flip-rtl shrink-0 text-fg-subtle transition-transform',
          details && open && 'rotate-90',
        )}
        aria-hidden
      />
    </>
  );
  // The colour of a pressed row reaches a little past the words, so they keep the line of the headings.
  const row =
    '-mx-2 flex min-h-13 w-[calc(100%+1rem)] items-center gap-3.5 rounded-control px-2 py-2.5 text-start hover:bg-hover';
  if (href) {
    return (
      <Link href={href} className={row} data-testid={`app-profile-${entry.key}`}>
        {body}
      </Link>
    );
  }
  return (
    <>
      <button
        type="button"
        className={row}
        aria-expanded={open}
        onClick={() => setOpen((was) => !was)}
        data-testid={`app-profile-${entry.key}`}
      >
        {body}
      </button>
      {open && details && <p className="ps-8.5 pb-3 text-body-md text-fg-muted">{details}</p>}
    </>
  );
}

/** "Mine": history, favorites, unlocked, VIP and downloads. A guest's list lives in this browser and works too. */
function Mine({ signedIn }: { signedIn: boolean }) {
  const { t, path, format } = useI18n();
  const history = useHistory();
  const favorites = useFavorites('-addedAt');
  const unlocked = useUnlockedSeries();
  const premium = useEntitlements(signedIn);
  const downloads = premium.data?.benefits.downloadsAllowed;

  const vip = premium.data?.isActive;
  const until = premium.data?.accessUntil;

  // A guest has no plan: downloads read as VIP and lead to the plans, which are open to guests too. What works now
  // comes first; a locked entry comes last.
  const download = !signedIn
    ? downloadsEntry(t, path, false)
    : downloads !== undefined
      ? downloadsEntry(t, path, downloads)
      : undefined;
  const entries: Entry[] = [
    ...(download && downloads === true ? [download] : []),
    {
      key: 'history',
      label: t('account.hubHistory'),
      icon: History,
      href: path('/my-list/history'),
      value: listCount(t, history.data?.pages[0]),
    },
    {
      key: 'favorites',
      label: t('account.hubFavorites'),
      icon: Heart,
      href: path('/my-list/favorites'),
      value: listCount(t, favorites.data?.pages[0]),
    },
    ...(signedIn
      ? [
          {
            key: 'unlocked',
            label: t('account.tabUnlocked'),
            icon: LockOpen,
            href: path(routes.unlocked),
            value: listCount(t, unlocked.data?.pages[0]),
          },
        ]
      : []),
    // The money history is one tap away on the wallet card; the plans stay here, open to guests too.
    {
      key: 'vip',
      label: t('account.hubVip'),
      icon: Crown,
      href: path(routes.premium),
      hint: vip
        ? until
          ? t('account.hubVipUntil', { date: format.date(until) })
          : t('account.hubVipActive')
        : t('nav.premiumPitch'),
    },
    ...(download && downloads !== true ? [download] : []),
  ];
  return <Group label={t('account.hubMine')} entries={entries} />;
}

/**
 * Downloads are VIP (plan benefit `downloadsAllowed`). The file goes to the Downloads folder of the device through
 * `features/downloads/useEpisodeDownload`; the server keeps no list of them, so there is no list screen to open.
 * Integration point: when a list of downloads exists, give this entry its `href` instead of `details`.
 */
function downloadsEntry(
  t: ReturnType<typeof useI18n>['t'],
  path: (href: string) => string,
  allowed: boolean,
): Entry {
  return allowed
    ? {
        key: 'downloads',
        label: t('account.hubDownloads'),
        icon: Download,
        details: t('account.hubDownloadsHow'),
      }
    : {
        key: 'downloads',
        label: t('account.hubDownloads'),
        icon: Download,
        href: path(routes.premium),
        value: (
          <span className="inline-flex items-center gap-1 text-premium">
            <Lock size={12} strokeWidth={2} aria-hidden />
            {t('account.hubDownloadsVip')}
          </span>
        ),
      };
}

function Settings({ me }: { me: Me | null }) {
  const { t, path } = useI18n();
  const sessions = useSessionList();
  const devices = sessions.data?.items.length;
  const signedIn = me !== null;

  const entries: Entry[] = [
    ...(signedIn
      ? [
          {
            key: 'account',
            label: t('account.title'),
            href: path('/settings/account'),
          },
          {
            key: 'devices',
            label: t('account.hubDevices'),
            href: path('/settings/devices'),
            value: devices === undefined ? undefined : t('account.hubDevicesCount', { n: devices }),
          },
          {
            key: 'security',
            label: t('account.hubSecurity'),
            href: path('/settings/security'),
          },
        ]
      : []),
    {
      key: 'language',
      label: t('account.hubLanguage'),
      href: path('/settings/language'),
    },
    {
      key: 'playback',
      label: t('account.playbackTitle'),
      href: path('/settings/playback'),
    },
    {
      key: 'privacy',
      label: t('account.privacyTitle'),
      href: path('/settings/privacy'),
    },
    // The areas show each person only what the roles allow.
    ...(me && (me.permissions.length > 0 || me.mfa.required)
      ? [
          {
            key: 'studio',
            label: t('nav.studio'),
            href: '/studio',
            leaves: true,
          },
          {
            key: 'admin',
            label: t('nav.admin'),
            href: '/admin',
            leaves: true,
          },
        ]
      : []),
  ];
  return <Group label={t('nav.settings')} entries={entries} />;
}

/** Read once in a while, so they are small print and not eight more rows. */
function Documents() {
  const { t, path } = useI18n();
  return (
    <nav aria-label={t('account.documents')}>
      <ul className="flex flex-wrap gap-x-5 border-t border-line-subtle pt-3">
        {PUBLIC_DOCUMENTS.map((name) => (
          <li key={name}>
            <Link
              href={path(authPaths.legal(name))}
              className="inline-flex min-h-11 items-center text-body-md text-fg-muted hover:text-fg hover:underline"
              data-testid={`app-profile-doc-${name}`}
            >
              {t(documentTitle(name))}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function SignOut() {
  const { t } = useI18n();
  const { signOut } = useSession();
  return (
    <button
      type="button"
      onClick={() => void signOut()}
      className="inline-flex min-h-11 items-center gap-2 justify-self-start text-[0.9375rem] text-fg-muted hover:text-fg"
      data-testid="app-profile-sign-out"
    >
      <LogOut size={16} strokeWidth={1.9} aria-hidden />
      {t('nav.signOut')}
    </button>
  );
}
