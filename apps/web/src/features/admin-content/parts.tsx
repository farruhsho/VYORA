'use client';

import type {
  ContentRating,
  EpisodeStatus,
  MediaStatus,
  QcResult,
  SeriesStatus,
  TrackState,
  VideoAssetStatus,
} from '@platform/contracts';
import { adminRoutes } from '@platform/contracts/dist/routes/admin.routes';
import { mediaRoutes } from '@platform/contracts/dist/routes/media.routes';
import { ImageOff } from 'lucide-react';
import Image from 'next/image';
import { useMemo, useState, type ReactNode } from 'react';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { useI18n } from '@/i18n/provider';
import type { MessageKey } from '@/i18n/messages';
import { apiFor } from '@/lib/api/client';

/** The content screens of the admin (A05, A06, A07, A15, A34). */
export const api = apiFor({ admin: adminRoutes, media: mediaRoutes });

/** Query keys; a change invalidates the group it touched. */
export const keys = {
  series: ['admin', 'content', 'series'] as const,
  seriesOne: (id: string) => ['admin', 'content', 'series', id] as const,
  episodes: ['admin', 'content', 'episodes'] as const,
  episodeOne: (id: string) => ['admin', 'content', 'episodes', id] as const,
  queue: ['admin', 'content', 'queue'] as const,
  genres: ['admin', 'content', 'genres'] as const,
  collections: ['admin', 'content', 'collections'] as const,
  rails: ['admin', 'content', 'home-rails'] as const,
  assets: ['admin', 'content', 'assets'] as const,
};

const SERIES_STATUS: Record<SeriesStatus, BadgeVariant> = {
  DRAFT: 'neutral',
  PUBLISHED: 'success',
  UNPUBLISHED: 'warning',
  REMOVED: 'danger',
  ARCHIVED: 'neutral',
};
const EPISODE_STATUS: Record<EpisodeStatus, BadgeVariant> = {
  DRAFT: 'neutral',
  READY_FOR_REVIEW: 'info',
  APPROVED: 'info',
  SCHEDULED: 'info',
  SCHEDULE_FAILED: 'danger',
  PUBLISHED: 'success',
  UNPUBLISHED: 'warning',
  REMOVED: 'danger',
};
const PROCESSING: Record<VideoAssetStatus, BadgeVariant> = {
  PENDING: 'neutral',
  PROCESSING: 'info',
  READY: 'success',
  FAILED: 'danger',
  SUPERSEDED: 'neutral',
};
const QC: Record<QcResult, BadgeVariant> = { PASS: 'success', WARN: 'warning', FAIL: 'danger' };
const MEDIA: Record<MediaStatus, BadgeVariant> = {
  PENDING_UPLOAD: 'neutral',
  UPLOADED: 'info',
  VALIDATING: 'info',
  READY: 'success',
  REJECTED: 'danger',
  DELETED: 'neutral',
};
const TRACK: Record<TrackState, BadgeVariant> = {
  NOT_STARTED: 'neutral',
  GENERATING: 'info',
  QC_FAILED: 'danger',
  IN_REVIEW: 'info',
  CHANGES_REQUESTED: 'warning',
  APPROVED: 'info',
  PUBLISHED: 'success',
  UNPUBLISHED: 'warning',
  SUPERSEDED: 'neutral',
};

export const SERIES_STATUSES = Object.keys(SERIES_STATUS) as SeriesStatus[];
export const EPISODE_STATUSES = Object.keys(EPISODE_STATUS) as EpisodeStatus[];
export const PROCESSING_STATES = Object.keys(PROCESSING) as VideoAssetStatus[];
export const MEDIA_STATES = Object.keys(MEDIA) as MediaStatus[];
export const RATINGS: readonly ContentRating[] = ['ALL', 'AGE_13', 'AGE_16', 'AGE_18'];

/** The length of a finished video in whole seconds, as the board of the studio shows it: 79.6 seconds are 1:20. */
export const wholeSeconds = (durationMs: number) => Math.round(durationMs / 1000) * 1000;

/** A label of a value of the contract: `content.seriesStatus_PUBLISHED`. Every value has its text in en and ru. */
export function useLabel() {
  const { t } = useI18n();
  return (group: string, value: string) => t(`content.${group}_${value}` as MessageKey);
}

type BadgeGroup = 'seriesStatus' | 'episodeStatus' | 'processing' | 'qc' | 'mediaStatus' | 'trackState';
const VARIANTS: Record<BadgeGroup, Record<string, BadgeVariant>> = {
  seriesStatus: SERIES_STATUS,
  episodeStatus: EPISODE_STATUS,
  processing: PROCESSING,
  qc: QC,
  mediaStatus: MEDIA,
  trackState: TRACK,
};

