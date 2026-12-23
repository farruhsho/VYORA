'use client';

import { useQuery } from '@tanstack/react-query';
import { ImagePlus, Sparkles, X } from 'lucide-react';
import { clsx } from 'clsx';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dropzone, type DropzoneRejection } from '@/components/ui/Dropzone';
import { IconButton } from '@/components/ui/IconButton';
import { Spinner } from '@/components/ui/Spinner';
import { api, keys } from './api';
import type { FrameRef } from './logic';
import { useStudioI18n } from './messages';
import { IMAGE_MAX_MB, type PictureInCheck, type SlotUpload } from './pictureUploads';
import { IMAGE_MAX_BYTES, IMAGE_TYPES } from './upload';

/**
 * The small picture of a frame. An earlier take and a kept draft know only the id of the file, and a signed link ends after an
 * hour: then the server is asked for a new one.
 */
function useThumbnail({ assetId, thumbnailUrl }: FrameRef) {
  const [failed, setFailed] = useState<'none' | 'own' | 'fresh'>('none');
  const own = failed === 'none' ? thumbnailUrl : null;
  const asset = useQuery({
    queryKey: keys.asset(assetId),
    queryFn: ({ signal }) => api.media.getAsset({ params: { assetId } }, { signal }),
    enabled: own === null && failed !== 'fresh',
    staleTime: 50 * 60_000,
    retry: false,
  });
  return {
    url: own ?? (failed === 'fresh' ? null : (asset.data?.thumbnailUrl ?? null)),
    onError: () => setFailed(own ? 'own' : 'fresh'),
  };
}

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
  const { url, onError } = useThumbnail(frame);
  return (
    <figure className="relative w-28 shrink-0 overflow-hidden rounded-frame border border-line bg-surface-2">
      <div className="aspect-[9/16]">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- a signed media URL, never optimised by Next
          <img
            src={url}
            alt={label}
            onError={onError}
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

/** A picture that the server is still getting or checking, from the file on this computer. */
export function PictureCheck({ picture }: { picture: PictureInCheck }) {
  const { s } = useStudioI18n();
  return (
    <div className="grid w-28 gap-1" data-testid="studio-picture-checking">
      <div className="aspect-[9/16] overflow-hidden rounded-frame border border-line bg-surface-2">
        {/* eslint-disable-next-line @next/next/no-img-element -- a file of this tab */}
        <img src={picture.url} alt={picture.name} className="size-full object-contain opacity-60" />
      </div>
      <span role="status" className="flex items-start gap-1.5 text-caption text-fg-muted">
        <Spinner size={14} />
        {s('frames.checking')}
      </span>
    </div>
  );
}

/** The refusal of the Dropzone as a reason of the upload. */
export const refusalOf = (reason: DropzoneRejection) => (reason === 'size' ? 'size' : 'type');

/**
 * One frame slot of the composer: «Загрузить» (Dropzone → media.uploads), «Из дублей-кадров» and «Сгенерировать кадр».
 * A disabled slot says why, for example «Модель не умеет конечный кадр».
 */
export function FrameSlot({
  label,
  upload,
  value,
  onChange,
  imageTakes = [],
  onGenerateFrame,
  disabledReason,
  cropped = true,
  testId,
}: {
  label: string;
  /** The upload of this slot, which the composer keeps. */
  upload: SlotUpload;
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
  const [picking, setPicking] = useState(false);
  const [inCheck] = upload.checking;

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
          <FrameThumb key={value.assetId} frame={value} label={label} cropped={cropped} />
          <div className="grid gap-1">
            {cropped && <span className="text-caption text-fg-muted">{s('frames.crop')}</span>}
            <span className="text-caption text-fg-muted">{s('frames.keyQc')}</span>
            <IconButton icon={X} label={s('frames.remove')} size="sm" onClick={() => onChange(null)} />
          </div>
        </div>
      ) : inCheck ? (
        <PictureCheck picture={inCheck} />
      ) : (
        <>
          <Dropzone
            label={s('frames.upload')}
            hint={s('frames.uploadHint', { mb: IMAGE_MAX_MB })}
            accept={IMAGE_TYPES}
            maxBytes={IMAGE_MAX_BYTES}
            onFiles={upload.start}
            onReject={(reason) => upload.refuse(refusalOf(reason))}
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
      {upload.error && (
        <span role="alert" className="text-caption text-danger">
          {upload.error}
        </span>
      )}
    </div>
  );
}
