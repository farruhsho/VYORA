'use client';

/**
 * The owner's limits on paid generation, per day and per month (BR-1201, D-045). Both start at 0, and at 0 nothing paid can
 * start. The server holds the money back before a take and refuses the take when it does not fit; this page only shows and
 * changes the two numbers.
 */
import type { AiBudget } from '@platform/contracts';
import { Clapperboard, KeyRound } from 'lucide-react';
import { useState } from 'react';
import { PageHeader } from '@/components/shell/StaffShell';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { ErrorState } from '@/components/ui/ErrorState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { Failure, MoreDetails, useOwnerChange } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { api, keys } from '@/features/video-studio/api';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';
import { newId as newIdempotencyKey } from '@/lib/utils/id';
import {
  KEYS_PAGE,
  STUDIO_PAGE,
  leftOf,
  limitFrom,
  limitText,
  useSpendLimits,
  type LimitScope,
} from './limits';

/** Midnight in UTC, when a new day of the limit starts, on the clock of this person. */
const UTC_MIDNIGHT = '2026-01-01T00:00:00.000Z';
const REASON_MIN = 10;

export function SpendLimits() {
  const e = useEconomyText();
  const { format } = useI18n();
  const { can } = useSession();
  const { query, daily, monthly } = useSpendLimits();
  const [editing, setEditing] = useState<LimitScope | null>(null);
  const editable = can('ai.budget.edit');

  let content;
  if (query.isError && !query.data) {
    content = <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  } else if (!daily || !monthly) {
    content = (
      <LoadingRegion className="grid gap-4 sm:grid-cols-2">
        <Skeleton shape="stat" />
        <Skeleton shape="stat" />
      </LoadingRegion>
    );
  } else {
    const missing = [daily, monthly].filter(({ limitMicrosUsd }) => limitMicrosUsd === 0);
    content = (
      <>
        {missing.length > 0 ? (
          <div data-testid="app-limits-closed">
            <Banner
              variant="warning"
              live={false}
              title={e('limitsZeroTitle')}
              body={
                missing.length === 2
                  ? e('limitsZeroBody')
                  : e(missing[0] === daily ? 'limitsDayMissing' : 'limitsMonthMissing')
              }
            />
          </div>
        ) : (
          <p className="text-body-sm text-fg-muted">{e('limitsOpenBody')}</p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <LimitCard
            budget={daily}
            title={e('limitDay')}
            onEdit={() => setEditing('PLATFORM_DAILY')}
            editable={editable}
          />
          <LimitCard
            budget={monthly}
            title={e('limitMonth')}
            onEdit={() => setEditing('PLATFORM_MONTHLY')}
            editable={editable}
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {can('ai.credential.manage') && (
            <Button label={e('sellerKeys')} href={KEYS_PAGE} iconStart={KeyRound} />
          )}
          {can('studio.generate') && (
            <Button label={e('openStudio')} href={STUDIO_PAGE} iconStart={Clapperboard} />
          )}
        </div>
        <MoreDetails label={e('limitsMore')}>
          <ul className="grid max-w-reading list-disc gap-1.5 ps-5 text-body-sm text-fg-muted">
            <li>{e('limitsReservedNote')}</li>
            <li>{e('limitsLowerNote')}</li>
            <li>{e('limitsTaxNote')}</li>
            <li>{e('limitsRefusedNote')}</li>
            <li>{e('limitsClockNote', { time: format.date(UTC_MIDNIGHT, 'time') })}</li>
          </ul>
        </MoreDetails>
      </>
    );
  }
  const edited = editing === 'PLATFORM_DAILY' ? daily : editing === 'PLATFORM_MONTHLY' ? monthly : null;
  return (
    <>
      <PageHeader title={e('limitsTitle')} body={e('limitsBody')} bodyVisible />
      <div className="grid gap-6" data-testid="app-spend-limits">
        {content}
      </div>
      {editing && edited && (
        <EditLimit key={editing} scope={editing} budget={edited} onClose={() => setEditing(null)} />
      )}
    </>
  );
}

function LimitCard({
  budget,
  title,
  editable,
  onEdit,
}: {
  budget: AiBudget;
  title: string;
  editable: boolean;
  onEdit: () => void;
}) {
  const e = useEconomyText();
  const { format } = useI18n();
  const { limitMicrosUsd: limit, spentMicrosUsd: spent, reservedMicrosUsd: reserved } = budget;
  const share = (part: number) => `${limit > 0 ? Math.min(100, (part / limit) * 100) : 0}%`;
  const rows = [
    ['spent', e('limitSpent'), format.usdCents(spent)],
    ['reserved', e('limitReserved'), format.usdCents(reserved)],
    ['left', e('limitLeft'), format.usdCents(leftOf(budget), Math.floor)],
  ] as const;
  return (
    <section
      className="grid content-start gap-4 rounded-card border border-(--vy-card-border) bg-(--vy-card-bg) p-(--vy-card-padding)"
      aria-label={title}
      data-testid={`app-limit-${budget.scope}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-label-lg text-fg-muted">{title}</h2>
          <p className="mt-1 type-numeric-md">{format.usdCents(limit)}</p>
        </div>
        {editable && (
          <Button
            variant={limit === 0 ? 'primary' : 'secondary'}
            label={e(limit === 0 ? 'limitSet' : 'limitChange')}
            ariaLabel={`${e(limit === 0 ? 'limitSet' : 'limitChange')}: ${title}`}
            onClick={onEdit}
          />
        )}
      </div>
      {/* The numbers are written out below; the bar only repeats them. */}
      <div className="flex h-2 overflow-hidden rounded-full bg-surface-3" aria-hidden>
        <span className="bg-accent" style={{ width: share(spent) }} />
        <span className="bg-info" style={{ width: share(reserved) }} />
      </div>
      <dl className="grid gap-1 text-body-sm">
        {rows.map(([key, label, value]) => (
          <div key={key} className="flex justify-between gap-3" data-testid={`app-limit-${key}`}>
            <dt className="text-fg-muted">{label}</dt>
            <dd className="tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function EditLimit({ scope, budget, onClose }: { scope: LimitScope; budget: AiBudget; onClose: () => void }) {
  const e = useEconomyText();
  const { t, format } = useI18n();
  const [amount, setAmount] = useState(budget.limitMicrosUsd > 0 ? limitText(budget.limitMicrosUsd) : '');
  const [reason, setReason] = useState(e('limitReasonDefault'));
  const limit = limitFrom(amount);
  const ready = limit !== null && reason.trim().length >= REASON_MIN;
  const { mutation, dialog, failure } = useOwnerChange({
    run: (idempotencyKey: string) =>
      api.ai.setBudget({
        idempotencyKey,
        body: {
          scope,
          limitMicrosUsd: limit!,
          version: budget.version,
          reasonCode: 'OTHER',
          reasonText: reason.trim(),
        },
      }),
    // The composer shows the same limits, so everything of the studio is read again.
    invalidate: keys.all,
    done: (saved) => {
      onClose();
      return e('limitSaved', { limit: format.usdCents(saved.limitMicrosUsd) });
    },
  });
  const save = () => {
    // One key for one press, also when the password has to be confirmed in between.
    if (ready) mutation.mutate(newIdempotencyKey());
  };
  return (
    <>
      <Dialog
        open
        size="sm"
        onClose={onClose}
        dismissible={!mutation.isPending}
        title={e(scope === 'PLATFORM_DAILY' ? 'limitDay' : 'limitMonth')}
        description={e(scope === 'PLATFORM_DAILY' ? 'limitDialogBodyDay' : 'limitDialogBodyMonth')}
        testId="app-edit-limit"
        secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: mutation.isPending }}
        primaryAction={{
          label: t('common.save'),
          disabled: !ready,
          loading: mutation.isPending,
          onClick: save,
        }}
      >
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <Failure error={failure} />
          <FormField
            label={e('limitAmount')}
            helper={e('limitAmountHelp')}
            error={amount.trim() !== '' && limit === null ? e('limitAmountBad') : undefined}
          >
            <Input value={amount} onChange={setAmount} inputMode="decimal" autoComplete="off" prefix="$" />
          </FormField>
          {/* What a lower limit does to takes that already wait: said here, at the moment of the decision. */}
          {limit !== null && limit < budget.limitMicrosUsd && (
            <Banner variant="warning" live={false} body={e('limitsLowerNote')} />
          )}
          <FormField label={e('limitReason')} helper={e('limitReasonHelp', { n: REASON_MIN })}>
            <Input value={reason} onChange={setReason} maxLength={500} autoComplete="off" />
          </FormField>
        </form>
      </Dialog>
      {dialog}
    </>
  );
}
