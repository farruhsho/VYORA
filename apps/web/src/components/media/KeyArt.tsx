import type { CatalogImage } from '@platform/contracts';
import { clsx } from 'clsx';
import type { ReactNode } from 'react';
import { MediaImage } from './MediaImage';

const MIN_COVER_WIDTH = 640;

/**
 * Head of a screen about one title. Where the faces stand in a picture is not known, so no text lies on it: the text
 * comes below on a phone and beside on a desktop (QUALITY_BAR 4).
 */
export function KeyArt({
  poster,
  cover,
  tall,
  children,
  corner,
}: {
  poster: CatalogImage | null;
  cover: CatalogImage | null;
  /** The upright poster on a phone: the start page. Otherwise the wide still, so the episodes fit below it. */
  tall?: boolean;
  children: ReactNode;
  /** Small control at the lower end of the picture. */
  corner?: ReactNode;
}) {
  // A cover smaller than this was made by padding the poster with a blurred copy of itself: the poster is sharper.
  const wide =
    cover && (poster === null || (cover.width ?? MIN_COVER_WIDTH) >= MIN_COVER_WIDTH) ? cover : poster;
  // On a phone a series page shows the poster cut to 16:9 at the faces. It crops off the title printed at the bottom of
  // the poster, which the side fill of a padded cover shows as a smeared grey box.
  const split = poster !== null && wide !== poster;
  return (
    <div className="lg:relative lg:isolate lg:flex lg:min-h-[min(72vh,40rem)] lg:items-end">
      <div
        className={clsx(
          'relative w-full overflow-hidden lg:absolute lg:inset-y-0 lg:end-0 lg:-z-10 lg:aspect-auto lg:h-full lg:max-h-none lg:w-[64%]',
          // The wide still of a series page is 16:9 on a phone too, so the first row of episodes is on the first screen. The
          // start page keeps the picture short enough that its play button stands above the tab bar.
          tall ? 'aspect-[4/5] max-h-[42svh] sm:aspect-video' : 'aspect-video max-h-[40svh]',
        )}
      >
        <div className="absolute inset-0 animate-page-picture">
          {(tall || split) && poster ? (
            <>
              <span className="absolute inset-0 sm:hidden">
                <MediaImage
                  image={poster}
                  alt=""
                  sizes="(min-width: 600px) 1px, 100vw"
                  className="*:object-[50%_18%]"
                  priority
                />
              </span>
              <span className="absolute inset-0 hidden sm:block">
                <MediaImage
                  image={wide}
                  alt=""
                  sizes="(min-width: 1200px) 64vw, (min-width: 600px) 100vw, 1px"
                  className="*:object-[50%_25%]"
                  priority
                />
              </span>
            </>
          ) : (
            <MediaImage
              image={wide}
              alt=""
              sizes="(min-width: 1200px) 64vw, 100vw"
              className={wide === poster ? '*:object-[50%_18%]' : '*:object-[50%_25%]'}
              priority
            />
          )}
        </div>
        <div
          aria-hidden
          className="absolute inset-x-0 bottom-0 h-1/4 bg-linear-to-t from-base to-transparent"
        />
        <div
          aria-hidden
          className="absolute inset-y-0 start-0 hidden w-2/5 from-base to-transparent lg:block ltr:bg-linear-to-r rtl:bg-linear-to-l"
        />
        {corner && <div className="absolute end-3 bottom-3 md:end-8 lg:end-8 lg:bottom-8">{corner}</div>}
      </div>
      <div className="relative px-4 pt-3 md:px-8 lg:w-[42%] lg:pt-10 lg:pb-6">{children}</div>
    </div>
  );
}
