'use client';

/**
 * The parts of the composer that belong to HappyWan (D-045, spec 9.10): pictures, length, quality with its price, frame
 * format, takes and sound. The model has no seed, no negative prompt and no fixed frame counts, so the controls of the local
 * recipe are not shown next to them.
 */
import { HAPPYWAN, RECIPE } from '@platform/contracts/dist/video-studio';
import { ImagePlus, TriangleAlert, X } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Chip } from '@/components/ui/Chip';
import { Switch } from '@/components/ui/Choice';
import { Dropzone } from '@/components/ui/Dropzone';
import { IconButton } from '@/components/ui/IconButton';
import { RadioCards } from '@/components/ui/RadioCards';
import {
  MAX_PICTURES,
  hasCyrillic,
  perSecondAt,
  rateOf,
  usesFrames,
  type HappyWanAspectRatio,
  type HappyWanResolution,
} from './cloud';
import { FrameSlot, FrameThumb } from './FrameSlot';
import type { ComposerValues, FrameRef, ModelView } from './logic';
import { useStudioI18n } from './messages';
import { useNow } from './TakeCard';
import { IMAGE_MAX_BYTES, IMAGE_TYPES, UploadRefused, uploadImage } from './upload';

const QUICK_SECONDS = [3, 5, 10, 15, 30] as const;
const MB = Math.round(IMAGE_MAX_BYTES / 1024 / 1024);

export interface CloudSectionProps {
  values: ComposerValues;
  onChange: (change: Partial<ComposerValues> | ((now: ComposerValues) => Partial<ComposerValues>)) => void;
}

/** A first and a last frame, or reference pictures: the model takes one of the two. */
export function CloudPictures({
  values,
  onChange,
  projectId,
  imageTakes,
  onGenerateFrame,
}: CloudSectionProps & {
  projectId: string;
  imageTakes: readonly FrameRef[];
  onGenerateFrame: () => void;
}) {
  const { s, format } = useStudioI18n();
  return (
    <section className="grid gap-3" data-testid="studio-cloud-pictures">
      <RadioCards
        legend={s('cloud.source')}
        value={values.source}
        onChange={(source) => onChange({ source: source === 'pictures' ? 'pictures' : 'frames' })}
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
      <p className="text-caption text-fg-muted">{s('cloud.sourceHint')}</p>
      {values.source === 'frames' ? (
        <>
          <FrameSlot
            label={s('frames.first')}
            projectId={projectId}
            value={values.firstFrame}
            onChange={(firstFrame) => onChange({ firstFrame })}
            imageTakes={imageTakes}
            onGenerateFrame={onGenerateFrame}
            cropped={false}
            testId="studio-frame-first"
          />
          <FrameSlot
            label={s('cloud.lastFrame')}
            projectId={projectId}
            value={values.lastFrame}
            onChange={(lastFrame) => onChange({ lastFrame })}
            imageTakes={imageTakes}
            cropped={false}
            testId="studio-frame-last"
          />
          {!usesFrames(values) && <p className="text-caption text-fg-muted">{s('cloud.textOnly')}</p>}
        </>
      ) : (
        <ReferencePictures
          values={values}
          onChange={onChange}
          projectId={projectId}
          imageTakes={imageTakes}
          hint={s('cloud.picturesHint', { n: MAX_PICTURES })}
          full={s('cloud.picturesFull', { n: format.number(MAX_PICTURES) })}
        />
      )}
    </section>
  );
}

