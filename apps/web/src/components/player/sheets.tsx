'use client';

import type { EpisodeListItem, PlaybackGrant } from '@platform/contracts';
import { clsx } from 'clsx';
import type { EpisodeGridProps } from '@/components/media/EpisodeGrid';
import { EpisodeTile } from '@/components/media/EpisodeTile';
import { LanguagePicker, type LanguageOption } from '@/components/ui/LanguagePicker';
import { Sheet } from '@/components/ui/Sheet';
import { localeFromCode } from '@/i18n/locales';
import { useI18n } from '@/i18n/provider';

const OFF = 'off';

/** Audio and subtitles of the running episode: two taps away from any video. Only published tracks are in a grant. */
export function TracksSheet({
  open,
  onClose,
  grant,
  audioTrackId,
  subtitleTrackId,
  onAudioChange,
  onSubtitleChange,
}: {
  open: boolean;
  onClose: () => void;
  grant: Pick<PlaybackGrant, 'audioTracks' | 'subtitleTracks'>;
  audioTrackId: string | null;
  subtitleTrackId: string | null;
  onAudioChange: (id: string) => void;
  onSubtitleChange: (id: string | null) => void;
}) {
  const { t } = useI18n();
  const name = (code: string, label: string) => localeFromCode(code)?.endonym ?? label;
  const audio: LanguageOption[] = grant.audioTracks.map((track) => ({
    value: track.id,
    label: name(track.languageCode, track.label),
    lang: track.languageCode,
    badges: [
      ...(track.kind === 'ORIGINAL' ? [{ label: t('common.original'), variant: 'neutral' as const }] : []),
      ...(track.isAiVoice ? [{ label: t('common.aiVoice'), variant: 'ai' as const }] : []),
    ],
  }));
  const subtitles: LanguageOption[] = [
    { value: OFF, label: t('player.captionsOff') },
    ...grant.subtitleTracks.map((track) => ({
      value: track.id,
      label: name(track.languageCode, track.label),
      lang: track.languageCode,
      badges: track.isMachineTranslated
        ? [{ label: t('common.autoTranslated'), variant: 'ai' as const }]
        : [],
    })),
  ];
  return (
    <Sheet open={open} onClose={onClose} title={t('player.languages')} media testId="app-tracks-sheet">
      <div className="grid gap-6">
        <LanguagePicker
          label={t('player.audio')}
          options={audio}
          value={audioTrackId ?? ''}
          onChange={onAudioChange}
        />
        <LanguagePicker
          label={t('player.captions')}
          options={subtitles}
          value={subtitleTrackId ?? OFF}
          onChange={(value) => onSubtitleChange(value === OFF ? null : value)}
        />
      </div>
    </Sheet>
  );
}

/** What one episode is for this person, in one word under its frame. */
export type EpisodeState = 'now' | 'watched' | 'free' | 'open' | 'temporary' | 'vip' | 'locked';

export function episodeState(episode: EpisodeListItem, currentNumber?: number): EpisodeState {
  const { label, canWatch, until } = episode.access;
  if (episode.number === currentNumber) return 'now';
  if (episode.progress?.completed) return 'watched';
  if (!canWatch) return label === 'PREMIUM' || label === 'EARLY' ? 'vip' : 'locked';
  if (label === 'FREE') return 'free';
  return until ? 'temporary' : 'open';
}

const STATE_KEY = {
  now: 'player.stateNow',
  watched: 'player.stateWatched',
  free: 'player.stateFree',
  open: 'player.stateOpen',
  temporary: 'player.stateTemporary',
  vip: 'player.stateVip',
  locked: 'player.stateLocked',
} as const;

const STATE_TONE: Record<EpisodeState, string> = {
  now: 'text-accent-fg',
  watched: 'text-fg-subtle',
  free: 'text-success',
  open: 'text-fg-muted',
  temporary: 'text-fg-muted',
  vip: 'text-premium',
  locked: 'text-fg-subtle',
};

/**
 * All episodes of the series, as the switcher at the bottom of the player: how many are open, locked and watched, one
 * segment per episode, then the frames with the state of each under it. A locked one opens its sheet, which the screen
 * does.
 */
export function EpisodesSheet({
  open,
  onClose,
  seriesTitle,
  ...grid
}: {
  open: boolean;
  onClose: () => void;
  seriesTitle: string;
} & EpisodeGridProps) {
  const { t } = useI18n();
  const { episodes, currentNumber } = grid;
  const opened = episodes.filter((episode) => episode.access.canWatch).length;
  const watched = episodes.filter((episode) => episode.progress?.completed).length;
  const states = episodes.map((episode) => episodeState(episode, currentNumber));
  return (
    <Sheet open={open} onClose={onClose} title={seriesTitle} media testId="app-episodes-sheet">
      <div className="media-compact">
        <p className="text-body-md text-fg" data-testid="app-episodes-summary">
          {[
            t('player.episodesOpen', { open: opened, total: episodes.length }),
            episodes.length > opened && t('player.episodesLocked', { n: episodes.length - opened }),
            watched > 0 && t('player.episodesWatched', { n: watched }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        {/* One segment per episode: watched, open, locked. The words above say the same for a screen reader. */}
        <div className="mt-2 mb-4 flex h-1.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
          {states.map((state, index) => (
            <span
              key={episodes[index]!.id}
              className={clsx(
                'min-w-0 flex-1',
                state === 'now'
                  ? 'bg-accent'
                  : state === 'watched'
                    ? 'bg-fg-muted'
                    : state === 'locked' || state === 'vip'
                      ? 'bg-surface-3'
                      : 'bg-fg',
              )}
            />
          ))}
        </div>
        <ul className="grid grid-cols-4 gap-x-1.5 gap-y-3 sm:grid-cols-5">
          {episodes.map((episode, index) => (
            <li key={episode.id} className="grid gap-1">
              <EpisodeTile
                episode={episode}
                isCurrent={episode.number === currentNumber}
                showPrice={false}
                onSelect={() => grid.onSelect(episode)}
              />
              <span
                className={clsx('truncate text-center text-label-md', STATE_TONE[states[index]!])}
                aria-hidden
              >
                {t(STATE_KEY[states[index]!])}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Sheet>
  );
}
