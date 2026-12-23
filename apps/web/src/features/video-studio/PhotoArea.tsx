'use client';

/**
 * «Фото» of the clip form: one area for every model. For a video it is the picture the video starts with, or, chosen under
 * «Ещё настройки», the people and things HappyWan has to show; for a frame it is what the frame should look like.
 */
import { RECIPE } from '@platform/contracts/dist/video-studio';
import { Sparkles, X } from 'lucide-react';
import { useId } from 'react';
import { Button } from '@/components/ui/Button';
import { Dropzone } from '@/components/ui/Dropzone';
import { IconButton } from '@/components/ui/IconButton';
import { RadioCards } from '@/components/ui/RadioCards';
import { MAX_PICTURES, withSource, type PictureRef } from './cloud';
import type { ComposerChange } from './CloudSections';
import { FrameSlot, FrameThumb, FromTakes, PictureCheck } from './FrameSlot';
import type { ComposerValues, FrameRef } from './logic';
import { useStudioI18n } from './messages';
import type { PictureUploads, SlotUpload } from './pictureUploads';
import { IMAGE_MAX_BYTES, IMAGE_TYPES } from './upload';

interface PhotoProps {
  values: ComposerValues;
  onChange: ComposerChange;
  /** HappyWan makes the take: it keeps the whole picture and takes several of them. */
  cloud: boolean;
  uploads: PictureUploads;
}

const plus = (now: readonly PictureRef[], frame: FrameRef): PictureRef[] =>
  now.some(({ assetId }) => assetId === frame.assetId)
    ? [...now]
    : [...now, { ...frame, kind: 'STYLE' as const }].slice(0, MAX_PICTURES);

export function PhotoArea({ values, onChange, cloud, uploads }: PhotoProps) {
  const { s } = useStudioI18n();
  const id = useId();
  const pictures = uploads.slot('pictures', (frame) =>
    onChange((now) => ({ pictures: plus(now.pictures, frame) })),
  );
  const refs = uploads.slot('refs', (frame) =>
    onChange((now) => ({ refs: [...now.refs, frame].slice(0, RECIPE.maxRefs) })),
  );
  const first = uploads.slot('first', (firstFrame) => onChange({ firstFrame }));
  return (
    <section
      aria-labelledby={id}
      className="grid gap-2"
      data-testid={cloud ? 'studio-cloud-pictures' : 'studio-photo'}
    >
      <h3 id={id} className="type-title-sm">
        {s('photo.title')}
      </h3>
      {values.mode === 'IMAGE' ? (
        <PictureList
          pictures={values.refs}
          upload={refs}
          max={RECIPE.maxRefs}
          hint={s('photo.hintRefs', { n: RECIPE.maxRefs })}
          onRemove={(assetId) =>
            onChange((now) => ({ refs: now.refs.filter((entry) => entry.assetId !== assetId) }))
          }
          testId="studio-refs"
        />
      ) : cloud && values.source === 'pictures' ? (
        <PictureList
          numbered
          pictures={values.pictures}
          upload={pictures}
          max={MAX_PICTURES}
          hint={s('photo.hintPictures', { n: MAX_PICTURES })}
          onRemove={(assetId) =>
            onChange((now) => ({ pictures: now.pictures.filter((entry) => entry.assetId !== assetId) }))
          }
          testId="studio-pictures"
        />
      ) : (
        <FrameSlot
          hideLabel
          label={s('frames.first')}
          hint={s('photo.hintFirst')}
          upload={first}
          value={values.firstFrame}
          onChange={(firstFrame) => onChange({ firstFrame })}
          // A video starts with one picture, so several photos at once can only be people and things to show.
          {...(cloud
            ? {
                onMany: (files: readonly File[]) => {
                  onChange({ source: 'pictures' });
                  pictures.start(files.slice(0, MAX_PICTURES - values.pictures.length));
                },
              }
            : {})}
          cropped={!cloud}
          testId="studio-frame-first"
        />
      )}
    </section>
  );
}

