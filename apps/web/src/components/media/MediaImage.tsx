'use client';

import type { CatalogImage } from '@platform/contracts';
import { clsx } from 'clsx';
import Image from 'next/image';
import { useState, type ReactNode } from 'react';

/**
 * A still from our catalog. The dominant colour of the picture is there at once, then the picture fades in (FEED-005).
 * `fallback` takes its place when there is no picture or it does not load.
 */
export function MediaImage({
  image,
  alt,
  sizes,
  priority,
  fallback,
  className,
}: {
  image: CatalogImage | null;
  /** Empty when the title stands next to the picture. */
  alt: string;
  sizes: string;
  /** For the one picture a person sees first. */
  priority?: boolean;
  fallback?: ReactNode;
  className?: string;
}) {
  const [state, setState] = useState<'loading' | 'shown' | 'failed'>('loading');
  if (!image || state === 'failed') {
    return (
      <span
        className={clsx(
          'absolute inset-0 grid place-items-center bg-(--vy-poster-placeholder) p-3',
          className,
        )}
      >
        {fallback}
      </span>
    );
  }
  return (
    <span
      className={clsx('absolute inset-0 bg-(--vy-poster-placeholder)', className)}
      style={image.dominantColor ? { backgroundColor: image.dominantColor } : undefined}
    >
      <Image
        src={image.url}
        alt={alt}
        fill
        sizes={sizes}
        priority={priority}
        draggable={false}
        className={clsx(
          'object-cover transition-opacity duration-(--vy-duration-fade) ease-standard',
          // A priority picture is in the HTML already; hiding it until React runs would delay the first paint.
          state === 'loading' && !priority && 'opacity-0',
        )}
        ref={(element) => {
          // Loaded before React attached its handlers.
          if (element?.complete && element.naturalWidth > 0 && state === 'loading') setState('shown');
        }}
        onLoad={() => setState('shown')}
        onError={() => setState('failed')}
      />
    </span>
  );
}
