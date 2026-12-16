'use client';

import type { EpisodeListItem, PlaybackGrant } from '@platform/contracts';
import { useState } from 'react';
import { EpisodeTile } from '@/components/media/EpisodeTile';
import { LanguagePicker, type LanguageOption } from '@/components/ui/LanguagePicker';
import { Sheet } from '@/components/ui/Sheet';
import { Tabs } from '@/components/ui/Tabs';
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

const RANGE = 30;

/** All episodes of the series with their lock state. A locked one opens the unlock sheet, which the screen does. */
export function EpisodesSheet({
  open,
  onClose,
  seriesTitle,
  episodes,
  currentNumber,
  onSelect,
}: {
  open: boolean;
  onClose: () => void;
  seriesTitle: string;
  episodes: readonly EpisodeListItem[];
  currentNumber: number;
  onSelect: (episode: EpisodeListItem) => void;
}) {
  const { t } = useI18n();
  const currentRange = Math.floor(
    Math.max(
      0,
      episodes.findIndex((episode) => episode.number === currentNumber),
    ) / RANGE,
  );
  const [range, setRange] = useState(currentRange);
  const ranges = Array.from({ length: Math.ceil(episodes.length / RANGE) }, (_, index) => ({
    id: String(index),
    label: t('player.range', {
      from: index * RANGE + 1,
      to: Math.min((index + 1) * RANGE, episodes.length),
    }),
  }));
  const grid = (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(3.5rem,1fr))] gap-2">
      {episodes.slice(range * RANGE, (range + 1) * RANGE).map((episode) => (
        <EpisodeTile
          key={episode.id}
          episode={episode}
          variant="number"
          isCurrent={episode.number === currentNumber}
          onSelect={() => onSelect(episode)}
        />
      ))}
    </div>
  );
  return (
    <Sheet open={open} onClose={onClose} title={seriesTitle} media testId="app-episodes-sheet">
      <p className="mb-4 text-body-sm text-fg-muted">{t('access.episodeCount', { n: episodes.length })}</p>
      {ranges.length > 1 ? (
        <Tabs
          variant="pill"
          label={t('player.episodes')}
          items={ranges}
          value={String(range)}
          onChange={(id) => setRange(Number(id))}
        >
          {grid}
        </Tabs>
      ) : (
        grid
      )}
    </Sheet>
  );
}
