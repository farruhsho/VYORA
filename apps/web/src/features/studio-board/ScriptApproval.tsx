'use client';

/**
 * The first step of a board (docs/design/SIMPLE_UI.md, «Board»): one card «Проверьте сценарий» with one button. A press
 * approves the script at gate G1, by the person who presses, and then makes its scenes and shots. The two are separate
 * requests, so after a broken connection the same button goes on where it stopped. The yellow button «Создать шоты из
 * сценария» of the board does the second half alone (`fill`). Nothing is generated and nothing costs money.
 */
import type { SceneSummary, Script, ScriptVersion } from '@platform/contracts';
import { ApiError, newIdempotencyKey } from '@platform/contracts/dist/client';
import {
  boardOfScript,
  isPromptByRule,
  textFromScreenplay,
  withoutShotsByRule,
} from '@platform/contracts/dist/script-text';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { api } from '@/features/video-studio/api';
import { describeError, isTransient } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { boardKeys } from './hooks';
import { approvedScript, isOfOldScript, scriptBoardPlan, withRemoved } from './logic';
import { useScreensI18n, type ScreensKey } from './messages';
import { ScriptOutline, useFoundText } from './ScriptOutline';
import { SelfApprovalHelp } from './SelfApprovalHelp';
import { useScriptRun, type ScriptRun } from './useScriptRun';

/**
 * What the card asks for. `check`: the newest words wait for approval. `finish` and `write`: they do not, with or without
 * words in the draft. `changed`: there are newer words than the approved ones, so nobody is led to pay for the old ones.
 * Null: the approved script is the newest. Words saved after «Готово, на проверку» count too: nobody approves the older ones.
 */
export function approvalNeed(script: Script | undefined): 'check' | 'finish' | 'changed' | 'write' | null {
  if (!script) return null;
  const { current, draft, approvedVersion } = script;
  const isNewest = current !== null && (!draft || wordsOf(draft.content) === wordsOf(current.content));
  if (isNewest && current.status === 'IN_REVIEW') return 'check';
  if (approvedVersion === null) return draft || current ? 'finish' : 'write';
  return isNewest && approvedScript(script) ? null : 'changed';
}

const wordsOf = (content: ScriptVersion['content']): string =>
  textFromScreenplay(withoutShotsByRule(content), 'ru');

/** Why nobody can shoot now, in the words of the card, and what helps: the check on the board, or the text of the script. */
export function lockOf(script: Script | undefined): { title: ScreensKey; way: 'check' | 'text' } | null {
  const need = approvalNeed(script);
  if (need === null) return null;
  const way = need === 'check' ? 'check' : 'text';
  if (script?.approvedVersion !== null) return { title: 'approval.edited', way };
  return { title: need === 'check' ? 'approval.title' : 'approval.write', way };
}

export interface ScriptApprovalState {
  /** Null: nothing to ask, and nothing went wrong. */
  need: ReturnType<typeof approvalNeed> | 'continue';
  version: ScriptVersion | null;
  busy: boolean;
  /** It is not known yet which settings the shots start with. */
  waiting: boolean;
  error: unknown;
  run: ScriptRun;
  /** Numbers of the shots of the last run whose words the platform refused. */
  refused: readonly string[];
  /** Approves the version of the card and makes its board. */
  press: () => void;
  /** Makes what the board lacks of the script that is approved already. */
  fill: () => void;
  /** The same with what a person removed from the board. */
  bringBack: () => void;
  /** Takes the last message away. */
  dismiss: () => void;
}

