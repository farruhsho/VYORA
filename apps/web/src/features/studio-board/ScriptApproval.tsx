'use client';

/**
 * The first step of a board (docs/design/SIMPLE_UI.md, «Board»): one card «Проверьте сценарий» with one button. A press
 * approves the script at gate G1, by the person who presses, and then makes its scenes and shots. The two are separate
 * requests, so after a broken connection the same button goes on where it stopped. Nothing is generated and nothing costs
 * money.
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
import { useMemo, useRef, useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { api } from '@/features/video-studio/api';
import { describeError, isTransient } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { ScriptRunState } from './BoardDialogs';
import { boardKeys } from './hooks';
import { approvedScript, isOfOldScript, scriptBoardPlan } from './logic';
import { useScreensI18n } from './messages';
import { ScriptOutline, useFoundText } from './ScriptOutline';
import { SelfApprovalHelp } from './SelfApprovalHelp';
import { useScriptRun, type ScriptRun } from './useScriptRun';

/**
 * What the card asks for. `check`: a version waits for approval. `finish` and `write`: there is none, with or without words
 * in the draft. `changed`: there are newer words than the approved ones, so nobody is led to pay for the old ones. Null:
 * the approved script is the newest.
 */
export function approvalNeed(script: Script | undefined): 'check' | 'finish' | 'changed' | 'write' | null {
  if (!script) return null;
  if (script.current?.status === 'IN_REVIEW') return 'check';
  if (script.approvedVersion === null) return script.draft || script.current ? 'finish' : 'write';
  const approved = approvedScript(script);
  const isNewest =
    approved !== null && (!script.draft || wordsOf(script.draft.content) === wordsOf(approved.content));
  return isNewest ? null : 'changed';
}

const wordsOf = (content: ScriptVersion['content']): string =>
  textFromScreenplay(withoutShotsByRule(content), 'ru');

export interface ScriptApprovalState {
  /** Null: nothing to ask, and nothing went wrong. */
  need: ReturnType<typeof approvalNeed> | 'continue';
  version: ScriptVersion | null;
  busy: boolean;
  /** It is not known yet which settings the shots start with. */
  waiting: boolean;
  error: unknown;
  run: ScriptRun;
  refused: readonly string[];
  press: () => Promise<void>;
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
  const [approvedId, setApprovedId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [refused, setRefused] = useState<readonly string[]>([]);

  const current = script?.current ?? null;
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
    // What is on the board now, not what was there when the page was opened.
    const [scenes, shots] = await Promise.all([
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
    const steps = scriptBoardPlan(target, scenes.items, shots.items);
    if (steps.length === 0) {
      toast.show({ variant: 'success', message: x('script.approved') });
      return;
    }
    const result = await run.start(steps);
    setRefused(result.refused);
    if (result.ok) toast.show({ variant: 'success', message: x('scene.scriptDone', { n: result.made }) });
  };

  const press = async () => {
    const target = version;
    if (!target || waiting || running.current) return;
    running.current = true;
    setBusy(true);
    setPressed(target);
    clear();
    try {
      if (approvedId !== target.id) {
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

  return { need, version, busy, waiting, error, run, refused, press, dismiss: clear };
}

const isChanged = (caught: unknown): boolean =>
  caught instanceof ApiError && (caught.code === 'VERSION_CONFLICT' || caught.code === 'APPROVAL_VOID');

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
  const isStopped = need === 'continue' && !busy;
  const isNew = scenes.some(({ scriptVersionId }) => scriptVersionId !== version?.id);

  /** There is no version to check: the way goes to the text. */
  const isUnwritten = need === 'write' || need === 'finish' || need === 'changed';

  let title = x(isNew ? 'approval.titleNew' : 'approval.title');
  if (need === 'write') title = x('approval.write');
  if (need === 'finish') title = x('approval.unfinished');
  if (need === 'changed') title = x('approval.edited');

  const primary = isUnwritten
    ? mayEdit && (
        <Button variant="primary" label={x('approval.open')} onClick={onOpenScript} testId="approval-open" />
      )
    : isStopped && refused.length > 0 && run.error === null
      ? mayEdit && <Button variant="primary" label={x('approval.understood')} onClick={approval.dismiss} />
      : mayDecide && (
          <Button
            variant="primary"
            label={x(isStopped ? 'approval.continue' : mayEdit ? 'approval.confirm' : 'approval.approveOnly')}
            loading={busy}
            disabled={approval.waiting}
            onClick={() => void approval.press()}
            testId="approval-confirm"
          />
        );

  return (
    <section
      aria-labelledby="script-approval-title"
      className="mx-auto grid w-full max-w-2xl gap-4 rounded-card border border-line-subtle bg-surface-1 p-4 sm:p-6"
      data-testid="script-approval"
    >
      <div className="grid gap-1">
        <h2 id="script-approval-title" className="type-title-lg">
          {title}
        </h2>
        {isUnwritten ? (
          <p className="text-body-md text-fg-muted">
            {x(
              !mayEdit
                ? 'approval.waiting'
                : need === 'write'
                  ? 'approval.writeBody'
                  : 'approval.unfinishedBody',
            )}
          </p>
        ) : (
          <p className="text-body-md text-fg-muted">{found(board)}</p>
        )}
      </div>
      {(need === 'check' || need === 'continue') && (
        <>
          {board.some(({ shots }) => shots.some(({ prompt }) => isPromptByRule(prompt))) && (
            <p className="text-body-sm text-fg-muted">{x('import.byRule')}</p>
          )}
          <ScriptOutline scenes={board} />
          {scenes.some((scene) => !isOfOldScript(scene) && scene.scriptVersionId !== version?.id) && (
            <Banner variant="warning" live={false} body={x('approval.old')} />
          )}
        </>
      )}
      <ScriptRunState run={run} refused={refused} />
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
    </section>
  );
}
