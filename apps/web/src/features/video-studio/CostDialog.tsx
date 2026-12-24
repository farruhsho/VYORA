'use client';

/**
 * The question before a paid action (BR-1202): what exactly is bought, from whom, at which price and until when that price
 * holds. Every number comes from the estimate that the server signed; the browser adds nothing up.
 */
import type { AiEstimate, AiJobSummary } from '@platform/contracts';
import { useState, type ReactNode } from 'react';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { useBackCloses } from '@/lib/utils/useBackCloses';
import { LIMITS, isCloudJob } from './cloud';
import { isUnfinished } from './logic';
import { useStudioI18n } from './messages';

export interface CostAsk {
  estimate: AiEstimate;
  /** What the settings of the take say about the sound. Unknown when a finished job is repeated. */
  sound?: boolean;
  modelName?: string;
  /** Names of the people whose photos go along, with whom they play. Unknown when a finished job is repeated. */
  actors?: readonly string[];
  /** Names of heroes whom the text names and nobody has chosen. */
  unchosen?: readonly string[];
  /** The shots of the clip, when the studio divided his text. */
  shots?: ReactNode;
  /** What is made better in a new take. */
  wishes?: string;
}

/** `ask(...)` opens the question and resolves true when the person accepts the price. Render `dialog` on the screen. */
export function useCostQuestion() {
  const [question, setQuestion] = useState<(CostAsk & { resolve: (ok: boolean) => void }) | null>(null);
  const answer = (ok: boolean) => {
    question?.resolve(ok);
    setQuestion(null);
  };
  return {
    ask: (what: CostAsk) => new Promise<boolean>((resolve) => setQuestion({ ...what, resolve })),
    dialog: question && <CostDialog ask={question} onAnswer={answer} />,
  };
}

/**
 * `ask(jobs)` resolves true when the jobs may be cancelled. It asks first when one of them is a paid take: one that is
 * already being made cannot be stopped, so it is paid in full and comes all the same. A take that the screen still shows as
 * waiting may be at the seller by now, so its state does not matter. Render `dialog` on the screen.
 */
export function useCancelQuestion() {
  const { s } = useStudioI18n();
  const [question, setQuestion] = useState<((ok: boolean) => void) | null>(null);
  const answer = (ok: boolean) => {
    question?.(ok);
    setQuestion(null);
  };
  useBackCloses(question !== null, () => answer(false));
  return {
    ask: (jobs: readonly AiJobSummary[]): Promise<boolean> =>
      jobs.some((job) => isCloudJob(job) && isUnfinished(job.status))
        ? new Promise((resolve) => setQuestion(() => resolve))
        : Promise.resolve(true),
    dialog: (
      <ConfirmDialog
        open={question !== null}
        onClose={() => answer(false)}
        onConfirm={() => answer(true)}
        title={s('job.cloud.cancelTitle')}
        body={s('job.cloud.cancelBody')}
        confirmLabel={s('job.cloud.cancelConfirm')}
        danger
      />
    ),
  };
}

const Rows = ({ rows }: { rows: readonly [string, string][] }) =>
  rows.length > 0 && (
    <dl className="grid gap-1.5 text-body-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="flex flex-wrap justify-between gap-x-4">
          <dt className="text-fg-muted">{label}</dt>
          <dd className="tabular-nums" dir="auto">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );

