'use client';

import { Heart, Languages, ListVideo, Share2 } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { PlayerPager } from '@/components/player/PlayerPager';
import { EpisodesSheet, TracksSheet } from '@/components/player/sheets';
import { StreamLimit } from '@/components/player/StreamLimit';
import { VerticalVideoPlayer } from '@/components/player/VerticalVideoPlayer';
import { Button } from '@/components/ui/Button';
import { IconButton } from '@/components/ui/IconButton';
import { useI18n } from '@/i18n/provider';
import { episodes, grant, poster } from './fixtures';
import { Section } from './Section';
import type { KitText } from './strings';

const STILLS = [2, 5, 4] as const;

/** Three local HLS episodes in the pager, with everything the watch page puts around them. */
export function PlayerDemo({ text }: { text: KitText }) {
  const { t, locale } = useI18n();
  const [index, setIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [audio, setAudio] = useState('en');
  const [subtitles, setSubtitles] = useState<string | null>(
    locale.segment === 'ru' || locale.segment === 'ar' ? locale.segment : 'en',
  );
  const [liked, setLiked] = useState(false);
  const [sheet, setSheet] = useState<'tracks' | 'episodes'>();
  const [token, setToken] = useState('first');
  const [limited, setLimited] = useState(false);
  const [log, setLog] = useState<readonly string[]>([]);
  const write = useCallback((line: string) => setLog((old) => [line, ...old].slice(0, 8)), []);
  const list = useMemo(() => episodes(text), [text]);
  const grants = useMemo(() => STILLS.map((_, position) => grant(position + 1, token)), [token]);

  const actions = (
    <>
      <IconButton
        icon={Heart}
        variant="rail"
        label={t('player.like')}
        caption={t('player.like')}
        selected={liked}
        selectedClassName="text-like"
        onClick={() => setLiked(!liked)}
      />
      <IconButton
        icon={ListVideo}
        variant="rail"
        label={t('player.episodes')}
        caption={t('player.episodes')}
        hasPopup="dialog"
        onClick={() => setSheet('episodes')}
      />
      <IconButton
        icon={Languages}
        variant="rail"
        label={t('player.languages')}
        caption={t('common.language')}
        hasPopup="dialog"
        onClick={() => setSheet('tracks')}
      />
      <IconButton icon={Share2} variant="rail" label={t('player.share')} caption={t('player.share')} />
    </>
  );

  return (
    <Section id="player" title={text.player}>
      <div className="grid gap-8 px-4 md:grid-cols-[auto_1fr] md:px-8 lg:gap-24">
        <div className="mx-auto aspect-[9/16] w-full max-w-[calc(min(80dvh,46rem)*9/16)] md:w-[calc(min(80dvh,46rem)*9/16)]">
          <PlayerPager
            label={text.series[0]}
            items={STILLS}
            itemKey={String}
            index={index}
            onIndexChange={setIndex}
            renderItem={(still, slot) => {
              const number = STILLS.indexOf(still) + 1;
              const episode = t('access.episode', { n: number });
              return (
                <VerticalVideoPlayer
                  title={t('player.label', { title: text.series[0], episode })}
                  poster={poster(still)}
                  grant={grants[number - 1]}
                  active={slot.active}
                  preload={slot.preload}
                  muted={muted}
                  onMutedChange={setMuted}
                  audioTrackId={audio}
                  subtitleTrackId={subtitles}
                  onSubtitleToggle={() => setSubtitles(subtitles ? null : 'en')}
                  onProgress={(report) => write(`${number}: ${JSON.stringify(report)}`)}
                  onTokenRefreshNeeded={() => {
                    write(`${number}: new token`);
                    setToken('renewed');
                  }}
                  onLike={() => setLiked(true)}
                  overlay={
                    limited && slot.active ? (
                      <StreamLimit
                        onStopOthers={async () => {
                          await new Promise((resolve) => setTimeout(resolve, 600));
                          setLimited(false);
                        }}
                      />
                    ) : undefined
                  }
                  rail={actions}
                  caption={
                    <>
                      <p className="type-title-md" dir="auto">
                        {text.series[0]}
                      </p>
                      <p className="text-body-sm text-media-fg-muted">
                        {episode} · {text.episodes[number - 1]}
                      </p>
                    </>
                  }
                />
              );
            }}
          />
        </div>
        <div className="grid content-start gap-4">
          <p className="max-w-reading text-body-md text-fg-muted">{text.next}</p>
          <div className="flex flex-wrap gap-3">
            <Button
              variant="secondary"
              size="sm"
              label={text.expire}
              onClick={() => setToken('expired')}
              testId="expire-token"
            />
            <Button
              variant="secondary"
              size="sm"
              label={text.limit}
              onClick={() => setLimited(true)}
              testId="stream-limit"
            />
          </div>
          <h3 className="mt-4 type-title-sm">{text.log}</h3>
          <ol className="grid gap-1 type-mono-md text-fg-muted" dir="ltr" data-testid="player-log">
            {log.map((line, position) => (
              <li key={log.length - position} className="break-all">
                {line}
              </li>
            ))}
          </ol>
        </div>
      </div>
      <TracksSheet
        open={sheet === 'tracks'}
        onClose={() => setSheet(undefined)}
        grant={grants[index]}
        audioTrackId={audio}
        subtitleTrackId={subtitles}
        onAudioChange={setAudio}
        onSubtitleChange={setSubtitles}
      />
      <EpisodesSheet
        open={sheet === 'episodes'}
        onClose={() => setSheet(undefined)}
        seriesTitle={text.series[0]}
        episodes={list}
        currentNumber={index + 1}
        onSelect={(episode) => {
          if (episode.number <= STILLS.length) setIndex(episode.number - 1);
          setSheet(undefined);
        }}
      />
    </Section>
  );
}