export function useScriptApproval({
  episodeId,
  script,
  cloud,
  waiting,
}: {
  episodeId: string;
  script: Script | undefined;
  /** HappyWan is offered, so the shots start with its settings. */
  cloud: boolean;
  /** The list of models is on its way, so `cloud` is not known. */
  waiting: boolean;
}): ScriptApprovalState {
  const { x } = useScreensI18n();
  const { can } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const run = useScriptRun(episodeId, cloud);
  const running = useRef(false);
  /** One key per version: after a lost answer the same decision is not taken twice. */
  const key = useRef<{ versionId: string; key: string } | null>(null);
  /** The version of the last press. The card keeps it until the board of that version is made. */
  const [pressed, setPressed] = useState<ScriptVersion | null>(null);
  /** The last press also brings back what a person removed, and so does «Продолжить» after it. */
  const bringsBack = useRef(false);
  const [approvedId, setApprovedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [refused, setRefused] = useState<readonly string[]>([]);

  const current = script?.current ?? null;
  const approved = approvedScript(script);
  const isPressedApproved = pressed !== null && pressed.id === approvedId;
  const isOpen =
    pressed !== null &&
    (busy || run.error !== null || refused.length > 0 || (error !== null && isPressedApproved));
  const version = isOpen ? pressed : current;
  let need: ScriptApprovalState['need'] = approvalNeed(script);
  if (isOpen) need = isPressedApproved ? 'continue' : 'check';
  // Approved a moment ago: the fresh script is on its way.
  else if (need === 'check' && current?.id === approvedId) need = null;

  const clear = () => {
    run.clear();
    setError(null);
    setRefused([]);
  };

  const fillBoard = async (target: ScriptVersion) => {
    // What is on the board now, not what was there when the page was opened. With the approval the server also takes over
    // which shots a person had removed before.
    const [{ current: fresh }, scenes, shots] = await Promise.all([
      client.fetchQuery({
        queryKey: boardKeys.script(episodeId),
        queryFn: ({ signal }) => api.studio.getScript({ params: { episodeId } }, { signal }),
        staleTime: 0,
      }),
      client.fetchQuery({
        queryKey: boardKeys.scenes(episodeId),
        queryFn: ({ signal }) => api.studio.listScenes({ params: { episodeId } }, { signal }),
        staleTime: 0,
      }),
      client.fetchQuery({
        queryKey: boardKeys.shots(episodeId),
        queryFn: ({ signal }) => api.studio.listShots({ params: { episodeId }, query: {} }, { signal }),
        staleTime: 0,
      }),
    ]);
    const version = fresh?.id === target.id ? fresh : target;
    const steps = scriptBoardPlan(
      bringsBack.current ? withRemoved(version) : version,
      scenes.items,
      shots.items,
    );
    if (steps.length === 0) {
      toast.show({ variant: 'success', message: x('script.approved') });
      return;
    }
    const result = await run.start(steps);
    setRefused(result.refused);
    if (result.ok) toast.show({ variant: 'success', message: x('scene.scriptDone', { n: result.made }) });
  };

  const work = async (target: ScriptVersion | null, isApproved: boolean, isBack = false) => {
    if (!target || waiting || running.current) return;
    running.current = true;
    bringsBack.current = isBack;
    setBusy(true);
    setPressed(target);
    if (isApproved) setApprovedId(target.id);
    clear();
    try {
      if (!isApproved) {
        if (key.current?.versionId !== target.id)
          key.current = { versionId: target.id, key: newIdempotencyKey() };
        await api.studio.decideGate({
          body: {
            gate: 'G1_SCRIPT',
            artifactId: target.id,
            artifactVersion: target.version,
            decision: 'APPROVED',
          },
          idempotencyKey: key.current.key,
        });
        setApprovedId(target.id);
      }
      if (can('studio.project.edit')) await fillBoard(target);
      else toast.show({ variant: 'success', message: x('script.approved') });
    } catch (caught) {
      // A refusal is an answer: the next press asks anew. Only a lost answer is asked for again with its key.
      if (!isTransient(caught)) key.current = null;
      setError(caught);
    } finally {
      void client.invalidateQueries({ queryKey: boardKeys.all });
      running.current = false;
      setBusy(false);
    }
  };

  return {
    need,
    version,
    busy,
    waiting,
    error,
    run,
    refused,
    press: () => void work(version, version?.id === approvedId, isOpen && bringsBack.current),
    fill: () => void work(approved, true),
    bringBack: () => void work(approved, true, true),
    dismiss: clear,
  };
}

const isChanged = (caught: unknown): boolean =>
  caught instanceof ApiError && (caught.code === 'VERSION_CONFLICT' || caught.code === 'APPROVAL_VOID');

/** How far the board of a script is, and what went wrong. */
function RunState({ run, refused }: { run: ScriptRun; refused: readonly string[] }) {
  const { x } = useScreensI18n();
  return (
    <>
      {run.busy && run.total > 0 && (
        <p className="text-body-sm text-fg-muted" role="status">
          {x('scene.scriptProgress', { done: run.done, total: run.total })}
        </p>
      )}
      {!run.busy && run.error && (
        <Banner variant="danger" title={x('scene.scriptStopped')} body={run.error} />
      )}
      {!run.busy && refused.length > 0 && (
        <Banner
          variant="warning"
          title={x('scene.scriptRefusedTitle', { list: refused.join(', '), n: refused.length })}
          body={x('scene.scriptRefusedBody')}
        />
      )}
    </>
  );
}

export function ScriptApprovalCard({
  approval,
  scenes,
  onOpenScript,
}: {
  approval: ScriptApprovalState;
  scenes: readonly SceneSummary[];
  onOpenScript: () => void;
}) {
  const { x, t } = useScreensI18n();
  const { can } = useSession();
  const found = useFoundText();
  const { need, version, busy, error, run, refused } = approval;
  const board = useMemo(() => (version ? boardOfScript(version.content).scenes : []), [version]);
  if (need === null) return null;

  const mayDecide = can('studio.gate.decide');
  const mayEdit = can('studio.project.edit');
  const isSelf = error instanceof ApiError && error.code === 'SELF_APPROVAL_FORBIDDEN';
  const isNew = scenes.some(({ scriptVersionId }) => scriptVersionId !== version?.id);

  const TITLE: Record<typeof need, ScreensKey> = {
    write: 'approval.write',
    finish: 'approval.unfinished',
    changed: 'approval.edited',
    check: isNew ? 'approval.titleNew' : 'approval.title',
    continue: 'script.approved',
  };

  let primary: ReactNode;
  if (need === 'check')
    primary = mayDecide && (
      <Button
        variant="primary"
        label={x(mayEdit ? 'approval.confirm' : 'approval.approveOnly')}
        loading={busy}
        disabled={approval.waiting}
        onClick={approval.press}
        testId="approval-confirm"
      />
    );
  else if (need !== 'continue')
    // There is no version to check: the way goes to the text.
    primary = mayEdit && (
      <Button variant="primary" label={x('approval.open')} onClick={onOpenScript} testId="approval-open" />
    );
  else if (!busy && refused.length > 0 && run.error === null)
    primary = <Button variant="primary" label={x('approval.understood')} onClick={approval.dismiss} />;
  else
    primary = (
      <Button
        variant="primary"
        label={x(busy ? 'board.next.create' : 'approval.continue')}
        loading={busy}
        onClick={approval.press}
        testId="approval-continue"
      />
    );

  return (
    <section
      aria-labelledby="script-approval-title"
      className="mx-auto grid w-full max-w-2xl grid-cols-[minmax(0,1fr)] gap-4 rounded-card border border-line-subtle bg-surface-1 p-4 sm:p-6"
      data-testid="script-approval"
      data-next-step
    >
      <div className="grid gap-1">
        <h2 id="script-approval-title" className="type-title-lg">
          {x(TITLE[need])}
        </h2>
        <p className="text-body-md text-fg-muted">
          {need === 'check' || need === 'continue'
            ? found(board)
            : x(
                !mayEdit
                  ? 'approval.waiting'
                  : need === 'write'
                    ? 'approval.writeBody'
                    : 'approval.unfinishedBody',
              )}
        </p>
      </div>
      <RunState run={run} refused={refused} />
      {!busy && error !== null && (
        <Banner
          variant="danger"
          {...(isSelf ? { title: x('script.selfApproval') } : {})}
          body={
            isSelf ? (
              <SelfApprovalHelp onAllowed={approval.dismiss} />
            ) : isChanged(error) ? (
              x('approval.changed')
            ) : (
              describeError(t, error).message
            )
          }
        />
      )}
      {need === 'check' && !mayDecide && <p className="text-body-sm">{x('approval.ask')}</p>}
      <div className="flex flex-wrap items-center gap-3">
        {primary}
        {need === 'check' && (
          <Button variant="ghost" label={x('approval.open')} disabled={busy} onClick={onOpenScript} />
        )}
        {need === 'check' && mayDecide && mayEdit && (
          <span className="text-caption text-fg-muted">{x('approval.free')}</span>
        )}
      </div>
      {/* Below the button: a long script must not push it out of sight. */}
      {need === 'check' && (
        <>
          {scenes.some((scene) => !isOfOldScript(scene) && scene.scriptVersionId !== version?.id) && (
            <p className="text-caption text-fg-muted">{x('approval.old')}</p>
          )}
          {board.some(({ shots }) => shots.some(({ prompt }) => isPromptByRule(prompt))) && (
            <p className="text-body-sm text-fg-muted">{x('import.byRule')}</p>
          )}
          <ScriptOutline scenes={board} />
        </>
      )}
    </section>
  );
}
