'use client';

import { clsx } from 'clsx';
import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import type { CloudBlocker } from './cloud';
import { useStudioI18n } from './messages';

/** The screen that solves a problem. In a new tab, so the form on this page stays as it is. */
export function FixLink({
  fix,
  button = false,
}: {
  fix: NonNullable<CloudBlocker['fix']>;
  /** The one next step of the screen looks like a button. */
  button?: boolean;
}) {
  const { s } = useStudioI18n();
  return (
    <Link
      href={fix.href}
      target="_blank"
      className={clsx(
        'inline-flex items-center gap-1 text-label-md',
        button
          ? 'hit-area min-h-9 rounded-control border border-line bg-surface-1 px-3 text-fg hover:bg-surface-2'
          : 'min-h-8 text-link underline-offset-4 hover:underline',
      )}
      data-testid="studio-fix-link"
    >
      {s(fix.key)}
      <ExternalLink size={14} className="shrink-0" aria-hidden />
      <span className="sr-only">{s('cloud.newTab')}</span>
    </Link>
  );
}
