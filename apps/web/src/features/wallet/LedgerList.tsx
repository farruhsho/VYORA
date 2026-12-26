'use client';

import type { LedgerEntry } from '@platform/contracts';
import { ChevronRight, Copy, type LucideIcon } from 'lucide-react';
import { clsx } from 'clsx';
import { useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';
import { copyText } from '@/lib/clipboard';
import { ledgerIcon, ledgerLabel } from './ledger';

/** Rows of the history (COMPONENTS LedgerRow). A row opens its details: what was paid with, the reference for support. */
export function LedgerList({ entries }: { entries: readonly LedgerEntry[] }) {
  const [open, setOpen] = useState<LedgerEntry | null>(null);
  return (
    <>
      <ul className="divide-y divide-line-subtle border-y border-line-subtle" data-testid="app-ledger">
        {entries.map((entry) => (
          <LedgerRow key={entry.id} entry={entry} onOpen={() => setOpen(entry)} />
        ))}
      </ul>
      {open && <LedgerDetail entry={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/** "+550" in the colour of success, "−60" in the colour of text; a number and its sign stay together. */
export function SignedCoins({ amount, className }: { amount: number; className?: string }) {
  const { format } = useI18n();
  return (
    <span
      dir="ltr"
      className={clsx('whitespace-nowrap tabular-nums', amount > 0 && 'text-success', className)}
    >
      {format.number(amount, { signDisplay: 'exceptZero' })}
    </span>
  );
}

function SourceIcon({ icon: Icon }: { icon: LucideIcon }) {
  return <Icon size={22} strokeWidth={1.75} className="text-fg-muted" aria-hidden />;
}

function LedgerRow({ entry, onOpen }: { entry: LedgerEntry; onOpen: () => void }) {
  const { t, format } = useI18n();
  const label = ledgerLabel(t, entry);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        aria-haspopup="dialog"
        className="-mx-3 grid w-[calc(100%+1.5rem)] grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-x-4 rounded-control px-3 py-3 text-start hover:bg-hover"
        data-testid="app-ledger-row"
      >
        <SourceIcon icon={ledgerIcon(entry)} />
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-2 text-body-md">
            <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
            {entry.currency === 'VYT' && <Badge label={t('access.testCoins')} />}
          </span>
          <span className="block text-body-sm text-fg-muted">
            {entry.episode && <bdi>{entry.episode.series.title}</bdi>}
            {entry.episode && ' · '}
            {format.date(entry.createdAt, 'day')}
          </span>
        </span>
        <span className="grid justify-items-end text-end">
          <SignedCoins amount={entry.amount} className="type-title-md" />
          <span className="text-body-sm whitespace-nowrap text-fg-muted tabular-nums">
            {t('access.balanceAfterShort', { n: entry.balanceAfter })}
          </span>
        </span>
      </button>
    </li>
  );
}

function LedgerDetail({ entry, onClose }: { entry: LedgerEntry; onClose: () => void }) {
  const { t, format, path } = useI18n();
  const toast = useToast();
  const coins = (n: number) => t('common.coins', { n: Math.abs(n) });
  const paidWith = entry.parts.filter((part) => part.amount !== 0);
  const rows: [string, React.ReactNode][] = [
    [t('access.detailAmount'), <SignedCoins key="amount" amount={entry.amount} />],
    [t('access.detailBalanceAfter'), coins(entry.balanceAfter)],
    [t('access.detailDate'), format.date(entry.createdAt, 'dateTime')],
  ];
  if (entry.amount < 0 && paidWith.length > 1) {
    rows.push([
      t('access.detailPaidWith'),
      paidWith.map((part) => t(`access.bucket${part.bucket}`, { n: Math.abs(part.amount) })).join(' + '),
    ]);
  }
  if (entry.debtChange !== 0) {
    rows.push([
      t('access.detailDebt'),
      t(entry.debtChange > 0 ? 'access.debtUp' : 'access.debtDown', { coins: coins(entry.debtChange) }),
    ]);
  }
  if (entry.expiresAt) rows.push([t('access.detailExpires'), format.date(entry.expiresAt, 'dateTime')]);

  const copy = () =>
    copyText(entry.operationId).then(
      () => toast.show({ variant: 'success', message: t('common.copied') }),
      () => toast.show({ variant: 'error', message: t('account.copyFailed') }),
    );

  return (
    <Sheet open onClose={onClose} title={ledgerLabel(t, entry)} testId="app-ledger-detail">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-3 text-body-md">
        {rows.map(([name, value]) => (
          <div key={name} className="col-span-2 grid grid-cols-subgrid">
            <dt className="text-fg-muted">{name}</dt>
            <dd className="text-end tabular-nums [overflow-wrap:anywhere]">{value}</dd>
          </div>
        ))}
        {entry.episode && (
          <div className="col-span-2 grid grid-cols-subgrid">
            <dt className="text-fg-muted">{t('access.detailEpisode')}</dt>
            <dd className="text-end">
              <a
                className="text-link underline underline-offset-4"
                href={path(routes.episode(entry.episode.series, entry.episode.number))}
              >
                <bdi>{entry.episode.series.title}</bdi>, {t('access.episode', { n: entry.episode.number })}
              </a>
            </dd>
          </div>
        )}
      </dl>
      <div className="mt-6 grid gap-1 border-t border-line-subtle pt-4">
        <p className="text-body-sm text-fg-muted">{t('access.reference')}</p>
        <div className="flex flex-wrap items-center gap-3">
          <code className="type-mono-md [overflow-wrap:anywhere]">{entry.operationId}</code>
          <Button
            size="sm"
            variant="ghost"
            iconStart={Copy}
            label={t('common.copy')}
            onClick={() => void copy()}
          />
        </div>
        <p className="text-body-sm text-fg-muted">{t('access.referenceHelp')}</p>
      </div>
      {entry.paymentId && (
        <div className="mt-6">
          <Button
            fullWidth
            label={t('access.seeReceipt')}
            iconEnd={ChevronRight}
            href={path(routes.payment(entry.paymentId))}
          />
        </div>
      )}
    </Sheet>
  );
}
