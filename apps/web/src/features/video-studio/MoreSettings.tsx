'use client';

/**
 * «Ещё настройки» of the clip form: everything a first clip does not need, behind one press that is remembered on this
 * computer. What belongs to the free model is shown only while a free model makes the take.
 */
import {
  PRESETS,
  PRESET_GROUPS,
  PROMPT_SUFFIX,
  RECIPE,
  activePresets,
  type PresetGroup,
  type StudioMode,
} from '@platform/contracts/dist/video-studio';
import { ChevronDown, Lock, LockOpen } from 'lucide-react';
import { clsx } from 'clsx';
import { useId, type ReactNode } from 'react';
import { Chip } from '@/components/ui/Chip';
import { Switch } from '@/components/ui/Choice';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Tabs } from '@/components/ui/Tabs';
import { ChoiceChips } from './ChoiceChips';
import type { ClipHow } from './clipPlan';
import { actorPartOf } from './cloud';
import { CloudParams, type ComposerChange } from './CloudSections';
import { FrameThumb } from './FrameSlot';
import { GpuChip } from './GpuChip';
import { LintHints, type LintHint } from './LintHints';
import type { ComposerValues, FrameRef } from './logic';
import { useStudioI18n, type StudioKey } from './messages';
import { PhotoOptions } from './PhotoArea';
import type { PictureUploads } from './pictureUploads';
import { useRememberedOpen } from './remembered';
import { SentText, type SentTextProps } from './SentText';

const GROUP_KEY: Record<PresetGroup, StudioKey> = {
  camera: 'presets.group.camera',
  light: 'presets.group.light',
  lens: 'presets.group.lens',
  physics: 'presets.group.physics',
};

const HOWS: readonly ClipHow[] = ['shots', 'story', 'single'];

