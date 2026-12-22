'use client';

import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import type { CloudBlocker } from './cloud';
import { useStudioI18n } from './messages';

/** The screen that solves a problem. In a new tab, because the prompt of the sandbox lives only on this page. */
export function FixLink({ fix }: { fix: NonNullable<CloudBlocker['fix']> }) {
  const { s } = useStudioI18n();
  return (
    <Link
      href={fix.href}
      target="_blank"
      className="inline-flex min-h-8 items-center gap-1 text-label-md text-link underline-offset-4 hover:underline"
      data-testid="studio-fix-link"
    >
      {s(fix.key)}
      <ExternalLink size={14} className="shrink-0" aria-hidden />
      <span className="sr-only">{s('cloud.newTab')}</span>
    </Link>
  );
}
