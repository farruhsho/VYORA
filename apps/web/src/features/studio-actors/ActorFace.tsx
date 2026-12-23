'use client';

import { clsx } from 'clsx';
import { useState } from 'react';
import { initials } from '@/components/ui/Avatar';
import type { Actor } from './api';

/** The portrait of an actor, or the first letters of the name. Decoration: the name always stands beside it. */
export function ActorFace({
  actor,
  className,
}: {
  actor: Pick<Actor, 'name' | 'portrait'>;
  className?: string;
}) {
  const [failed, setFailed] = useState<string | null>(null);
  const url = actor.portrait?.thumbnailUrl ?? null;
  return url && url !== failed ? (
    // eslint-disable-next-line @next/next/no-img-element -- a signed media URL, never optimised by Next
    <img
      src={url}
      alt=""
      loading="lazy"
      onError={() => setFailed(url)}
      className={clsx('object-cover object-top', className)}
    />
  ) : (
    <span
      aria-hidden
      className={clsx('grid place-items-center bg-surface-3 type-headline-md text-fg-muted', className)}
    >
      {initials(actor.name)}
    </span>
  );
}
