'use client';

/**
 * The shot panel of the board (spec 4): a side sheet with the tabs Съёмка | Дубли | Детали. «Развернуть» turns it into
 * the full-width three-pane layout of the generator (Composer | Stage | Takes), with the same composer.
 */
import type { GateStatus, Scene, Shot } from '@platform/contracts';
import { Maximize2, Minimize2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Sheet } from '@/components/ui/Sheet';
import { Tabs } from '@/components/ui/Tabs';
import { Composer, type ComposerApply } from '@/features/video-studio/Composer';
import type { DraftStore } from '@/features/video-studio/draft';
import type { ComposerValues } from '@/features/video-studio/logic';
import { Stage } from '@/features/video-studio/Stage';
import { TakesGrid, useLimitsAfterTakes } from '@/features/video-studio/TakesGrid';
import { useScreensI18n } from './messages';
import { ShotDetails } from './ShotDetails';
import { ShotWorkspace, useTakes } from './ShotWorkspace';

type Tab = 'shoot' | 'takes' | 'details';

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
}

function TakesTab({ shot, onReuse }: { shot: Shot; onReuse: (values: Partial<ComposerValues>) => void }) {
  const label = `${shot.sceneNumber}.${shot.shotNumber}`;
  const takes = useTakes({ kind: 'shot', shotId: shot.id, label });
  const [chosen, setChosen] = useState<string | null>(null);
  const finished = takes.filter((take) => take.result !== null);
  const take = finished.find((entry) => entry.job.id === chosen) ?? finished[0] ?? null;
  return (
    <div className="grid gap-4">
      {take && <Stage context={{ kind: 'shot', shot }} take={take} takes={finished} onReuse={onReuse} />}
      <TakesGrid
        source={{ kind: 'shot', shotId: shot.id, label }}
        activeResultId={take?.result?.id ?? null}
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
}: ShotPanelProps) {
  const { x } = useScreensI18n();
  const [tab, setTab] = useState<Tab>('shoot');
  useLimitsAfterTakes({ kind: 'shot', shotId: shot.id, label: '' });
  const [apply, setApply] = useState<ComposerApply | undefined>(undefined);
  /** A take is being started or a picture is on its way: only the composer that began it can finish it. */
  const [busy, setBusy] = useState(false);
  const number = `${shot.sceneNumber}.${shot.shotNumber}`;
  const cast = scene?.characters ?? [];
  const context = { kind: 'shot' as const, projectId, episodeId, shot, cast };

  if (expanded) {
    return (
      <section
        className="flex min-h-0 flex-1 flex-col gap-3 [--studio-around:29rem] xl:[--studio-around:26rem]"
        aria-label={x('panel.title', { n: number })}
        data-testid="board-shot-expanded"
      >
        <header className="flex flex-wrap items-center gap-2">
          <h2 className="type-title-lg">{x('panel.title', { n: number })}</h2>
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
        <ShotWorkspace context={context} draft={draft} onBusy={setBusy} />
      </section>
    );
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={x('panel.title', { n: number })}
      variant="side"
      testId="board-shot-panel"
    >
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Tabs
            label={x('panel.tabs')}
            value={tab}
            onChange={(id) => setTab(id as Tab)}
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
        {/* Only hidden behind the other tabs: the model, the text and the pictures stay as they are. */}
        <div hidden={tab !== 'shoot'}>
          <Composer
            key={shot.id}
            context={context}
            draft={draft}
            onBusy={setBusy}
            {...(apply ? { apply } : {})}
          />
        </div>
        {tab === 'takes' && (
          <TakesTab
            shot={shot}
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
