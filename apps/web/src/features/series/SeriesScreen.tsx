'use client';

import type { SeriesCard, SeriesDetails, SeriesResume } from '@platform/contracts';
import { Bookmark, Check, Languages, Play, Plus, Share2, type LucideIcon } from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { KeyArt } from '@/components/media/KeyArt';
import { Rating } from '@/components/media/Rating';
import { SeriesPoster } from '@/components/media/SeriesPoster';
import { Breadcrumbs } from '@/components/shell/Breadcrumbs';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Sheet } from '@/components/ui/Sheet';
import { Tabs } from '@/components/ui/Tabs';
import { routes } from '@/config/routes';
import { authPaths } from '@/features/auth/addresses';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { ApiError } from '@/lib/api/errors';
import { EpisodesPanel } from './EpisodesPanel';
import { SeriesDetailsPanel } from './SeriesDetailsPanel';
import { useEpisodes } from './useEpisodes';
import { useFavorite, useFollow, useSeriesState, useShare } from './useSeriesActions';

type Tab = 'episodes' | 'related' | 'details';

/** The region, the age or the account of this person does not allow the title. */
const DENIED = ['GEO_BLOCKED', 'RATING_RESTRICTED', 'ACCOUNT_RESTRICTED', 'REGION_NOT_SERVED'] as const;
export function denialOf(error: unknown) {
  return error instanceof ApiError ? DENIED.find((code) => code === error.code) : undefined;
}

/**
 * V08 and V30: a series or a film. The texts, the links to the episodes and the similar titles are in the HTML; what
 * belongs to one person (the right to watch, the place to go on, saved, followed) arrives in the browser.
 */
