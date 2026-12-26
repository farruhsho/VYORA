'use client';

import { useQuery } from '@tanstack/react-query';
import { ImagePlus, X } from 'lucide-react';
import { clsx } from 'clsx';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { IconButton } from '@/components/ui/IconButton';
import { Spinner } from '@/components/ui/Spinner';
import { api, keys } from './api';
import type { FrameRef } from './logic';
import { useStudioI18n } from './messages';
import type { PictureInCheck, SlotUpload } from './pictureUploads';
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

/** «Взять готовую картинку»: the finished pictures of this shot or of the sandbox. Nothing while there are none. */
export function FromTakes({
  label,
  imageTakes,
  onPick,
  cropped,
}: {
  label: string;
  imageTakes: readonly FrameRef[];
  onPick: (frame: FrameRef) => void;
  cropped: boolean;
}) {
  const { s } = useStudioI18n();
  const [picking, setPicking] = useState(false);
  if (imageTakes.length === 0) return null;
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        iconStart={ImagePlus}
        label={label}
        onClick={() => setPicking((now) => !now)}
      />
      {picking && (
        <div role="group" aria-label={s('frames.pickTake')} className="flex basis-full flex-wrap gap-2">
          {imageTakes.map((take) => (
            <button
              key={take.assetId}
              type="button"
              className="rounded-frame focus-visible:outline-2 focus-visible:outline-focus"
              onClick={() => {
                onPick(take);
                setPicking(false);
              }}
            >
              <FrameThumb frame={take} label={take.name ?? s('frames.pickTake')} cropped={cropped} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * One picture of the form: an area to drop it on (Dropzone → media.uploads), then the picture itself with «Убрать». A
 * disabled slot says why, for example «Модель не умеет конечный кадр».
 */
export function FrameSlot({
  label,
  hideLabel = false,
  hint,
  upload,
  value,
  onChange,
  onMany,
  imageTakes = [],
  disabledReason,
  cropped = true,
  testId,
}: {
  label: string;
  /** A heading above the slot says it already. */
  hideLabel?: boolean;
  hint?: string;
  /** The upload of this slot, which the composer keeps. */
  upload: SlotUpload;
  value: FrameRef | null;
  onChange: (frame: FrameRef | null) => void;
  /** Several files at once. Without it the slot asks for one. */
  onMany?: (files: readonly File[]) => void;
  /** Image takes the slot can use. */
  imageTakes?: readonly FrameRef[];
  disabledReason?: string | null;
  /** False for a paid seller, which keeps the ratio of the picture. */
  cropped?: boolean;
  testId?: string;
}) {
  const { s } = useStudioI18n();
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
      {!hideLabel && <span className="text-label-md">{label}</span>}
      {value ? (
        <div className="flex items-start gap-3">
          <FrameThumb key={value.assetId} frame={value} label={label} cropped={cropped} />
          <div className="grid gap-1">
            {cropped && <span className="text-caption text-fg-muted">{s('frames.crop')}</span>}
            <IconButton icon={X} label={s('frames.remove')} size="sm" onClick={() => onChange(null)} />
          </div>
        </div>
      ) : inCheck ? (
        <PictureCheck picture={inCheck} />
      ) : (
        <>
          <Dropzone
            label={s('photo.add')}
            {...(hint ? { hint } : {})}
            accept={IMAGE_TYPES}
            maxBytes={IMAGE_MAX_BYTES}
            multiple={Boolean(onMany)}
            onFiles={(files) => (onMany && files.length > 1 ? onMany(files) : upload.start(files))}
            onReject={upload.refuse}
            testId={testId ? `${testId}-drop` : undefined}
          />
          <div className="flex flex-wrap gap-2 empty:hidden">
            <FromTakes
              label={s('frames.fromTakes')}
              imageTakes={imageTakes}
              cropped={cropped}
              onPick={onChange}
            />
          </div>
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