function PictureList({
  pictures,
  numbered = false,
  upload,
  max,
  hint,
  onRemove,
  testId,
}: {
  pictures: readonly FrameRef[];
  /** The text calls the pictures of HappyWan «Image 1», «Image 2». */
  numbered?: boolean;
  upload: SlotUpload;
  max: number;
  hint: string;
  onRemove: (assetId: string) => void;
  testId: string;
}) {
  const { s } = useStudioI18n();
  const labelOf = (picture: FrameRef, index: number) =>
    numbered ? s('cloud.picture', { n: index + 1 }) : (picture.name ?? s('photo.title'));
  return (
    <div className="grid gap-2">
      {pictures.length + upload.checking.length > 0 && (
        <ol className="flex flex-wrap gap-3" data-testid={testId}>
          {pictures.map((picture, index) => (
            <li key={picture.assetId} className="grid justify-items-start gap-1">
              <FrameThumb frame={picture} label={labelOf(picture, index)} cropped={!numbered} />
              <span className="flex items-center gap-1 text-label-md">
                {numbered && labelOf(picture, index)}
                <IconButton
                  icon={X}
                  size="sm"
                  label={
                    numbered
                      ? s('cloud.removePicture', { n: index + 1 })
                      : s('photo.remove', { n: index + 1 })
                  }
                  onClick={() => onRemove(picture.assetId)}
                />
              </span>
            </li>
          ))}
          {upload.checking.map((picture) => (
            <li key={picture.id}>
              <PictureCheck picture={picture} />
            </li>
          ))}
        </ol>
      )}
      {numbered && pictures.length > 0 && (
        <p className="text-caption text-fg-muted">{s('cloud.picturesHint')}</p>
      )}
      {pictures.length >= max ? (
        <p className="text-caption text-fg-muted">{s('photo.full', { n: max })}</p>
      ) : (
        <Dropzone
          label={s(pictures.length > 0 ? 'photo.addMore' : 'photo.add')}
          hint={hint}
          accept={IMAGE_TYPES}
          maxBytes={IMAGE_MAX_BYTES}
          multiple
          busy={upload.checking.length > 0}
          onFiles={(files) => upload.start(files.slice(0, max - pictures.length))}
          onReject={upload.refuse}
          testId={`${testId}-drop`}
        />
      )}
      {upload.error && (
        <span role="alert" className="text-caption text-danger">
          {upload.error}
        </span>
      )}
    </div>
  );
}

/** What else can be done with the photo of a video: how HappyWan uses it, a last frame, and frames made here. */
export function PhotoOptions({
  values,
  onChange,
  cloud,
  uploads,
  lastFrame,
  imageTakes,
  onGenerateFrame,
}: PhotoProps & {
  /** The model takes a last frame. HappyWan always does. */
  lastFrame: boolean;
  /** Finished frames that can be used as a photo. */
  imageTakes: readonly FrameRef[];
  onGenerateFrame: () => void;
}) {
  const { s } = useStudioI18n();
  const frames = !cloud || values.source === 'frames';
  return (
    <section className="grid gap-3" data-testid="studio-photo-options" aria-label={s('photo.title')}>
      {cloud && (
        <RadioCards
          legend={s('cloud.source')}
          value={values.source}
          onChange={(source) =>
            onChange((now) => withSource(now, source === 'pictures' ? 'pictures' : 'frames'))
          }
          className="grid-cols-2"
          options={[
            {
              value: 'frames',
              content: <span className="text-label-md">{s('cloud.source.frames')}</span>,
            },
            {
              value: 'pictures',
              content: <span className="text-label-md">{s('cloud.source.pictures')}</span>,
            },
          ]}
        />
      )}
      {cloud && values.actors.length > 0 && (
        <p className="text-caption text-fg-muted">{s('actors.noFrames')}</p>
      )}
      {frames && (
        <FrameSlot
          label={s(cloud ? 'cloud.lastFrame' : 'frames.last')}
          upload={uploads.slot('last', (frame) => onChange({ lastFrame: frame }))}
          value={values.lastFrame}
          onChange={(frame) => onChange({ lastFrame: frame })}
          imageTakes={imageTakes}
          disabledReason={cloud || lastFrame ? null : s('frames.lastUnsupported')}
          cropped={!cloud}
          testId="studio-frame-last"
        />
      )}
      {!cloud && (
        <p className="text-caption text-fg-muted">
          {s(values.firstFrame ? 'frames.keyQc' : 'frames.t2vHint')}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <FromTakes
          label={s('photo.fromTakes')}
          imageTakes={imageTakes}
          cropped={!cloud}
          onPick={(frame) =>
            onChange((now) => (frames ? { firstFrame: frame } : { pictures: plus(now.pictures, frame) }))
          }
        />
        <Button
          size="sm"
          variant="ghost"
          iconStart={Sparkles}
          label={s('frames.generate')}
          onClick={onGenerateFrame}
        />
      </div>
    </section>
  );
}
