'use client';

import type { CatalogImage } from '@platform/contracts';
import { useEffect, useEffectEvent, useState, type ReactNode } from 'react';
import { MediaImage } from '@/components/media/MediaImage';
import { Button, type ButtonProps } from '@/components/ui/Button';
import { useI18n } from '@/i18n/provider';

/** Lower part of the frame. The last picture of the episode stays visible above it. */
function Card({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="flex size-full animate-vy-fade-in items-end bg-linear-to-t from-black/88 via-black/56 to-black/16">
      <section
        aria-label={label}
        className="w-full px-4 pt-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
        data-testid="app-end-card"
      >
        {children}
      </section>
    </div>
  );
}

const SECONDS = 3;

/**
 * After the end of an episode (PLAY-004): the next one starts in three seconds, or on a tap when the person has turned
 * automatic play off or asked for less motion.
 */
export function NextEpisodeCard({
  number,
  title,
  still,
  auto,
  onNext,
  onCancel,
}: {
  number: number;
  title: string | null;
  still: CatalogImage | null;
  auto: boolean;
  onNext: (automatic: boolean) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [left, setLeft] = useState(SECONDS);
  const next = useEffectEvent(onNext);
  useEffect(() => {
    if (!auto) return;
    const timer = setInterval(() => setLeft((seconds) => seconds - 1), 1000);
    return () => clearInterval(timer);
  }, [auto]);
  useEffect(() => {
    if (auto && left <= 0) next(true);
  }, [auto, left]);

  const name = t('access.episode', { n: number });
  return (
    <Card label={t('player.next')}>
      <div className="flex items-center gap-4">
        <span className="relative block aspect-cover w-18 shrink-0 overflow-hidden rounded-frame bg-surface-2">
          <MediaImage image={still} alt="" sizes="72px" />
        </span>
        <div className="min-w-0">
          <p className="text-body-sm text-media-fg-muted" role="status">
            {auto ? t('player.nextIn', { n: Math.max(1, left) }) : t('player.next')}
          </p>
          <p className="mt-0.5 line-clamp-2 type-title-lg text-media-fg" dir="auto">
            {title ? `${name}. ${title}` : name}
          </p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <Button label={t('common.cancel')} size="lg" onClick={onCancel} />
        <Button
          label={t(auto ? 'player.playNext' : 'player.watchOn')}
          variant="primary"
          size="lg"
          onClick={() => onNext(false)}
          testId="app-play-next"
        />
      </div>
    </Card>
  );
}

/** After the last published episode, or after a film. */
export function TheEndCard({
  title,
  body,
  primary,
  secondary,
}: {
  title: string;
  body?: string;
  primary: ButtonProps;
  secondary: ButtonProps;
}) {
  return (
    <Card label={title}>
      <h2 className="type-display-md text-media-fg" dir="auto">
        {title}
      </h2>
      {body && <p className="mt-2 text-body-md text-media-fg-muted">{body}</p>}
      <div className="mt-5 grid gap-3">
        <Button {...primary} variant="primary" size="lg" fullWidth />
        <Button {...secondary} size="lg" fullWidth />
      </div>
    </Card>
  );
}
