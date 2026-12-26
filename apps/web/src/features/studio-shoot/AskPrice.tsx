'use client';

/** One question for the whole list: how many scenes, at which quality and price, and what «yes» means (D-048). */
import type { AiEstimate, StartShootRequest } from '@platform/contracts';
import { useRef, useState } from 'react';
import { Dialog } from '@/components/ui/Dialog';
import { LIMITS } from '@/features/video-studio/cloud';
import { useShootI18n } from './messages';

interface Question {
  estimate: AiEstimate;
  body: StartShootRequest;
  resolve: (ok: boolean) => void;
}

/** `ask(estimate)` resolves true when the person agrees. `bodyOf` gives the list that was priced. */
export function usePriceQuestion() {
  const [question, setQuestion] = useState<Question | null>(null);
  const body = useRef<StartShootRequest | null>(null);
  const answer = (ok: boolean) => {
    question?.resolve(ok);
    setQuestion(null);
  };
  return {
    /** To call with the list before its price is asked for. */
    prepare: (list: StartShootRequest) => {
      body.current = list;
    },
    ask: (estimate: AiEstimate) =>
      new Promise<boolean>((resolve) => setQuestion({ estimate, body: body.current!, resolve })),
    dialog: question && <AskPrice {...question} onAnswer={answer} />,
  };
}

function AskPrice({
  estimate,
  body,
  onAnswer,
}: Omit<Question, 'resolve'> & { onAnswer: (ok: boolean) => void }) {
  const { h, s, t, format } = useShootI18n();
  const price = format.usd(estimate.totalMicrosUsd ?? 0);
  const pricings = estimate.items.flatMap(({ pricing }) => pricing ?? []);
  const seconds = pricings.reduce((sum, pricing) => sum + pricing.seconds, 0);
  const until = pricings[0]?.validUntil;
  const n = body.scenes.length;
  const goOn = body.scenes.filter(({ continues }) => continues).length;
  const left = (scope: string) =>
    estimate.budgets.find((budget) => budget.scope === scope)?.remainingAfterMicrosUsd ?? null;
  const [day, month] = [left(LIMITS.day), left(LIMITS.month)];
  const rows: [string, string][] = [
    [h('ask.quality'), s(`cloud.resolution.${body.resolution}`)],
    [h('ask.length'), h('ask.lengthValue', { seconds })],
    ...(goOn > 0 ? [[h('ask.frames'), h('ask.scenes', { n: goOn })] as [string, string]] : []),
    ...(goOn < n ? [[h('ask.anew'), h('ask.scenes', { n: n - goOn })] as [string, string]] : []),
    ...(pricings[0] ? [[h('ask.seller'), pricings[0].seller] as [string, string]] : []),
  ];
  return (
    <Dialog
      open
      onClose={() => onAnswer(false)}
      title={h('ask.title', { n, price })}
      description={h('ask.body')}
      primaryAction={{
        label: h('ask.confirm', { price }),
        variant: 'primary',
        onClick: () => onAnswer(true),
        testId: 'shoot-ask-yes',
      }}
      secondaryAction={{ label: t('common.cancel'), onClick: () => onAnswer(false) }}
      testId="shoot-ask"
    >
      <div className="grid gap-4">
        <dl className="grid gap-1.5 text-body-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-x-4">
              <dt className="text-fg-muted">{label}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        <div className="grid gap-1 text-body-sm text-fg-muted">
          <p>{h('ask.stop')}</p>
          {until && <p>{h('ask.until', { date: format.date(until, 'dateTime') })}</p>}
          {day !== null && month !== null && (
            <p>
              {s('cloud.left', {
                day: format.usdCents(day, Math.floor),
                month: format.usdCents(month, Math.floor),
              })}
            </p>
          )}
        </div>
      </div>
    </Dialog>
  );
}
