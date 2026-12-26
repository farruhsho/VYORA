'use client';

/**
 * Two closed parts of «Ещё настройки» (docs/design/ONE_PROMPT.md 1): what the studio changed in his words, and the whole text
 * that the model receives. Nobody has to open them, and whoever does sees everything.
 */
import type { ClipPlan } from '@platform/contracts/dist/one-prompt';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { useStudioI18n } from './messages';

export interface SentTextProps {
  /** Only what is true for `sent` (`changesIn`). */
  changed: ClipPlan['changed'];
  sent: string;
}

export function SentText({ changed, sent }: SentTextProps) {
  const { s } = useStudioI18n();
  // The same brand can stand in his text twice.
  const pairs = new Map(changed.map(({ from, to }) => [`${from}\n${to}`, { from, to }]));
  return (
    <div className="grid empty:hidden">
      {pairs.size > 0 && (
        <Closed label={s('onePrompt.changed')} testId="studio-changed">
          <ul className="grid gap-1.5">
            {[...pairs].map(([key, { from, to }]) => (
              <li key={key} className="break-words">
                <bdi className="text-fg-muted">{from}</bdi> → <bdi>{to || '—'}</bdi>
              </li>
            ))}
          </ul>
        </Closed>
      )}
      {sent && (
        <Closed label={s('onePrompt.sent')} testId="studio-sent">
          <p dir="auto" className="break-words whitespace-pre-wrap">
            {sent}
          </p>
        </Closed>
      )}
    </div>
  );
}

function Closed({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <details className="group/sent border-t border-line-subtle" data-testid={testId}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-control text-label-lg hover:text-fg-muted [&::-webkit-details-marker]:hidden">
        {label}
        <ChevronDown size={18} aria-hidden className="shrink-0 group-open/sent:rotate-180" />
      </summary>
      <div className="pb-3 text-body-sm">{children}</div>
    </details>
  );
}
