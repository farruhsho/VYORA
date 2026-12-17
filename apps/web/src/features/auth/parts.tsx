'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Banner } from '@/components/ui/Banner';
import { useI18n } from '@/i18n/provider';
import { describeError } from '@/lib/api/errors';

/**
 * Title of a step. `announce` moves the focus to it: the button of the step before is gone, and a screen reader would
 * otherwise start again at the top of the page.
 */
export function StepTitle({
  title,
  body,
  announce = false,
}: {
  title: string;
  body?: ReactNode;
  announce?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (announce) heading.current?.focus();
  }, [announce]);
  return (
    <header className="mb-3">
      <h1 ref={heading} tabIndex={-1} className="type-display-md outline-none">
        {title}
      </h1>
      {body && <div className="mt-2 text-body-md text-fg-muted">{body}</div>}
    </header>
  );
}

export function StepError({ error }: { error: unknown }) {
  const { t } = useI18n();
  if (!error) return null;
  const { message, reference } = describeError(t, error);
  return <Banner variant="danger" body={reference ? `${message} ${reference}` : message} />;
}
