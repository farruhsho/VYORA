'use client';

/**
 * The storyboard strip under the board (spec 4): every shot in order, as its chosen take, its key frame or a gap, red while
 * its takes wait for a choice, with the chosen length against the plan. «Смотреть подряд» plays the chosen takes one after
 * another in the browser, large and over the page, each cut as the film cuts it (`usableWindow`). It is a playlist, not a
 * render.
 */
import type { SceneSummary, Shot } from '@platform/contracts';
import { Play } from 'lucide-react';
import { clsx } from 'clsx';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { sellerOf } from '@/features/video-studio/cloud';
import { clock } from '@/features/video-studio/logic';
import { useAccessUrl } from '@/features/video-studio/TakeCard';
import { SCENE_TARGET_MS, needsChoice, shotLength, usableWindow } from './logic';
import { useScreensI18n } from './messages';

export interface StripItem {
  shot: Shot;
  /** Asset of the chosen video take, if any. */
  assetId: string | null;
  takeDurationMs: number | null;
  /** Made by the model on our own computer, which spoils the edges of a take. */
  isLocal: boolean;
}

export function stripItems(shots: readonly Shot[]): StripItem[] {
  return [...shots]
    .sort((a, b) => a.sceneNumber - b.sceneNumber || a.shotNumber - b.shotNumber)
    .map((shot) => {
      const asset = shot.selectedTake?.result.asset ?? null;
      return {
        shot,
        assetId: asset?.kind === 'VIDEO' ? asset.id : null,
        takeDurationMs: shot.selectedTake?.result.durationMs ?? asset?.durationMs ?? null,
        isLocal: sellerOf(shot.selectedTake?.modelKey) === null,
      };
    });
}

function Player({ items, onClose }: { items: readonly StripItem[]; onClose: () => void }) {
  const { x } = useScreensI18n();
  const [index, setIndex] = useState(0);
  const item = items[index] ?? null;
  const url = useAccessUrl(item?.assetId, Boolean(item));
  if (!item) return null;
  const range = usableWindow(item.takeDurationMs, item.isLocal);
  const next = () => {
    if (index + 1 >= items.length) onClose();
    else setIndex(index + 1);
  };
  const number = `${item.shot.sceneNumber}.${item.shot.shotNumber}`;
  return (
    <Dialog open onClose={onClose} title={x('strip.playing', { n: number })} testId="board-strip-player">
      <div className="mx-auto aspect-[9/16] h-[calc(100dvh-12rem)] max-w-full">
        {url.data && (
          <video
            key={item.shot.id}
            src={url.data.url}
            className="size-full rounded-frame bg-black object-contain"
            autoPlay
            controls
            playsInline
            onLoadedMetadata={(event) => {
              event.currentTarget.currentTime = range.start;
            }}
            onTimeUpdate={(event) => {
              if (event.currentTarget.currentTime >= range.end) next();
            }}
            onEnded={next}
          />
        )}
      </div>
    </Dialog>
  );
}

export function StoryboardStrip({
  scenes,
  shots,
  takeCounts,
  onOpenShot,
}: {
  scenes: readonly SceneSummary[];
  shots: readonly Shot[];
  /** Finished takes per shot. */
  takeCounts: ReadonlyMap<string, number>;
  onOpenShot: (shotId: string) => void;
}) {
  const { x } = useScreensI18n();
  const [playing, setPlaying] = useState(false);
  const items = stripItems(shots);
  const playable = items.filter((item) => item.assetId !== null);
  const doneMs = items
    .filter((item) => item.shot.selectedTake !== null)
    .reduce((sum, item) => sum + shotLength(item.shot), 0);
  const planMs = scenes.reduce((sum, scene) => sum + (scene.durationTargetMs ?? SCENE_TARGET_MS), 0);

  return (
    <section
      aria-label={x('strip.label')}
      className="grid gap-2 border-t border-line-subtle pt-3"
      data-testid="board-strip"
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="type-title-sm">{x('strip.label')}</h2>
        <span className="tabular-nums text-caption text-fg-muted">
          {x('strip.total', {
            done: clock(Math.round(doneMs / 1000)),
            plan: clock(Math.round(planMs / 1000)),
          })}
        </span>
        <span className="ms-auto">
          <Button
            size="sm"
            iconStart={Play}
            label={x('strip.play')}
            disabled={playable.length === 0}
            onClick={() => setPlaying(true)}
            testId="board-strip-play"
          />
        </span>
      </div>
      {playable.length === 0 && <p className="text-caption text-fg-muted">{x('strip.empty')}</p>}
      {playing && <Player items={playable} onClose={() => setPlaying(false)} />}
      <ol className="no-scrollbar flex gap-1 overflow-x-auto pb-1">
        {items.map((item) => {
          const number = `${item.shot.sceneNumber}.${item.shot.shotNumber}`;
          const key = item.shot.references.find((ref) => ref.kind === 'FIRST_FRAME')?.asset ?? null;
          const thumb = item.shot.selectedTake?.result.asset?.thumbnailUrl ?? null;
          const gap = item.shot.selectedTake === null;
          const waits = needsChoice(item.shot, takeCounts.get(item.shot.id));
          const label = gap
            ? key
              ? x('strip.keyOnly', { n: number })
              : x('strip.gap', { n: number })
            : x('shot.label', { n: number });
          return (
            <li key={item.shot.id} className="shrink-0">
              <button
                type="button"
                className={clsx(
                  'block aspect-[9/16] w-10 overflow-hidden rounded-badge border-2 bg-surface-2',
                  waits ? 'border-danger' : gap ? 'border-line-subtle' : 'border-transparent',
                )}
                aria-label={label}
                title={label}
                onClick={() => onOpenShot(item.shot.id)}
                data-gap={gap || undefined}
              >
                {(thumb ?? key?.thumbnailUrl) && (
                  // eslint-disable-next-line @next/next/no-img-element -- signed media thumbnail
                  <img src={(thumb ?? key?.thumbnailUrl)!} alt="" className="size-full object-cover" />
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
