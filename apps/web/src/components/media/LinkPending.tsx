'use client';

import { useLinkStatus } from 'next/link';
import { Spinner } from '@/components/ui/Spinner';

/**
 * Inside of a link with a picture: says that the tap arrived while the server prepares the page. Public pages have no
 * loading screen of their own, because a page that is sent in parts could no longer answer 404 or 308.
 */
export function LinkPending() {
  const { pending } = useLinkStatus();
  if (!pending) return null;
  return (
    <span className="absolute inset-0 z-1 grid animate-vy-fade-in place-items-center bg-black/48 text-media-icon [animation-delay:150ms]">
      <Spinner size={28} />
    </span>
  );
}
