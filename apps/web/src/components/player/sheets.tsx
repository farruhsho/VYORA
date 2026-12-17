'use client';

import type { PlaybackGrant } from '@platform/contracts';
import { EpisodeGrid, type EpisodeGridProps } from '@/components/media/EpisodeGrid';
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

/** All episodes of the series with their lock state. A locked one opens the unlock sheet, which the screen does. */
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
  return (
    <Sheet open={open} onClose={onClose} title={seriesTitle} media testId="app-episodes-sheet">
      <p className="mb-4 text-body-sm text-fg-muted">
        {t('access.episodeCount', { n: grid.episodes.length })}
      </p>
      <EpisodeGrid {...grid} />
    </Sheet>
  );
}
