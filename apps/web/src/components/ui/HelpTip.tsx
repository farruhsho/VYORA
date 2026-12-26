'use client';

import { CircleHelp } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useI18n } from '@/i18n/provider';
import { IconButton } from './IconButton';

export interface HelpTipProps {
  /** What is explained, normally the title beside it. It names the button: "Explain: Refunds". */
  about: string;
  children: ReactNode;
  testId?: string;
}

/** For the title before a mark: a long one breaks into lines and leaves room, so the mark never stands alone under it. */
export const BESIDE_HELP = 'max-w-[calc(100%-3rem)]';

/**
 * The explanation of a title behind a small «?» (docs/design/SIMPLE_UI.md, rule 3). A press opens the text in place and
 * a second press closes it, with a finger, a mouse or the keyboard. Put it right after the title inside a row that wraps
 * (`flex flex-wrap items-center gap-x-1`): the text takes the next line. The title gets `BESIDE_HELP`.
 *
 * Never for a text that protects money or data: that one stays visible (rule 4).
 */
export function HelpTip({ about, children, testId = 'app-help' }: HelpTipProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      {/* The target is 44 px; the margins keep the row as high as its title. */}
      <span className="-my-1.5">
        <IconButton
          icon={CircleHelp}
          size="sm"
          label={t('nav.explain', { topic: about })}
          expanded={open}
          controls={id}
          onClick={() => setOpen(!open)}
          testId={testId}
        />
      </span>
      <div
        id={id}
        hidden={!open}
        className="mt-1 max-w-reading basis-full text-body-md font-normal text-fg-muted"
        data-testid={`${testId}-text`}
      >
        {children}
      </div>
    </>
  );
}