export function SeriesScreen({ series, related }: { series: SeriesDetails; related: readonly SeriesCard[] }) {
  const { t, path, format } = useI18n();
  const film = series.contentType === 'FILM';
  const [tab, setTab] = useState<Tab>(film ? 'details' : 'episodes');
  const state = useSeriesState(series.id);
  const episodes = useEpisodes(series.id, series.episodeCount > 0);
  const denied = denialOf(episodes.error) ?? denialOf(state.error);

  const { id } = series;
  useEffect(() => track('series_view', { seriesId: id, source: 'page' }), [id]);

  const favorite = useFavorite(series.id, state.data?.isFavorite);
  // A guest's tap on «Follow» says why an account is needed and keeps them on the page.
  const [signInToFollow, setSignInToFollow] = useState(false);
  const follow = useFollow(series.id, state.data?.isFollowing, () => setSignInToFollow(true));
  const share = useShare();

  const facts = [
    series.genres.map((genre) => genre.name).join(', '),
    film
      ? t('access.film')
      : series.episodeCount > 0
        ? t('access.episodeCount', { n: series.episodeCount })
        : undefined,
    !film && series.episodeCount > 0
      ? t(series.completion === 'COMPLETED' ? 'viewer.completed' : 'viewer.ongoing')
      : undefined,
  ].filter(Boolean);
  const languages = new Set([...series.audioLanguages, ...series.subtitleLanguages]).size;

  const tabs = [
    ...(film ? [] : [{ id: 'episodes', label: t('player.episodes') }]),
    ...(film ? [{ id: 'details', label: t('viewer.aboutFilm') }] : []),
    ...(related.length > 0 ? [{ id: 'related', label: t('viewer.similar') }] : []),
    ...(film ? [] : [{ id: 'details', label: t('viewer.aboutSeries') }]),
  ];
  const [genre] = series.genres;

  return (
    <article>
      <header>
        <KeyArt poster={series.poster} cover={series.cover}>
          <h1
            className="type-display-lg text-balance [overflow-wrap:anywhere]"
            dir="auto"
            lang={series.textLanguage}
          >
            {series.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-body-md text-fg-muted">
            <Rating rating={series.rating} />
            {facts.map((fact) => (
              <span key={fact}>{fact}</span>
            ))}
            {languages > 0 && (
              <button
                type="button"
                className="hit-area inline-flex items-center gap-1.5 text-fg underline-offset-4 hover:underline"
                onClick={() => {
                  setTab('details');
                  // The panel is hidden until the tab has changed: scroll once it is drawn.
                  requestAnimationFrame(() =>
                    document
                      .getElementById('languages')
                      ?.scrollIntoView({ block: 'start', behavior: 'smooth' }),
                  );
                }}
                data-testid="app-series-languages"
              >
                <Languages size={16} strokeWidth={1.75} aria-hidden />
                {t('viewer.languageCount', { n: languages })}
              </button>
            )}
            {(series.aiDisclosure || series.isAiGenerated) && (
              <Badge variant="ai" label={series.aiDisclosure?.label ?? t('common.aiGenerated')} />
            )}
          </div>
          {series.synopsis && (
            <Synopsis text={series.synopsis} language={series.textLanguage} key={series.synopsis} />
          )}
          {denied ? (
            <p className="mt-5 text-body-md" role="status" data-testid="app-series-denied">
              {t(`errors.${denied}`)}
            </p>
          ) : (
            series.episodeCount > 0 && (
              <div className="mt-4 lg:max-w-md">
                <WatchButton series={series} resume={state.data?.resume ?? null} film={film} />
              </div>
            )
          )}
          <div className="mt-1 grid grid-cols-3 lg:mt-3 lg:flex lg:gap-6">
            <Action
              icon={Bookmark}
              label={t(favorite.on ? 'viewer.savedState' : 'player.save')}
              pressed={favorite.on}
              disabled={favorite.disabled}
              onClick={() => favorite.set(!favorite.on)}
              testId="app-series-save"
            />
            <Action
              icon={follow.on ? Check : Plus}
              label={t(follow.on ? 'viewer.following' : 'viewer.follow')}
              pressed={follow.on}
              disabled={follow.disabled}
              outline
              onClick={() => follow.set(!follow.on)}
              testId="app-series-follow"
            />
            <Action
              icon={Share2}
              label={t('player.share')}
              onClick={() =>
                void share({ url: path(routes.series(series)), title: series.title, seriesId: series.id })
              }
              testId="app-series-share"
            />
          </div>
        </KeyArt>
      </header>
      <Sheet
        open={signInToFollow}
        onClose={() => setSignInToFollow(false)}
        title={t('viewer.followSignInTitle')}
        variant="bottom"
        testId="app-series-follow-sign-in"
        footer={
          <div className="grid gap-2">
            <Button
              variant="primary"
              fullWidth
              label={t('nav.signIn')}
              href={path(authPaths.login(path(routes.series(series)), 'follow'))}
            />
            <Button
              variant="ghost"
              fullWidth
              label={t('access.notNow')}
              onClick={() => setSignInToFollow(false)}
            />
          </div>
        }
      >
        <p className="text-body-md text-fg-muted">{t('viewer.followSignInBody')}</p>
      </Sheet>

      <div className="lg:mt-6">
        <Tabs
          label={t('viewer.seriesSections')}
          items={tabs}
          value={tab}
          onChange={(next) => setTab(next as Tab)}
          className="px-4 md:px-8"
          panels={{
            episodes: (
              <EpisodesPanel
                series={series}
                query={episodes}
                resume={state.data?.resume ?? null}
                denied={denied}
              />
            ),
            related: (
              <ul className="grid grid-cols-3 gap-x-3 gap-y-6 px-4 pt-5 sm:grid-cols-4 md:grid-cols-5 md:gap-x-5 md:px-8 lg:grid-cols-7">
                {related.map((other) => (
                  <li key={other.id} className="min-w-0">
                    <SeriesPoster series={other} variant="grid" href={path(routes.series(other))} />
                  </li>
                ))}
              </ul>
            ),
            details: <SeriesDetailsPanel series={series} />,
          }}
        />
      </div>

      {series.episodeCount === 0 && (
        <EmptyState
          title={
            series.nextEpisodeAt
              ? t('viewer.comingOn', { date: format.date(series.nextEpisodeAt, 'dayLong') })
              : t('viewer.comingSoon')
          }
          body={t('viewer.comingBody')}
          action={{ label: t('viewer.discoverTitle'), href: path(routes.discover) }}
        />
      )}

      <div className="px-4 pt-10 pb-8 md:px-8">
        <Breadcrumbs
          label={t('viewer.breadcrumbs')}
          items={[
            { label: t('viewer.discoverTitle'), href: path(routes.discover) },
            ...(genre ? [{ label: genre.name, href: path(routes.genre(genre.slug)) }] : []),
            { label: series.title },
          ]}
        />
      </div>
    </article>
  );
}

/** Two lines with a soft end on a phone. The whole text is in the HTML and opens in place. */
function Synopsis({ text, language }: { text: string; language: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(true);
  return (
    /*
     * The text decides the direction of the whole block, so "More" covers the end of its last line: an English synopsis
     * on an Arabic page ends on the right. The paragraph has no `dir` of its own, or the block would take the button's.
     */
    <div className="relative mt-3 max-w-reading text-start" dir="auto">
      <p
        ref={(element) => {
          if (element && !open && element.scrollHeight <= element.clientHeight + 1 && long) setLong(false);
        }}
        className={clsx('text-body-lg', !open && 'line-clamp-2 lg:line-clamp-4')}
        lang={language}
      >
        {text}
      </p>
      {long && !open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="absolute end-0 bottom-0 from-base from-60% to-transparent ps-10 text-body-lg font-semibold text-accent-fg hit-area [&:dir(ltr)]:bg-linear-to-l [&:dir(rtl)]:bg-linear-to-r"
        >
          {t('common.more')}
          {/* The spoken name starts with the visible word, so voice control finds it (WCAG 2.5.3). */}
          <span className="sr-only">{`: ${t('viewer.moreText')}`}</span>
        </button>
      )}
    </div>
  );
}

/** The one Lumen button: the episode this person comes to next. Until that is known it starts the first one. */
function WatchButton({
  series,
  resume,
  film,
}: {
  series: SeriesDetails;
  resume: SeriesResume | null;
  film: boolean;
}) {
  const { t, path, format } = useI18n();
  const number = resume?.number ?? 1;
  const going = resume?.reason === 'CONTINUE' && resume.positionMs > 0;
  const label = film
    ? t(going ? 'viewer.continueFilm' : 'viewer.playFilm')
    : t(going ? 'viewer.continueEpisode' : 'viewer.playEpisode', { n: number });
  return (
    <Link
      href={path(routes.episode(series, number))}
      data-testid="app-series-watch"
      className="flex min-h-13 w-full items-center gap-3 rounded-control bg-accent px-4 text-fg-on-accent transition-[background-color,scale] duration-(--vy-duration-fast) hover:bg-accent-hover active:scale-[0.98] active:bg-accent-pressed"
    >
      <Play size={20} className="shrink-0 fill-current" strokeWidth={0} aria-hidden />
      <span className="type-title-md">{label}</span>
      {going && (
        <span className="ms-auto type-title-md tabular-nums" dir="ltr">
          {format.duration(resume.positionMs)}
        </span>
      )}
    </Link>
  );
}

function Action({
  icon: Icon,
  label,
  pressed,
  disabled,
  outline,
  onClick,
  testId,
}: {
  icon: LucideIcon;
  label: string;
  pressed?: boolean;
  disabled?: boolean;
  /** The sign itself changes, so it is not filled. */
  outline?: boolean;
  onClick: () => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      data-testid={testId}
      className="inline-flex min-h-13 flex-col items-center justify-center gap-1 rounded-control min-[24em]:min-h-11 text-label-lg text-fg-muted transition-colors duration-(--vy-duration-fast) hover:text-fg disabled:opacity-40 disabled:hover:text-fg-muted aria-pressed:text-fg min-[24em]:flex-row min-[24em]:gap-2"
    >
      <Icon
        size={20}
        strokeWidth={1.75}
        className={clsx('shrink-0', pressed && !outline && 'fill-current')}
        aria-hidden
      />
      {label}
    </button>
  );
}
