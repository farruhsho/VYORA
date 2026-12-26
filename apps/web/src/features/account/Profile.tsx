'use client';

import type { Me } from '@platform/contracts';
import { clsx } from 'clsx';
import {
  Briefcase,
  ChevronRight,
  Crown,
  Database,
  Download,
  ExternalLink,
  FileText,
  Gift,
  Heart,
  History,
  KeyRound,
  Languages,
  Lock,
  LockOpen,
  LogOut,
  Play,
  PlaySquare,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  UserRound,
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
import { useContinueWatching, useFavorites, useHistory } from '@/features/library/queries';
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
      className="mx-auto grid w-full max-w-140 grid-cols-[minmax(0,1fr)] gap-5"
      data-testid="app-profile-hub"
    >
      <OfflineNotice />
      {me ? <Identity me={me} /> : <GuestCard />}
      {me && <AccountNotices me={me} />}
      {me && <WalletCard me={me} />}
      <Mine signedIn={me !== null} />
      <Settings me={me} />
      <Documents />
      {me && <SignOut />}
    </div>
  );
}

// ---- header ----------------------------------------------------------------------------------------

function Identity({ me }: { me: Me }) {
  const { t, format } = useI18n();
  const [open, setOpen] = useState(false);
  const vip = me.premium.isActive;
  return (
    <header className="grid gap-3">
      <div className="flex items-center gap-4">
        <span
          className={clsx(
            'shrink-0 rounded-full p-0.5',
            vip ? 'bg-linear-to-br from-premium to-flame-500' : 'bg-linear-to-br from-iris-500 to-sky-500',
          )}
        >
          <span className="block rounded-full bg-base p-0.5">
            <Avatar name={me.displayName} size="xl" />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h1 className="truncate text-[18px] leading-6 font-semibold" dir="auto">
              {me.displayName}
            </h1>
            <PlanBadge vip={vip} />
          </div>
          {me.email && (
            <p className="mt-0.5 truncate text-[13px] text-fg-muted">
              {/* Masked against a glance over the shoulder; screen readers get the address itself. */}
              <bdi aria-hidden>{maskEmail(me.email)}</bdi>
              <span className="sr-only">{me.email}</span>
            </p>
          )}
          <p className="mt-0.5 text-[12px] text-fg-subtle">
            {t('account.memberSince', { date: format.date(me.createdAt) })}
          </p>
        </div>
      </div>
      <Button fullWidth label={t('account.editProfile')} onClick={() => setOpen(true)} />
      {open && <EditProfile me={me} onClose={() => setOpen(false)} />}
    </header>
  );
}

function PlanBadge({ vip }: { vip: boolean }) {
  const { t } = useI18n();
  return (
    <span
      className={clsx(
        'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] leading-4 font-semibold',
        vip ? 'bg-premium-subtle text-premium' : 'bg-surface-raised text-fg-muted',
      )}
      data-testid="app-profile-plan"
    >
      {vip && <Crown size={12} strokeWidth={2} aria-hidden />}
      {t(vip ? 'account.hubPlanVip' : 'account.hubPlanFree')}
    </span>
  );
}

/** A guest has everything of a viewer, so the account is a quiet line, not the first thing to do (founder, 2026-12-22). */
function GuestCard() {
  const { t, path } = useI18n();
  return (
    <header className="flex items-center gap-3 rounded-2xl border border-line bg-surface-1 p-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-raised text-fg-muted">
        <UserRound size={20} strokeWidth={1.75} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <h1 className="text-[15px] leading-5 font-semibold">{t('account.guestTitle')}</h1>
        <p className="text-[12px] leading-4 text-fg-muted">{t('account.hubSignInBody')}</p>
      </div>
      {/* One way in: the sign-in page links to sign-up. */}
      <Button
        variant="secondary"
        size="sm"
        label={t('account.hubSignIn')}
        href={path(authPaths.login('/profile'))}
        testId="app-profile-sign-in"
      />
    </header>
  );
}

// ---- wallet ----------------------------------------------------------------------------------------

