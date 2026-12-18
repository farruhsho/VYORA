'use client';

import type { Me } from '@platform/contracts';
import { Crown, List, LockOpen, ReceiptText, WalletMinimal } from 'lucide-react';
import { useState } from 'react';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { routes } from '@/config/routes';
import { authPaths } from '@/features/auth/addresses';
import { documentTitle, PUBLIC_DOCUMENTS } from '@/features/legal/documents';
import { ContinueStrip } from '@/features/library/ContinueStrip';
import { SETTINGS } from '@/features/settings/pages';
import { Rows, type Row } from '@/features/settings/Rows';
import { useWallet } from '@/features/wallet/queries';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { AccountNotices } from './AccountNotices';
import { EditProfile } from './EditProfile';
import { OfflineNotice } from './OfflineNotice';

/** V18. The notifications join with their own package. */
export function Profile() {
  const { t, path } = useI18n();
  const { status, me, error, retry, signOut } = useSession();
  const wallet = useWallet();

  if (status === 'error') return <ErrorState error={error} onRetry={retry} />;
  if (status === 'loading') {
    return (
      <LoadingRegion className="grid max-w-160 gap-6">
        <Skeleton shape="title" />
        <Skeleton shape="row" />
        <Skeleton shape="row" />
        <Skeleton shape="row" />
      </LoadingRegion>
    );
  }

  const settings: Row[] = SETTINGS.filter((entry) => me || !entry.needsAccount).map((entry) => ({
    href: path(entry.href),
    label: t(entry.label),
    hint: t(entry.hint),
    icon: entry.icon,
  }));
  const documents: Row[] = PUBLIC_DOCUMENTS.map((name) => ({
    href: path(authPaths.legal(name)),
    label: t(documentTitle(name)),
  }));
  const money: Row[] = [
    ...(me
      ? [
          {
            href: path(routes.wallet),
            label: t('access.walletTitle'),
            hint: wallet.data
              ? t('access.balance', { coins: t('common.coins', { n: wallet.data.balance }) })
              : undefined,
            icon: WalletMinimal,
          },
        ]
      : []),
    {
      href: path(routes.premium),
      label: t('nav.premium'),
      hint: me?.premium.isActive ? undefined : t('nav.premiumPitch'),
      icon: Crown,
    },
    ...(me
      ? [
          { href: path(routes.payments), label: t('access.paymentsTitle'), icon: ReceiptText },
          { href: path(routes.unlocked), label: t('account.tabUnlocked'), icon: LockOpen },
        ]
      : []),
  ];
  // The areas show each person only what the roles allow.
  const work: Row[] =
    me && (me.permissions.length > 0 || me.mfa.required)
      ? [
          { href: '/studio', label: t('nav.studio'), leaves: true },
          { href: '/admin', label: t('nav.admin'), leaves: true },
        ]
      : [];

  return (
    <>
      <OfflineNotice />
      {me ? <Identity me={me} /> : <GuestIntro />}
      {me && <AccountNotices me={me} />}
      <ContinueStrip />
      <div className="mt-12 grid gap-12 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-16">
        <Rows label={t('nav.settings')} rows={settings} />
        <div className="grid content-start gap-12">
          <Rows label={t('access.walletTitle')} rows={money} />
          <Rows
            label={t('nav.myList')}
            rows={[{ href: path('/my-list'), label: t('account.openList'), icon: List }]}
          />
          {work.length > 0 && <Rows label={t('account.work')} rows={work} />}
          <Rows label={t('account.documents')} rows={documents} />
          {me && (
            <div>
              <Button label={t('nav.signOut')} onClick={() => void signOut()} />
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function Identity({ me }: { me: Me }) {
  const { t, format } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <header className="flex flex-wrap items-center gap-x-6 gap-y-4">
      <Avatar name={me.displayName} size="xl" />
      <div className="min-w-0 flex-1 basis-60">
        <h1 className="type-display-md [overflow-wrap:anywhere]" dir="auto">
          {me.displayName}
        </h1>
        {me.email && (
          <p className="mt-1 text-body-md [overflow-wrap:anywhere] text-fg-muted">
            <bdi>{me.email}</bdi>
          </p>
        )}
        <p className="mt-1 text-body-sm text-fg-subtle">
          {t('account.memberSince', { date: format.date(me.createdAt) })}
        </p>
      </div>
      <Button label={t('account.editProfile')} onClick={() => setOpen(true)} />
      {open && <EditProfile me={me} onClose={() => setOpen(false)} />}
    </header>
  );
}

/** A guest has everything of a viewer but his list lives in this browser only. That is the reason, and it is true. */
function GuestIntro() {
  const { t, path } = useI18n();
  return (
    <header className="max-w-130">
      <h1 className="type-display-md">{t('account.guestTitle')}</h1>
      <p className="mt-3 text-body-lg text-fg-muted">{t('account.guestBody')}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button
          variant="primary"
          size="lg"
          label={t('auth.createAccount')}
          href={path(authPaths.register('/profile'))}
        />
        <Button size="lg" label={t('nav.signIn')} href={path(authPaths.login('/profile'))} />
      </div>
    </header>
  );
}
