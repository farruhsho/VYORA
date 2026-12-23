'use client';

import { ImagePlus, Sparkles, X } from 'lucide-react';
import { clsx } from 'clsx';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { IconButton } from '@/components/ui/IconButton';
import type { FrameRef } from './logic';
import { useStudioI18n } from './messages';
import { IMAGE_MAX_BYTES, IMAGE_TYPES, UploadRefused, uploadImage } from './upload';

const MB = Math.round(IMAGE_MAX_BYTES / 1024 / 1024);

/**
 * A frame picture: the 9:16 704×1280 crop is drawn over it, because the local adapter crops to the centre (spec 3.1(4)).
 * Without `cropped` the whole picture is shown: a paid seller gets it with its own ratio.
 */
export function FrameThumb({
  frame,
  label,
  cropped = true,
}: {
  frame: FrameRef;
  label: string;
  cropped?: boolean;
}) {
  const { s } = useStudioI18n();
  return (
    <figure className="relative w-28 shrink-0 overflow-hidden rounded-frame border border-line bg-surface-2">
      <div className="aspect-[9/16]">
        {frame.thumbnailUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed media URL, never optimised by Next
          <img
            src={frame.thumbnailUrl}
            alt={label}
            className={clsx('size-full', cropped ? 'object-cover' : 'object-contain')}
          />
        ) : (
          <span
            className="grid size-full place-items-center p-2 text-center text-caption text-fg-subtle"
            dir="auto"
          >
            {frame.name ?? label}
          </span>
        )}
      </div>
      {cropped && (
        <>
          <span
            aria-hidden
            className="pointer-events-none absolute inset-0 border-2 border-dashed border-accent/70"
          />
          <figcaption className="sr-only">{s('frames.crop')}</figcaption>
        </>
      )}
    </figure>
  );
}

/**
 * One frame slot of the composer: «Загрузить» (Dropzone → media.uploads), «Из дублей-кадров» and «Сгенерировать кадр».
 * A disabled slot says why, for example «Модель не умеет конечный кадр».
 */
export function FrameSlot({
  label,
  projectId,
  value,
  onChange,
  imageTakes = [],
  onGenerateFrame,
  disabledReason,
  cropped = true,
  testId,
}: {
  label: string;
  projectId: string;
  value: FrameRef | null;
  onChange: (frame: FrameRef | null) => void;
  /** Image takes the slot can use. */
  imageTakes?: readonly FrameRef[];
  /** «Сгенерировать кадр»: the composer switches to Кадр mode with the same prompt. */
  onGenerateFrame?: () => void;
  disabledReason?: string | null;
  /** False for a paid seller, which keeps the ratio of the picture. */
  cropped?: boolean;
  testId?: string;
}) {
  const { s } = useStudioI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      onChange(await uploadImage(file, projectId));
    } catch (cause) {
      setError(
        cause instanceof UploadRefused
          ? cause.reason === 'type'
            ? s('frames.refusedType')
            : s('frames.refusedSize', { mb: MB })
          : s('frames.uploadFailed'),
      );
    } finally {
      setBusy(false);
    }
  };

  if (disabledReason) {
    return (
      <div className="grid gap-1" data-testid={testId}>
        <span className="text-label-md text-fg-muted">{label}</span>
        <span className="rounded-card border border-dashed border-line-subtle p-3 text-caption text-fg-subtle">
          {disabledReason}
        </span>
      </div>
    );
  }

  return (
    <div className="grid gap-2" data-testid={testId}>
      <span className="text-label-md">{label}</span>
      {value ? (
        <div className="flex items-start gap-3">
          <FrameThumb frame={value} label={label} cropped={cropped} />
          <div className="grid gap-1">
            {cropped && <span className="text-caption text-fg-muted">{s('frames.crop')}</span>}
            <span className="text-caption text-fg-muted">{s('frames.keyQc')}</span>
            <IconButton icon={X} label={s('frames.remove')} size="sm" onClick={() => onChange(null)} />
          </div>
        </div>
      ) : (
        <>
          <Dropzone
            label={s('frames.upload')}
            hint={s('frames.uploadHint', { mb: MB })}
            accept={IMAGE_TYPES}
            maxBytes={IMAGE_MAX_BYTES}
            busy={busy}
            onFiles={([file]) => file && void upload(file)}
            onReject={(reason) =>
              setError(reason === 'size' ? s('frames.refusedSize', { mb: MB }) : s('frames.refusedType'))
            }
            testId={testId ? `${testId}-drop` : undefined}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="ghost"
              iconStart={ImagePlus}
              label={s('frames.fromTakes')}
              onClick={() => setPicking((now) => !now)}
            />
            {onGenerateFrame && (
              <Button
                size="sm"
                variant="ghost"
                iconStart={Sparkles}
                label={s('frames.generate')}
                onClick={onGenerateFrame}
              />
            )}
          </div>
          {picking && (
            <div role="group" aria-label={s('frames.pickTake')} className="flex flex-wrap gap-2">
              {imageTakes.length === 0 ? (
                <span className="text-caption text-fg-subtle">{s('frames.noImageTakes')}</span>
              ) : (
                imageTakes.map((take) => (
                  <button
                    key={take.assetId}
                    type="button"
                    className={clsx('rounded-frame focus-visible:outline-2 focus-visible:outline-focus')}
                    onClick={() => {
                      onChange(take);
                      setPicking(false);
                    }}
                  >
                    <FrameThumb frame={take} label={take.name ?? s('frames.pickTake')} cropped={cropped} />
                  </button>
                ))
              )}
            </div>
          )}
        </>
      )}
      {error && (
        <span role="alert" className="text-caption text-danger">
          {error}
        </span>
      )}
    </div>
  );
}