function ReferencePictures({
  values,
  onChange,
  projectId,
  imageTakes,
  hint,
  full,
}: CloudSectionProps & {
  projectId: string;
  imageTakes: readonly FrameRef[];
  hint: string;
  full: string;
}) {
  const { s } = useStudioI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const { pictures } = values;

  const add = (frame: FrameRef) =>
    onChange((now) => ({
      pictures: now.pictures.some((picture) => picture.assetId === frame.assetId)
        ? now.pictures
        : [...now.pictures, { ...frame, kind: 'STYLE' as const }].slice(0, MAX_PICTURES),
    }));

  const upload = async (files: File[]) => {
    setBusy(true);
    setError(null);
    try {
      // One after another, so the pictures keep the order in which they were chosen: the prompt names them by number.
      for (const file of files.slice(0, MAX_PICTURES - pictures.length)) {
        add(await uploadImage(file, projectId));
      }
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

  return (
    <div className="grid gap-2">
      <p className="text-caption text-fg-muted">{hint}</p>
      {pictures.length > 0 && (
        <ol className="flex flex-wrap gap-3" data-testid="studio-pictures">
          {pictures.map((picture, index) => (
            <li key={picture.assetId} className="grid justify-items-start gap-1">
              <FrameThumb frame={picture} label={s('cloud.picture', { n: index + 1 })} cropped={false} />
              <span className="flex items-center gap-1 text-label-md">
                {s('cloud.picture', { n: index + 1 })}
                <IconButton
                  icon={X}
                  size="sm"
                  label={s('cloud.removePicture', { n: index + 1 })}
                  onClick={() =>
                    onChange((now) => ({
                      pictures: now.pictures.filter(({ assetId }) => assetId !== picture.assetId),
                    }))
                  }
                />
              </span>
            </li>
          ))}
        </ol>
      )}
      {pictures.length >= MAX_PICTURES ? (
        <p className="text-caption text-fg-muted">{full}</p>
      ) : (
        <>
          <Dropzone
            label={s('cloud.addPicture')}
            hint={s('frames.uploadHint', { mb: MB })}
            accept={IMAGE_TYPES}
            maxBytes={IMAGE_MAX_BYTES}
            multiple
            busy={busy}
            onFiles={(files) => void upload(files)}
            onReject={(reason) =>
              setError(reason === 'size' ? s('frames.refusedSize', { mb: MB }) : s('frames.refusedType'))
            }
            testId="studio-pictures-drop"
          />
          <div>
            <Button
              size="sm"
              variant="ghost"
              iconStart={ImagePlus}
              label={s('frames.fromTakes')}
              onClick={() => setPicking((now) => !now)}
            />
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
                    className="rounded-frame focus-visible:outline-2 focus-visible:outline-focus"
                    onClick={() => {
                      add(take);
                      setPicking(false);
                    }}
                  >
                    <FrameThumb frame={take} label={take.name ?? s('frames.pickTake')} cropped={false} />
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

/** Which languages the seller documents, and a hint when the prompt is written in another alphabet. */
export function CloudPromptNote({ prompt }: { prompt: string }) {
  const { s } = useStudioI18n();
  return (
    <div className="grid gap-1.5" data-testid="studio-cloud-prompt-note">
      <p className="text-caption text-fg-muted">{s('cloud.promptLanguage')}</p>
      {hasCyrillic(prompt) && (
        <p
          role="note"
          className="flex items-start gap-1.5 rounded-card bg-warning-subtle px-2.5 py-1.5 text-label-md text-warning"
          data-testid="studio-cloud-cyrillic"
        >
          <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
          {s('cloud.promptCyrillic')}
        </p>
      )}
      <p className="text-caption text-fg-muted">{s('cloud.noNegative')}</p>
    </div>
  );
}

export function CloudParams({ values, onChange, model }: CloudSectionProps & { model: ModelView }) {
  const { s, format } = useStudioI18n();
  const now = useNow(true, 60_000);
  const { min, max } = HAPPYWAN.durationSec;
  const length = s('cloud.secondsValue', { n: values.seconds });
  const setSeconds = (seconds: number) => onChange({ seconds });
  return (
    <>
      <div className="grid gap-2" role="group" aria-label={s('cloud.seconds')}>
        <div className="flex items-baseline justify-between gap-3">
          <span className="type-title-md">{s('cloud.seconds')}</span>
          <span className="type-title-sm tabular-nums" aria-hidden data-testid="studio-seconds-value">
            {length}
          </span>
        </div>
        <input
          type="range"
          min={min}
          max={max}
          step={1}
          value={values.seconds}
          onChange={(event) => setSeconds(Number(event.target.value))}
          aria-label={s('cloud.seconds')}
          aria-valuetext={length}
          className="h-11 w-full cursor-pointer accent-accent"
          data-testid="studio-seconds"
        />
        <div className="flex flex-wrap gap-2">
          {[min, ...QUICK_SECONDS, max].map((seconds) => (
            <Chip
              key={seconds}
              label={s('cloud.secondsShort', { n: seconds })}
              selected={values.seconds === seconds}
              onClick={() => setSeconds(seconds)}
            />
          ))}
        </div>
      </div>

      <RadioCards
        legend={s('cloud.resolution')}
        value={values.resolution}
        onChange={(resolution) => onChange({ resolution: resolution as HappyWanResolution })}
        className="grid-cols-3"
        options={HAPPYWAN.resolutions.map((resolution) => {
          const rate = rateOf(model.pricing, resolution);
          const price = rate && perSecondAt(rate, now);
          return {
            value: resolution,
            testId: `studio-resolution-${resolution}`,
            content: (
              <span className="grid gap-0.5">
                <span className="text-label-md">{resolution}</span>
                {price !== null && (
                  <span className="text-caption text-fg-muted tabular-nums">
                    {s('cloud.perSecond', { price: format.usd(price) })}
                  </span>
                )}
              </span>
            ),
          };
        })}
      />

      {usesFrames(values) ? (
        <p className="text-caption text-fg-muted" data-testid="studio-ratio-from-frame">
          {s('cloud.ratioFromFrame')}
        </p>
      ) : (
        <RadioCards
          legend={s('cloud.ratio')}
          value={values.ratio}
          onChange={(ratio) => onChange({ ratio: ratio as HappyWanAspectRatio })}
          className="grid-cols-4"
          options={HAPPYWAN.aspectRatios.map((ratio) => ({
            value: ratio,
            content: <span className="text-label-md tabular-nums">{ratio}</span>,
          }))}
        />
      )}

      <Switch
        checked={values.sound}
        onChange={(sound) => onChange({ sound })}
        label={s('cloud.sound')}
        description={s('cloud.soundHelp')}
        testId="studio-sound"
      />

      <div className="grid gap-2">
        <RadioCards
          legend={s('params.takes')}
          value={String(values.takes)}
          onChange={(takes) => onChange({ takes: Number(takes) })}
          className="grid-cols-4"
          options={Array.from({ length: RECIPE.maxTakes }, (_, index) => ({
            value: String(index + 1),
            content: <span className="text-label-md tabular-nums">{format.number(index + 1)}</span>,
          }))}
        />
        <p className="text-caption text-fg-muted">
          {s('cloud.takesHint')} {s('cloud.noSeed')}
        </p>
      </div>
    </>
  );
}