function CostDialog({ ask, onAnswer }: { ask: CostAsk; onAnswer: (ok: boolean) => void }) {
  const { s, t, format } = useStudioI18n();
  useBackCloses(true, () => onAnswer(false));
  const { estimate } = ask;
  const total = estimate.totalMicrosUsd;
  const pricing = estimate.items[0]?.pricing ?? null;
  const price = total === null ? '' : format.usd(total);
  const approval = estimate.approval.required && (
    <p className="text-body-sm text-fg-muted">
      {s('cost.approval', { reasons: estimate.approval.reasons.join(', ') })}
    </p>
  );
  const common = {
    open: true,
    onClose: () => onAnswer(false),
    secondaryAction: { label: t('common.cancel'), onClick: () => onAnswer(false) },
    testId: 'studio-cost-dialog',
  };

  if (!pricing || total === null) {
    return (
      <Dialog
        {...common}
        title={s('cost.title')}
        description={total === null ? s('cost.unknown') : s('cost.body', { total: format.usdMicros(total) })}
        primaryAction={{ label: s('cost.confirm'), variant: 'primary', onClick: () => onAnswer(true) }}
      >
        {approval}
      </Dialog>
    );
  }

  const takes = Math.max(
    1,
    Math.round(pricing.netMicrosUsd / Math.max(1, pricing.perSecondMicrosUsd * pricing.seconds)),
  );
  const seconds = s('cloud.secondsValue', { n: pricing.seconds });
  const bought: [string, string][] = [
    // The shots have their seconds.
    ...(ask.shots ? [] : [[s('cost.cloud.length'), seconds] as [string, string]]),
    ...(ask.actors
      ? [[s('cost.cloud.actors'), ask.actors.join(', ') || s('cost.cloud.nobody')] as [string, string]]
      : []),
  ];
  const details: [string, string][] = [
    ...(ask.modelName ? [[s('cost.cloud.model'), ask.modelName] as [string, string]] : []),
    [s('cost.cloud.seller'), pricing.seller],
    [
      s('cost.cloud.video'),
      ask.sound === undefined
        ? `${seconds}, ${pricing.resolution}`
        : s('cost.cloud.videoValue', {
            seconds,
            resolution: pricing.resolution,
            sound: s(ask.sound ? 'cost.cloud.sound' : 'cost.cloud.noSound'),
          }),
    ],
    [s('cost.cloud.takes'), format.number(takes)],
    [s('cost.cloud.rate'), format.usd(pricing.perSecondMicrosUsd)],
    ...(pricing.tax && pricing.taxMicrosUsd > 0
      ? [
          [
            s('cost.cloud.tax', { percent: format.number(pricing.tax.percent) }),
            format.usd(pricing.taxMicrosUsd),
          ] as [string, string],
        ]
      : []),
  ];
  const left = (scope: string) =>
    estimate.budgets.find((budget) => budget.scope === scope)?.remainingAfterMicrosUsd ?? null;
  const [day, month] = [left(LIMITS.day), left(LIMITS.month)];

  return (
    <Dialog
      {...common}
      title={s('cost.cloud.title', { price })}
      description={s('cost.cloud.body')}
      primaryAction={{
        label: s('cost.cloud.confirm', { price }),
        variant: 'primary',
        onClick: () => onAnswer(true),
      }}
    >
      <div className="grid gap-4">
        {ask.shots}
        <div className="grid gap-1 empty:hidden">
          <Rows rows={bought} />
          {ask.wishes && (
            <p className="text-body-sm text-fg-muted" dir="auto" data-testid="studio-cost-wishes">
              {s('prompt.instruction', { text: ask.wishes })}
            </p>
          )}
          {ask.unchosen && ask.unchosen.length > 0 && (
            <p className="text-body-sm text-fg-muted" data-testid="studio-cost-unchosen">
              {s('actors.unchosen', { names: ask.unchosen.join(', '), n: ask.unchosen.length })}
            </p>
          )}
        </div>
        {approval}
        <details className="text-caption" data-testid="studio-cost-details">
          <summary className="cursor-pointer py-3 text-label-md">{s('shot.more')}</summary>
          <div className="grid gap-1.5 text-fg-muted">
            <Rows rows={details} />
            {day !== null && month !== null && (
              <p>
                {s('cloud.left', {
                  day: format.usdCents(day, Math.floor),
                  month: format.usdCents(month, Math.floor),
                })}
              </p>
            )}
            <p>{s('cost.cloud.about')}</p>
            {pricing.validUntil && (
              <p>{s('cost.cloud.until', { date: format.date(pricing.validUntil, 'dateTime') })}</p>
            )}
            {estimate.reserveMicrosUsd !== null && estimate.reserveMicrosUsd > total && (
              <p>{s('cost.cloud.held', { price: format.usd(estimate.reserveMicrosUsd) })}</p>
            )}
            <p>{s(/^fal/i.test(pricing.seller) ? 'cost.cloud.noteFal' : 'cost.cloud.noteAlibaba')}</p>
          </div>
        </details>
      </div>
    </Dialog>
  );
}
