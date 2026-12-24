'use client';

/**
 * The parts of the clip form that belong to HappyWan (D-045, spec 9.10): length and quality as small chips, the rest of its
 * settings under «Ещё настройки». The model has no seed, no negative prompt and no fixed frame counts, so the controls of the
 * local recipe are not shown next to them.
 */
import { HAPPYWAN } from '@platform/contracts/dist/video-studio';
import { useId } from 'react';
import { Switch } from '@/components/ui/Choice';
import { ChoiceChips } from './ChoiceChips';
import { usesFrames, type HappyWanAspectRatio, type HappyWanResolution } from './cloud';
import type { ComposerValues } from './logic';
import { useStudioI18n } from './messages';

const QUICK_SECONDS: readonly number[] = [3, 5, 10, 15, 30];

export type ComposerChange = (
  change: Partial<ComposerValues> | ((now: ComposerValues) => Partial<ComposerValues>),
) => void;

export interface CloudSectionProps {
  values: ComposerValues;
  onChange: ComposerChange;
}

/** `hasLength`: he chooses the length. Without it the sum of the cards is the length. */
export type LengthProps = CloudSectionProps & { hasLength: boolean };

/** Length and quality. The price of them stands on the button. */
export function CloudChips({ values, onChange, hasLength }: LengthProps) {
  const { s } = useStudioI18n();
  // A length that was set by the second keeps its own chip, so the row always shows what will be shot.
  const seconds = [...new Set([...QUICK_SECONDS, values.seconds])].sort((a, b) => a - b);
  return (
    <>
      {hasLength && (
        <ChoiceChips
          legend={s('cloud.seconds')}
          value={String(values.seconds)}
          onChange={(value) => onChange({ seconds: Number(value) })}
          options={seconds.map((n) => ({
            value: String(n),
            label: s('cloud.secondsShort', { n }),
            testId: `studio-seconds-${n}`,
          }))}
        />
      )}
      <ChoiceChips
        legend={s('cloud.resolution')}
        value={values.resolution}
        onChange={(resolution) => onChange({ resolution: resolution as HappyWanResolution })}
        options={HAPPYWAN.resolutions.map((resolution) => ({
          value: resolution,
          label: s(`cloud.resolution.${resolution}`),
          testId: `studio-resolution-${resolution}`,
        }))}
      />
    </>
  );
}

/** The seller documents English and Chinese only. Good to know, and no reason to stop: a take can start with Russian words. */
export function CyrillicNote() {
  const { s } = useStudioI18n();
  return (
    <p role="note" className="text-caption text-fg-muted" data-testid="studio-cloud-cyrillic">
      {s('cloud.promptCyrillic')}
    </p>
  );
}

/** Length by the second, format and sound. */
export function CloudParams({ values, onChange, hasLength }: LengthProps) {
  const { s } = useStudioI18n();
  const id = useId();
  const { min, max } = HAPPYWAN.durationSec;
  const length = s('cloud.secondsValue', { n: values.seconds });
  return (
    <>
      {hasLength && (
        <div className="grid gap-1">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor={id} className="type-title-sm">
              {s('cloud.secondsExact')}
            </label>
            <span className="text-label-md tabular-nums" aria-hidden data-testid="studio-seconds-value">
              {length}
            </span>
          </div>
          <input
            id={id}
            type="range"
            min={min}
            max={max}
            step={1}
            value={values.seconds}
            onChange={(event) => onChange({ seconds: Number(event.target.value) })}
            aria-valuetext={length}
            className="h-11 w-full cursor-pointer accent-accent"
            data-testid="studio-seconds"
          />
        </div>
      )}

      {usesFrames(values) ? (
        <p className="text-caption text-fg-muted" data-testid="studio-ratio-from-frame">
          {s('cloud.ratioFromFrame')}
        </p>
      ) : (
        <ChoiceChips
          legend={s('cloud.ratio')}
          value={values.ratio}
          onChange={(ratio) => onChange({ ratio: ratio as HappyWanAspectRatio })}
          options={HAPPYWAN.aspectRatios.map((ratio) => ({ value: ratio, label: ratio }))}
        />
      )}

      <Switch
        checked={values.sound}
        onChange={(sound) => onChange({ sound })}
        label={s('cloud.sound')}
        description={s('cloud.soundHelp')}
        testId="studio-sound"
      />
    </>
  );
}
