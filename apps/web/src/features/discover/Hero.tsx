import type { HomeHero } from '@platform/contracts';
import type { ReactNode } from 'react';
import { MediaImage } from '@/components/media/MediaImage';

/**
 * One picture across the whole width. The upright poster fills a phone, the wide cover a desktop. It settles slowly into
 * its frame, and stands still with reduced motion.
 */
export function Hero({ hero, children }: { hero: Pick<HomeHero, 'series'> | null; children: ReactNode }) {
  const poster = hero?.series.poster ?? null;
  const cover = hero?.series.cover ?? poster;
  return (
    <section
      data-surface={hero ? 'media' : undefined}
      className="relative isolate flex min-h-[min(78dvh,46rem)] items-end overflow-hidden"
    >
      {hero ? (
        <>
          <div className="absolute inset-0 -z-10 animate-ken-burns md:hidden">
            <MediaImage image={poster} alt="" sizes="(min-width: 840px) 1px, 100vw" priority />
          </div>
          <div className="absolute inset-0 -z-10 hidden animate-ken-burns md:block">
            <MediaImage image={cover} alt="" sizes="(min-width: 840px) 100vw, 1px" priority />
          </div>
          <div className="absolute inset-x-0 bottom-0 -z-10 h-4/5 scrim-bottom" aria-hidden />
        </>
      ) : null}
      <div className="w-full px-4 pt-32 pb-8 md:px-8 md:pb-12">{children}</div>
    </section>
  );
}
