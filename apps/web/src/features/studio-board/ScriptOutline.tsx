'use client';

/** What was found in a script: its scenes with their shots, each prompt behind a press, and the places to look at. */
import type { ScriptRemark, ScriptScenePlan, ScriptShot } from '@platform/contracts/dist/script-text';
import { ChevronDown } from 'lucide-react';
import { clsx } from 'clsx';
import { useId, useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { useScreensI18n } from './messages';

/** «5 сцен · 16 шотов · 80 с» */
export function useFoundText(): (scenes: readonly ScriptScenePlan[]) => string {
  const { x } = useScreensI18n();
  return (scenes) => {
    const shots = scenes.flatMap((scene) => scene.shots);
    const ms = shots.reduce((sum, { durationMs }) => sum + durationMs, 0);
    return x('import.found', { scenes: scenes.length, shots: shots.length, sec: Math.round(ms / 1000) });
  };
}

function ShotLine({ shot }: { shot: ScriptShot }) {
  const { x, format } = useOutline();
  const [open, setOpen] = useState(false);
  const id = useId();
  const words = {
    label: shot.label,
    sec: format(shot.durationMs / 1000),
    title: shot.title || shot.description.split('\n', 1)[0]!,
  };
  const text = x(words.title ? 'outline.shot' : 'outline.shotShort', words);
  if (!shot.prompt)
    return (
      <li className="flex min-h-9 items-center px-2 text-body-sm">
        <span className="min-w-0 truncate" dir="auto">
          {text}
        </span>
        <span className="ms-2 shrink-0 text-caption text-warning">{x('outline.noPrompt')}</span>
      </li>
    );
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="hit-area flex min-h-9 w-full items-center gap-2 rounded-control px-2 text-start text-body-sm hover:bg-hover focus-visible:outline-2 focus-visible:outline-focus"
      >
        <span className="min-w-0 flex-1 truncate" dir="auto">
          {text}
        </span>
        <ChevronDown
          size={16}
          aria-hidden
          className={clsx('shrink-0 text-fg-subtle', open && 'rotate-180')}
        />
      </button>
      <p
        id={id}
        hidden={!open}
        dir="auto"
        className="mx-2 mb-2 rounded-control bg-surface-2 p-3 text-caption whitespace-pre-wrap text-fg-muted"
      >
        {shot.prompt}
      </p>
    </li>
  );
}

function useOutline() {
  const { x, locale } = useScreensI18n();
  const number = new Intl.NumberFormat(locale.code, { maximumFractionDigits: 1 });
  return { x, format: (value: number) => number.format(value) };
}

/** Scrolls in its own box, so a long script does not push the rest of the screen away. */
export function ScriptOutline({ scenes }: { scenes: readonly ScriptScenePlan[] }) {
  const { x } = useOutline();
  return (
    <div
      role="region"
      aria-label={x('outline.label')}
      // A box that scrolls has to be reachable with the keyboard.
      tabIndex={0}
      className="grid max-h-72 grid-cols-[minmax(0,1fr)] content-start gap-3 overflow-y-auto rounded-card border border-line-subtle p-2 text-start focus-visible:outline-2 focus-visible:outline-focus"
      data-testid="script-outline"
    >
      {scenes.map((scene) => (
        <section key={scene.sceneNumber} className="grid grid-cols-[minmax(0,1fr)] gap-0.5">
          <h3 className="px-2 text-label-md text-fg-muted" dir="auto">
            {scene.sceneNumber}. {scene.heading}
            {scene.shots.length === 0 && ` · ${x('outline.noShots')}`}
          </h3>
          {scene.shots.length > 0 && (
            <ul>
              {scene.shots.map((shot, index) => (
                <ShotLine key={index} shot={shot} />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}

const SHOWN = 5;

/** `scriptRemarks` in words. A warning, never a stop: the text can be right as it is. */
export function ScriptRemarks({ remarks }: { remarks: readonly ScriptRemark[] }) {
  const { x } = useScreensI18n();
  if (remarks.length === 0) return null;
  return (
    <Banner
      variant="warning"
      title={x('remark.title')}
      body={
        <ul className="grid gap-0.5" data-testid="script-remarks">
          {remarks.slice(0, SHOWN).map(({ kind, what }, index) => (
            <li key={index}>{x(`remark.${kind}`, { what })}</li>
          ))}
          {remarks.length > SHOWN && <li>{x('remark.more', { n: remarks.length - SHOWN })}</li>}
        </ul>
      }
    />
  );
}
