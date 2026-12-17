'use client';

import type { CatalogCollection, CatalogGenreRef, CatalogLanguageCount } from '@platform/contracts';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { LinkPending } from '@/components/media/LinkPending';
import { MediaImage } from '@/components/media/MediaImage';
import { Button } from '@/components/ui/Button';
import { routes } from '@/config/routes';
import { useI18n } from '@/i18n/provider';

export function ChipLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="inline-flex min-h-11 items-center gap-2 rounded-chip border border-line bg-surface-1 px-4 text-label-lg hover:bg-hover"
    >
      {children}
    </Link>
  );
}

/** Genres as a row of links. With `audio` each one opens for that language. */
export function GenreLinks({ genres, audio }: { genres: readonly CatalogGenreRef[]; audio?: string }) {
  const { path } = useI18n();
  return (
    <ul className="flex flex-wrap gap-2">
      {genres.map((genre) => (
        <li key={genre.slug}>
          <ChipLink href={`${path(routes.genre(genre.slug))}${audio ? `?audio=${audio}` : ''}`}>
            {genre.name}
          </ChipLink>
        </li>
      ))}
    </ul>
  );
}

/** Every language by its own name, with the number of titles that have sound or subtitles in it. */
export function LanguageLinks({ languages }: { languages: readonly CatalogLanguageCount[] }) {
  const { path, format } = useI18n();
  return (
    <ul className="flex flex-wrap gap-2">
      {languages.map((language) => (
        <li key={language.code}>
          <ChipLink href={path(routes.language(language.code))}>
            <bdi lang={language.code}>{language.nativeName}</bdi>
            <span className="text-fg-muted tabular-nums">
              {format.number(Math.max(language.audioSeriesCount, language.subtitleSeriesCount))}
            </span>
          </ChipLink>
        </li>
      ))}
    </ul>
  );
}

export function CollectionList({ collections }: { collections: readonly CatalogCollection[] }) {
  const { path } = useI18n();
  return (
    <ul className="grid gap-x-5 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
      {collections.map((collection) => (
        <li key={collection.id}>
          <Link
            href={path(routes.collection(collection.slug))}
            className="group block rounded-frame outline-offset-4"
          >
            <span className="relative block aspect-landscape overflow-hidden rounded-frame bg-surface-2 transition-[filter] group-hover:brightness-110">
              <LinkPending />
              <MediaImage
                image={collection.cover}
                alt=""
                sizes="(min-width: 1200px) 33vw, (min-width: 600px) 50vw, 100vw"
                className="*:object-[50%_25%]"
              />
            </span>
            <span className="mt-3 block type-title-lg" dir="auto">
              {collection.title}
            </span>
            {collection.subtitle && (
              <span className="mt-1 line-clamp-2 text-body-md text-fg-muted" dir="auto">
                {collection.subtitle}
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** Real links to the neighbouring pages, for people without scripts and for search engines (V32). */
export function PageLinks({
  page,
  pageCount,
  hrefOf,
}: {
  page: number;
  pageCount: number;
  hrefOf: (page: number) => string;
}) {
  const { t } = useI18n();
  if (pageCount < 2) return null;
  return (
    <nav
      aria-label={t('common.pagination')}
      className="mt-10 flex flex-wrap items-center justify-center gap-4"
    >
      {page > 1 && <Button iconStart={ArrowLeft} label={t('common.previousPage')} href={hrefOf(page - 1)} />}
      <span className="text-body-md text-fg-muted" aria-current="page">
        {t('viewer.pageOf', { n: page, total: pageCount })}
      </span>
      {page < pageCount && (
        <Button iconEnd={ArrowRight} label={t('common.nextPage')} href={hrefOf(page + 1)} />
      )}
    </nav>
  );
}

/** Words of an editor about a genre, a collection or a language (V32 to V34). */
export interface IntroText {
  text: string;
  language: string;
  isMachineTranslated: boolean;
}
export function Intro({ text, language, isMachineTranslated }: IntroText) {
  const { t } = useI18n();
  return (
    <div className="mt-4 max-w-reading">
      <p className="text-body-lg whitespace-pre-line text-fg-muted" lang={language} dir="auto">
        {text}
      </p>
      {isMachineTranslated && (
        <p className="mt-1 text-body-sm text-fg-subtle">{t('common.autoTranslated')}</p>
      )}
    </div>
  );
}