function WalletCard({ me }: { me: Me }) {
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
      className="rounded-2xl border border-line bg-linear-to-br from-surface-2 to-surface-1 p-4"
      data-testid="app-profile-wallet"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="hub-wallet" className="text-[13px] text-fg-muted">
          {t('account.hubWallet')}
        </h2>
        <Link
          href={path(routes.walletHistory)}
          className="-me-2 inline-flex min-h-11 items-center rounded-lg px-2 text-[13px] text-link hover:underline"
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
            className="truncate text-[26px] leading-8 font-semibold tabular-nums"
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
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Link
          href={path(`${routes.walletHistory}?type=earned`)}
          className="rounded-xl bg-surface-raised/60 p-3 hover:bg-hover"
          data-testid="app-profile-bonuses"
        >
          <span className="flex items-center gap-1.5 text-[12px] text-fg-muted">
            <Gift size={14} strokeWidth={1.75} className="text-coin" aria-hidden />
            {t('account.hubBonuses')}
          </span>
          <span className="mt-1 block text-[15px] font-semibold tabular-nums">
            {bonus === undefined ? '…' : t('common.coins', { n: bonus })}
          </span>
          <span className="mt-0.5 block text-[11px] leading-4 text-fg-subtle">
            {expiry
              ? t('account.hubBonusesExpire', {
                  coins: t('common.coins', { n: expiry.coins }),
                  date: format.date(expiry.expiresAt, 'day'),
                })
              : t('account.hubBonusesHint')}
          </span>
        </Link>
        <div className="rounded-xl bg-surface-raised/60 p-3" data-testid="app-profile-ad-quota">
          <span className="flex items-center gap-1.5 text-[12px] text-fg-muted">
            <PlaySquare size={14} strokeWidth={1.75} className="text-sky-400" aria-hidden />
            {t('account.hubAdUnlocks')}
          </span>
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
                  className="block h-full rounded-full bg-sky-400"
                  style={{
                    width: `${quota.data.dailyLimit ? (quota.data.remainingToday / quota.data.dailyLimit) * 100 : 0}%`,
                  }}
                />
              </span>
              <span className="mt-1 block text-[11px] leading-4 text-fg-subtle">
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

type Tone = 'iris' | 'sky' | 'rose' | 'mint' | 'flame' | 'premium' | 'neutral';

const TONE: Record<Tone, string> = {
  iris: 'bg-iris-500/15 text-iris-300',
  sky: 'bg-sky-500/15 text-sky-300',
  rose: 'bg-rose-500/15 text-rose-300',
  mint: 'bg-mint-500/15 text-mint-300',
  flame: 'bg-flame-500/15 text-flame-300',
  premium: 'bg-premium-subtle text-premium',
  neutral: 'bg-surface-raised text-fg-muted',
};

interface Entry {
  key: string;
  label: string;
  icon: LucideIcon;
  tone: Tone;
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
      <h2 className="mb-1.5 px-1 text-[12px] font-medium tracking-wide text-fg-subtle uppercase">{label}</h2>
      <ul className="divide-y divide-line-subtle overflow-hidden rounded-2xl border border-line-subtle bg-surface-1">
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
  const { label, icon: Icon, tone, href, details, hint, value, leaves } = entry;
  const [open, setOpen] = useState(false);
  const End = leaves ? ExternalLink : ChevronRight;
  const body = (
    <>
      <span className={clsx('grid size-8 shrink-0 place-items-center rounded-lg', TONE[tone])}>
        <Icon size={17} strokeWidth={1.9} aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] leading-5">{label}</span>
        {hint && <span className="block truncate text-[12px] leading-4 text-fg-muted">{hint}</span>}
      </span>
      {value !== undefined && (
        <span className="shrink-0 text-[13px] text-fg-muted tabular-nums">{value}</span>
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
  const row = 'flex min-h-13 w-full items-center gap-3 px-3 py-2 text-start hover:bg-hover';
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
      {open && details && <p className="px-3 pb-3 ps-14 text-[13px] leading-5 text-fg-muted">{details}</p>}
    </>
  );
}

/** "Mine": continue, history, favorites, unlocked, VIP and downloads. A guest's list lives in this browser and works too. */
function Mine({ signedIn }: { signedIn: boolean }) {
  const { t, path, format } = useI18n();
  const history = useHistory();
  const favorites = useFavorites('-addedAt');
  const continuing = useContinueWatching();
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
      key: 'continue',
      label: t('account.hubContinue'),
      icon: Play,
      tone: 'iris',
      href: path('/my-list'),
      value: listCount(t, continuing.data?.pages[0]),
    },
    {
      key: 'history',
      label: t('account.hubHistory'),
      icon: History,
      tone: 'sky',
      href: path('/my-list/history'),
      value: listCount(t, history.data?.pages[0]),
    },
    {
      key: 'favorites',
      label: t('account.hubFavorites'),
      icon: Heart,
      tone: 'rose',
      href: path('/my-list/favorites'),
      value: listCount(t, favorites.data?.pages[0]),
    },
    ...(signedIn
      ? [
          {
            key: 'unlocked',
            label: t('account.tabUnlocked'),
            icon: LockOpen,
            tone: 'mint' as const,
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
      tone: 'premium',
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
        tone: 'premium',
        details: t('account.hubDownloadsHow'),
      }
    : {
        key: 'downloads',
        label: t('account.hubDownloads'),
        icon: Download,
        tone: 'neutral',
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
            hint: t('account.titleHint'),
            icon: UserRound,
            tone: 'neutral' as const,
            href: path('/settings/account'),
          },
          {
            key: 'devices',
            label: t('account.hubDevices'),
            icon: Smartphone,
            tone: 'sky' as const,
            href: path('/settings/devices'),
            value: devices === undefined ? undefined : t('account.hubDevicesCount', { n: devices }),
          },
          {
            key: 'security',
            label: t('account.hubSecurity'),
            hint: t('account.hubSecurityHint'),
            icon: KeyRound,
            tone: 'neutral' as const,
            href: path('/settings/security'),
          },
        ]
      : []),
    {
      key: 'language',
      label: t('account.hubLanguage'),
      icon: Languages,
      tone: 'iris',
      href: path('/settings/language'),
    },
    {
      key: 'playback',
      label: t('account.playbackTitle'),
      hint: t('account.playbackHint'),
      icon: SlidersHorizontal,
      tone: 'neutral',
      href: path('/settings/playback'),
    },
    {
      key: 'privacy',
      label: t('account.privacyTitle'),
      icon: Database,
      tone: 'neutral',
      href: path('/settings/privacy'),
    },
    // The areas show each person only what the roles allow.
    ...(me && (me.permissions.length > 0 || me.mfa.required)
      ? [
          {
            key: 'studio',
            label: t('nav.studio'),
            icon: Briefcase,
            tone: 'neutral' as const,
            href: '/studio',
            leaves: true,
          },
          {
            key: 'admin',
            label: t('nav.admin'),
            icon: ShieldCheck,
            tone: 'neutral' as const,
            href: '/admin',
            leaves: true,
          },
        ]
      : []),
  ];
  return <Group label={t('nav.settings')} entries={entries} />;
}

function Documents() {
  const { t, path } = useI18n();
  return (
    <Group
      label={t('account.documents')}
      entries={PUBLIC_DOCUMENTS.map((name) => ({
        key: `doc-${name}`,
        label: t(documentTitle(name)),
        icon: FileText,
        tone: 'neutral' as const,
        href: path(authPaths.legal(name)),
      }))}
    />
  );
}

function SignOut() {
  const { t } = useI18n();
  const { signOut } = useSession();
  return (
    <button
      type="button"
      onClick={() => void signOut()}
      className="flex min-h-12 items-center justify-center gap-2 rounded-2xl border border-line-subtle bg-surface-1 text-[14px] text-danger hover:bg-hover"
      data-testid="app-profile-sign-out"
    >
      <LogOut size={16} strokeWidth={1.9} aria-hidden />
      {t('nav.signOut')}
    </button>
  );
}
