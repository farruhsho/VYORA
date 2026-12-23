'use client';

import { findPreset } from '@platform/contracts/dist/video-studio';
import { AlertTriangle } from 'lucide-react';
import { useStudioI18n } from './messages';

export interface LintHint {
  ruleId: string;
  messageKey: string;
  fixPresetId?: string | undefined;
}

/** Advice about the text, never a reason that stops a take. */
export function LintHints({
  hints,
  onFix,
  testId,
}: {
  hints: readonly LintHint[];
  /** Puts the preset that solves it into the text. */
  onFix: (presetId: string) => void;
  testId: string;
}) {
  const { s, sKey } = useStudioI18n();
  if (hints.length === 0) return null;
  return (
    <ul aria-label={s('prompt.lintTitle')} className="flex flex-wrap gap-2" data-testid={testId}>
      {hints.map((hint) => (
        <li
          key={hint.ruleId}
          className="inline-flex min-h-7 items-center gap-1.5 rounded-chip bg-warning-subtle px-2.5 text-label-md text-warning"
          data-rule={hint.ruleId}
        >
          <AlertTriangle size={14} aria-hidden />
          {sKey(hint.messageKey)}
          {hint.fixPresetId && (
            <button
              type="button"
              className="hit-area underline underline-offset-2"
              onClick={() => onFix(hint.fixPresetId!)}
            >
              {s('prompt.fix', { preset: sKey(findPreset(hint.fixPresetId)?.labelKey ?? '') })}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