/** A part of a form behind one press. `name` is what this computer remembers it by. */
export function Disclosure({
  name,
  label,
  summary,
  testId,
  children,
}: {
  name: string;
  label: string;
  /** What a closed part would otherwise hide: settings that differ from the usual ones. */
  summary?: string;
  testId?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useRememberedOpen(name);
  const id = useId();
  return (
    <div className="border-t border-line-subtle">
      <button
        type="button"
        className="flex min-h-11 w-full items-center gap-2 rounded-control text-start text-label-lg hover:text-fg-muted"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        data-testid={testId}
      >
        <span className="shrink-0">{label}</span>
        <span className="min-w-0 flex-1 truncate text-caption text-fg-muted">{!open && summary}</span>
        <ChevronDown size={18} aria-hidden className={clsx('shrink-0', open && 'rotate-180')} />
      </button>
      <div id={id} hidden={!open} className="pt-2 pb-1">
        {open && <div className="grid gap-6">{children}</div>}
      </div>
    </div>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="grid gap-3">
      <h3 id={id} className="type-title-sm">
        {title}
      </h3>
      {children}
    </section>
  );
}

export interface CastMember {
  characterId: string;
  characterName: string;
  identityVersionId: string | null;
}

export interface MoreSettingsProps {
  /** With the number of takes of this moment. */
  values: ComposerValues & { takes: number };
  /** The line that names the model and changes it. */
  model: ReactNode;
  onChange: ComposerChange;
  onMode: (mode: StudioMode) => void;
  /** Which kind of model makes the take. Null while nobody knows it. */
  kind: 'cloud' | 'recipe' | null;
  /** The model takes a last frame. */
  lastFrame: boolean;
  uploads: PictureUploads;
  imageTakes: readonly FrameRef[];
  /** People of the scene, whose look has to be locked (G2). */
  cast: readonly CastMember[];
  /** Hints for the text that the form itself does not show: it shows one at a time. */
  hints: readonly LintHint[];
  onPreset: (id: string) => void;
  /** How a text with several moments is filmed. Null: there is nothing to choose. */
  how: ClipHow | null;
  onHow: (how: ClipHow) => void;
  /** The text for HappyWan, and what the studio changed in his. */
  sent: SentTextProps;
  /** What stays of the limits after this take, already formatted. */
  left: { day: string; month: string } | null;
}

export function MoreSettings({
  values,
  model,
  onChange,
  onMode,
  kind,
  lastFrame,
  uploads,
  imageTakes,
  cast,
  hints,
  onPreset,
  how,
  onHow,
  sent,
  left,
}: MoreSettingsProps) {
  const { s, sKey, format } = useStudioI18n();
  const active = activePresets(values.prompt);
  const image = values.mode === 'IMAGE';
  return (
    <>
      <Tabs
        variant="segmented"
        label={s('composer.mode')}
        value={values.mode}
        onChange={(mode) => onMode(mode === 'IMAGE' ? 'IMAGE' : 'VIDEO')}
        items={[
          { id: 'VIDEO', label: s('composer.mode.video') },
          { id: 'IMAGE', label: s('composer.mode.image') },
        ]}
      />
      {model}

      {hints.length > 0 && (
        <Part title={s('prompt.lintTitle')}>
          <LintHints hints={hints} onFix={onPreset} testId="studio-lint-more" />
        </Part>
      )}

      {how !== null && (
        <ChoiceChips
          legend={s('onePrompt.how')}
          value={how}
          onChange={(value) => onHow(HOWS.find((one) => one === value) ?? how)}
          options={HOWS.map((value) => ({
            value,
            label: s(`onePrompt.how.${value}`),
            testId: `studio-how-${value}`,
          }))}
        />
      )}

      {kind === 'cloud' && <SentWithActors values={values} />}
      {kind === 'cloud' && sent.sent !== values.prompt.trim() && <SentText {...sent} />}

      {!image && kind !== null && (
        <PhotoOptions
          values={values}
          onChange={onChange}
          cloud={kind === 'cloud'}
          lastFrame={lastFrame}
          uploads={uploads}
          imageTakes={imageTakes}
          onGenerateFrame={() => onMode('IMAGE')}
        />
      )}

      {kind === 'cloud' && (
        <CloudParams values={values} onChange={onChange} hasLength={how === null || how === 'single'} />
      )}
      {kind !== null && (
        <div className="grid gap-2">
          <ChoiceChips
            legend={s(image ? 'params.keys' : 'params.takes')}
            value={String(values.takes)}
            onChange={(takes) => onChange({ takes: Number(takes) })}
            options={Array.from({ length: RECIPE.maxTakes }, (_, index) => ({
              value: String(index + 1),
              label: format.number(index + 1),
            }))}
          />
          {kind === 'cloud' && <p className="text-caption text-fg-muted">{s('cloud.takesHint')}</p>}
          {left && (
            <p className="text-caption text-fg-muted" data-testid="studio-limit-left">
              {s('cloud.left', left)}
            </p>
          )}
        </div>
      )}

      <Part title={s('presets.title')}>
        {PRESET_GROUPS.map((group) => (
          <div key={group} role="group" aria-label={s(GROUP_KEY[group])} className="grid gap-1.5">
            <span className="text-caption text-fg-muted">
              {s(GROUP_KEY[group])}
              {active[group] === 'custom' ? ` · ${s('presets.custom')}` : ''}
            </span>
            <div className="flex flex-wrap gap-2">
              {PRESETS.filter((preset) => preset.group === group).map((preset) => (
                <Chip
                  key={preset.id}
                  label={sKey(preset.labelKey)}
                  selected={active[group] === preset.id}
                  onClick={() => onPreset(preset.id)}
                />
              ))}
            </div>
          </div>
        ))}
        {active.physics === 'physics.talking' && kind === 'recipe' && (
          <p className="text-caption text-fg-muted">{s('presets.physics.talkingHint')}</p>
        )}
      </Part>

      <Part title={s('prompt.about')}>
        <p className="text-caption text-fg-muted">{s('prompt.negativeHidden')}</p>
        {/* The seller documents English and Chinese only. No reason to stop: a take can start with Russian words. */}
        {kind === 'cloud' && <p className="text-caption text-fg-muted">{s('cloud.promptCyrillic')}</p>}
        {kind === 'recipe' && (
          <Switch
            checked={values.filmWords}
            onChange={(filmWords) => onChange({ filmWords })}
            label={s('prompt.filmWords')}
            description={PROMPT_SUFFIX}
            testId="studio-film-words"
          />
        )}
      </Part>

      {cast.length > 0 && <Cast members={cast} />}

      {kind === 'recipe' && (
        <Part title={s('params.advanced')}>
          <div>
            <GpuChip />
          </div>
          <FormField label={s('params.seed')} helper={s('params.seedHint')}>
            <Input
              type="number"
              value={values.seed}
              onChange={(seed) => onChange({ seed: seed.replace(/[^0-9]/g, '') })}
            />
          </FormField>
          <p className="text-caption text-fg-muted">
            {s('params.recipe', {
              steps: RECIPE.steps,
              cfg: RECIPE.cfg,
              shift: RECIPE.shift,
              few: format.number(RECIPE.loraFew, { minimumFractionDigits: 1 }),
              loraCfg: format.number(RECIPE.loraCfg, { minimumFractionDigits: 1 }),
            })}
          </p>
        </Part>
      )}
      <p className="text-caption text-fg-subtle max-md:hidden">{s('generate.shortcut')}</p>
    </>
  );
}

/** The photos of the chosen actors, with the numbers that the lines in front of the text use. */
function SentWithActors({ values }: { values: ComposerValues }) {
  const { s } = useStudioI18n();
  const { references } = actorPartOf(values);
  if (references.length === 0) return null;
  return (
    <Part title={s('actors.sent')}>
      <ol className="flex flex-wrap gap-3" data-testid="studio-actors-sent">
        {references.map((picture, index) => {
          const label = s('cloud.picture', { n: values.pictures.length + index + 1 });
          return (
            <li key={picture.assetId} className="grid w-28 gap-1 text-caption text-fg-muted">
              <FrameThumb frame={picture} label={`${label} · ${picture.name}`} cropped={false} />
              <span className="truncate">
                {label} · <bdi>{picture.name}</bdi>
              </span>
            </li>
          );
        })}
      </ol>
    </Part>
  );
}

function Cast({ members }: { members: readonly CastMember[] }) {
  const { s } = useStudioI18n();
  return (
    <Part title={s('cast.title')}>
      <ul className="flex flex-wrap gap-2" data-testid="studio-cast">
        {members.map((member) => {
          const locked = member.identityVersionId !== null;
          return (
            <li
              key={member.characterId}
              className={clsx(
                'inline-flex min-h-8 items-center gap-1.5 rounded-chip border px-3 text-label-md',
                locked ? 'border-line bg-surface-1' : 'border-danger bg-danger-subtle text-danger',
              )}
              data-locked={locked}
            >
              {locked ? <Lock size={14} aria-label={s('cast.locked')} /> : <LockOpen size={14} aria-hidden />}
              <bdi>{member.characterName}</bdi>
              {!locked && <span>· {s('cast.unlocked')}</span>}
            </li>
          );
        })}
      </ul>
    </Part>
  );
}