/** The state of a row in words; the colour repeats it. */
export function StateBadge({ group, value }: { group: BadgeGroup; value: string }) {
  const label = useLabel();
  return <Badge variant={VARIANTS[group][value] ?? 'neutral'} label={label(group, value)} />;
}

/** "Russian" for `ru`, in the language of the staff screens. */
export function useLanguageName() {
  const { locale } = useI18n();
  const names = useMemo(() => {
    try {
      return new Intl.DisplayNames([locale.code], { type: 'language', fallback: 'code' });
    } catch {
      return null;
    }
  }, [locale.code]);
  return (code: string) => names?.of(code) ?? code;
}

/** "RU · EN · DE +13": short enough for a card. */
export const shortLanguages = (codes: readonly string[], max = 4) =>
  codes
    .slice(0, max)
    .map((code) => code.toUpperCase())
    .join(' · ') + (codes.length > max ? ` +${codes.length - max}` : '');

export function LanguageList({ codes, max = 4 }: { codes: readonly string[]; max?: number }) {
  const name = useLanguageName();
  if (codes.length === 0) return null;
  const shown = codes.slice(0, max).map((code) => code.toUpperCase());
  const more = codes.length - shown.length;
  // All names are in the tooltip; a long list would push the table sideways.
  return (
    <span title={codes.map(name).join(', ')} className="whitespace-nowrap">
      {shown.join(' · ')}
      {more > 0 && ` +${more}`}
    </span>
  );
}

/**
 * A small picture of the catalog in a fixed small box, loaded only when it scrolls into view. A picture that does not
 * load shows an empty frame instead of breaking the page.
 */
export function Thumb({
  url,
  alt,
  shape = 'poster',
  size = 'sm',
}: {
  url: string | null | undefined;
  alt: string;
  shape?: 'poster' | 'wide';
  /** `fluid` fills the width of its cell, for a grid of pictures. */
  size?: 'sm' | 'lg' | 'fluid';
}) {
  const [failed, setFailed] = useState(false);
  const box =
    size === 'fluid'
      ? `w-full ${shape === 'poster' ? 'aspect-[2/3]' : 'aspect-video'}`
      : shape === 'poster'
        ? size === 'sm'
          ? 'w-9 aspect-[2/3]'
          : 'w-36 aspect-[2/3]'
        : size === 'sm'
          ? 'w-16 aspect-video'
          : 'w-full max-w-sm aspect-video';
  const sizes =
    size === 'sm'
      ? shape === 'poster'
        ? '36px'
        : '64px'
      : size === 'fluid'
        ? '160px'
        : shape === 'poster'
          ? '144px'
          : '384px';
  return (
    <span className={`relative block shrink-0 overflow-hidden rounded-badge bg-surface-2 ${box}`}>
      {url && !failed ? (
        <Image
          src={url}
          alt={alt}
          fill
          sizes={sizes}
          // Staff pictures are signed links of the API host, which the image service of the site may not be allowed to
          // fetch (MEDIA_ORIGINS). The browser loads them itself, lazily, into the small box.
          unoptimized
          // A CORS request: the API host allows the site, while a plain cross-site picture is refused by its
          // Cross-Origin-Resource-Policy. The grant is in the link, so no cookie is needed.
          crossOrigin="anonymous"
          loading="lazy"
          className="object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="absolute inset-0 grid place-items-center text-fg-subtle">
          <ImageOff size={size === 'sm' ? 14 : 24} aria-hidden />
        </span>
      )}
    </span>
  );
}

/** One line of a definition list in a detail screen. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  const { t } = useI18n();
  const empty = children === null || children === undefined || children === '' || children === false;
  return (
    <div className="grid gap-0.5">
      <dt className="text-caption text-fg-subtle">{label}</dt>
      <dd className="text-body-sm">
        {empty ? <span className="text-fg-subtle">{t('common.none')}</span> : children}
      </dd>
    </div>
  );
}

/** A list of cards for a phone, where a wide table would scroll sideways. */
export function CardList<Row>({
  rows,
  rowKey,
  render,
}: {
  rows: readonly Row[] | undefined;
  rowKey: (row: Row) => string;
  render: (row: Row) => ReactNode;
}) {
  if (!rows || rows.length === 0) return null;
  return (
    <ul className="grid gap-2 md:hidden" data-testid="app-card-list">
      {rows.map((row) => (
        <li key={rowKey(row)}>{render(row)}</li>
      ))}
    </ul>
  );
}

/** "S1 · E3" */
export const episodeCode = (row: { seasonNumber: number; episodeNumber: number }) =>
  `S${row.seasonNumber} · E${row.episodeNumber}`;
