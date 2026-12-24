'use client';

/**
 * The shot panel of the board (spec 4): a side sheet with the tabs Съёмка | Дубли | Детали. «Развернуть» turns it into
 * the full-width three-pane layout of the generator (Composer | Stage | Takes), with the same composer.
 */
import type { GateStatus, Scene, Shot } from '@platform/contracts';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { Tabs } from '@/components/ui/Tabs';
import { Composer, type ComposerApply } from '@/features/video-studio/Composer';
import type { DraftStore } from '@/features/video-studio/draft';
import type { ComposerValues } from '@/features/video-studio/logic';
import { Stage, type StageNext } from '@/features/video-studio/Stage';
import { TakesGrid, useLimitsAfterTakes } from '@/features/video-studio/TakesGrid';
import { isOfOldScript, shotTitle } from './logic';
import { useScreensI18n } from './messages';
import { ShotDetails } from './ShotDetails';
import { ShotWorkspace, useTakes } from './ShotWorkspace';

export type ShotPanelTab = 'shoot' | 'takes' | 'details';

export interface ShotPanelProps {
  shot: Shot;
  scene: Scene | null;
  projectId: string;
  episodeId: string;
  g1: GateStatus | null;
  expanded: boolean;
  onExpand: (expanded: boolean) => void;
  onClose: () => void;
  /** Keeps the form of this shot: the side sheet and the wide layout are two different composers. */
  draft: DraftStore;
  /** The tab that the side sheet opens on. */
  start?: ShotPanelTab;
  /** Where the work goes on once a take of this shot is chosen. */
  next: StageNext;
  /** The script waits, so nothing can be shot: why, and the way to it. */
  lock: ShotLock | null;
}

export interface ShotLock {
  title: string;
  action: StageNext;
}

export function LockBanner({ lock }: { lock: ShotLock }) {
  return (
    <Banner
      variant="warning"
      live={false}
      body={lock.title}
      action={{ variant: 'primary', ...lock.action }}
    />
  );
}

function TakesTab({
  shot,
  next,
  locked,
  onReuse,
}: {
  shot: Shot;
  next: StageNext;
  locked: boolean;
  onReuse: (values: Partial<ComposerValues>) => void;
}) {
  const label = `${shot.sceneNumber}.${shot.shotNumber}`;
  const takes = useTakes({ kind: 'shot', shotId: shot.id, label });
  const [chosen, setChosen] = useState<string | null>(null);
  const finished = takes.filter((take) => take.result !== null);
  const take = finished.find((entry) => entry.job.id === chosen) ?? finished[0] ?? null;
  return (
    <div className="grid gap-4">
      {take && (
        <Stage
          context={{ kind: 'shot', shot }}
          take={take}
          takes={finished}
          next={next}
          locked={locked}
          onReuse={onReuse}
        />
      )}
      <TakesGrid
        source={{ kind: 'shot', shotId: shot.id, label }}
        activeResultId={take?.result?.id ?? null}
        locked={locked}
        isNewestShown={chosen === null}
        onOpen={(opened) => setChosen(opened.job.id)}
        onReuse={onReuse}
      />
    </div>
  );
}

export function ShotPanel({
  shot,
  scene,
  projectId,
  episodeId,
  g1,
  expanded,
  onExpand,
  onClose,
  draft,
  start = 'shoot',
  next,
  lock,
}: ShotPanelProps) {
  const { x } = useScreensI18n();
  const [tab, setTab] = useState<ShotPanelTab>(start);
  useLimitsAfterTakes({ kind: 'shot', shotId: shot.id, label: '' });
  const [apply, setApply] = useState<ComposerApply | undefined>(undefined);
  /** A take is being started or a picture is on its way: only the composer that began it can finish it. */
  const [busy, setBusy] = useState(false);
  const title = shotTitle(x('panel.title', { n: `${shot.sceneNumber}.${shot.shotNumber}` }), shot);
  const cast = scene?.characters ?? [];
  const context = { kind: 'shot' as const, projectId, episodeId, shot, cast };
  // The form stays below it: its text can still be copied into the new scene.
  const oldScript = scene && isOfOldScript(scene) && (
    <Banner variant="warning" live={false} title={x('scene.oldTitle')} body={x('scene.oldBody')} />
  );

  if (expanded) {
    return (
      <section
        className="flex min-h-0 flex-1 flex-col gap-3 [--studio-around:29rem] xl:[--studio-around:26rem]"
        aria-label={title}
        data-testid="board-shot-expanded"
      >
        <header className="flex flex-wrap items-center gap-2">
          <h2 className="min-w-0 truncate type-title-lg" dir="auto">
            {title}
          </h2>
          <span className="ms-auto flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              iconStart={Minimize2}
              label={x('panel.collapse')}
              disabled={busy}
              onClick={() => onExpand(false)}
            />
            <Button size="sm" variant="ghost" label={x('common.close')} onClick={onClose} />
          </span>
        </header>
        {lock ? <LockBanner lock={lock} /> : oldScript}
        <ShotWorkspace context={context} draft={draft} next={next} onBusy={setBusy} locked={lock !== null} />
      </section>
    );
  }

  return (
    <Sheet open onClose={onClose} title={title} variant="side" testId="board-shot-panel">
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            label={x('panel.tabs')}
            value={tab}
            onChange={(id) => setTab(id as ShotPanelTab)}
            items={[
              { id: 'shoot', label: x('panel.tab.shoot') },
              { id: 'takes', label: x('panel.tab.takes') },
              { id: 'details', label: x('panel.tab.details') },
            ]}
          />
          <span className="ms-auto">
            <Button
              size="sm"
              variant="ghost"
              iconStart={Maximize2}
              label={x('panel.expand')}
              disabled={busy}
              onClick={() => onExpand(true)}
              testId="board-shot-expand"
            />
          </span>
        </div>
        {lock ? <LockBanner lock={lock} /> : oldScript}
        {/* Only hidden behind the other tabs: the model, the text and the pictures stay as they are. */}
        <div hidden={tab !== 'shoot'}>
          <Composer
            key={shot.id}
            context={context}
            draft={draft}
            onBusy={setBusy}
            locked={lock !== null}
            // What was just started has to be seen: how far it is, how to stop it, and when it is ready.
            onSubmitted={() => setTab('takes')}
            {...(apply ? { apply } : {})}
          />
        </div>
        {tab === 'takes' && (
          <TakesTab
            shot={shot}
            next={next}
            locked={lock !== null}
            onReuse={(values) => {
              setApply((now) => ({ nonce: (now?.nonce ?? 0) + 1, values }));
              setTab('shoot');
            }}
          />
        )}
        {tab === 'details' && <ShotDetails key={shot.id} shot={shot} scene={scene} g1={g1} />}
      </div>
    </Sheet>
  );
}
