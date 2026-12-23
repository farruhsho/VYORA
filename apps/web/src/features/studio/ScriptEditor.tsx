'use client';

/**
 * «Сценарий» of an episode (spec 2, 8): a plain textarea saved as the draft (saveScriptDraft), frozen as the next version
 * (createScriptVersion) and approved by a person at gate G1 (decideGate). The textarea maps to the screenplay: a heading
 * line starts a scene, «ИМЯ: текст» is dialogue, «ШОТ 07 · 5 с · …» is a shot with its prompt, everything else is action.
 */
import type { Script, StudioEpisode } from '@platform/contracts';
import { ApiError, newIdempotencyKey } from '@platform/contracts/dist/client';
import {
  MAX_BLOCK_CHARS,
  screenplayFromText,
  shotsTooLong,
  textFromScreenplay,
} from '@platform/contracts/dist/script-text';
import { useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { useToast } from '@/components/ui/Toast';
import { api } from '@/features/video-studio/api';
import { boardKeys, useScript } from '@/features/studio-board/hooks';
import { useScreensI18n } from '@/features/studio-board/messages';
import { SelfApprovalHelp } from '@/features/studio-board/SelfApprovalHelp';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { checkWords, type ScriptCheck } from './scriptChecks';

function initialText(script: Script, localeCode: string): string {
  const content = script.draft?.content ?? script.current?.content ?? null;
  return content && content.scenes.length > 0 ? textFromScreenplay(content, localeCode) : '';
}

function Editor({ episode, script }: { episode: StudioEpisode; script: Script }) {
  const { x, t, locale } = useScreensI18n();
  const { can } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const [text, setText] = useState(() => initialText(script, locale.code));
  const [saved, setSaved] = useState(() => initialText(script, locale.code));
  const [revision, setRevision] = useState(script.draft?.revision ?? 0);
  const [hasDraft, setHasDraft] = useState(script.draft !== null);
  const [checks, setChecks] = useState<ScriptCheck[]>(script.current?.checks ?? []);
  const [runtime, setRuntime] = useState<number | null>(script.current?.runtimeEstimateSec ?? null);
  const [busy, setBusy] = useState<'save' | 'freeze' | 'approve' | null>(null);
  const [error, setError] = useState<{ title?: string; body: ReactNode } | null>(null);
  const freezeKey = useRef<{ revision: number; key: string } | null>(null);
  const current = script.current;
  const dirty = text !== saved;
  const mayEdit = can('studio.project.edit');
  const mayDecide = can('studio.gate.decide');
  const canApprove = current !== null && current.status === 'IN_REVIEW';

  const refresh = () => void client.invalidateQueries({ queryKey: boardKeys.all });

  const fail = (caught: unknown) => {
    if (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT')
      setError({ body: x('script.conflict') });
    else if (caught instanceof ApiError && caught.code === 'SELF_APPROVAL_FORBIDDEN')
      setError({ title: x('script.selfApproval'), body: <SelfApprovalHelp /> });
    else setError({ body: describeError(t, caught).message });
  };

  const save = async () => {
    setBusy('save');
    setError(null);
    try {
      const content = screenplayFromText(text, (n) => x('script.scene', { n }));
      const [long] = shotsTooLong(content);
      if (long !== undefined) {
        setError({ body: x('script.shotTooLong', { n: long, max: MAX_BLOCK_CHARS }) });
        return;
      }
      const draft = await api.studio.saveScriptDraft({
        params: { episodeId: episode.id },
        body: { content, revision },
      });
      setRevision(draft.revision);
      setSaved(text);
      setHasDraft(true);
      setChecks(draft.checks);
      setRuntime(draft.runtimeEstimateSec);
      toast.show({ variant: 'success', message: x('script.saved') });
      refresh();
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  const freeze = async () => {
    setBusy('freeze');
    setError(null);
    if (freezeKey.current?.revision !== revision) freezeKey.current = { revision, key: newIdempotencyKey() };
    try {
      const version = await api.studio.createScriptVersion({
        params: { episodeId: episode.id },
        body: { revision },
        idempotencyKey: freezeKey.current.key,
      });
      setHasDraft(false);
      setRevision(0);
      setChecks(version.checks);
      toast.show({ variant: 'success', message: x('script.frozen', { n: version.version }) });
      refresh();
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  const approve = async () => {
    if (!current) return;
    setBusy('approve');
    setError(null);
    try {
      await api.studio.decideGate({
        body: {
          gate: 'G1_SCRIPT',
          artifactId: current.id,
          artifactVersion: current.version,
          decision: 'APPROVED',
        },
        idempotencyKey: newIdempotencyKey(),
      });
      toast.show({ variant: 'success', message: x('script.approved', { n: current.version }) });
      refresh();
    } catch (caught) {
      fail(caught);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-4" data-testid="script-editor">
      <p className="text-body-sm text-fg-muted">{x('script.body')}</p>
      <div className="flex flex-wrap items-center gap-2 text-caption text-fg-muted">
        {current ? (
          <Badge
            variant={
              current.status === 'APPROVED' ? 'success' : current.status === 'IN_REVIEW' ? 'info' : 'neutral'
            }
            label={x('script.version', {
              n: current.version,
              status: x(`project.scriptStatus.${current.status}`),
            })}
          />
        ) : (
          <span>{x('script.noVersion')}</span>
        )}
        {runtime !== null && <span>{x('script.runtime', { n: runtime })}</span>}
      </div>
      <FormField label={x('script.label')}>
        <Input
          multiline
          value={text}
          onChange={setText}
          placeholder={x('script.placeholder')}
          readOnly={!mayEdit}
          maxLength={200_000}
          testId="script-text"
        />
      </FormField>
      {checks.length > 0 && (
        <section className="grid gap-1" aria-label={x('script.checks')}>
          <h3 className="text-label-lg">{x('script.checks')}</h3>
          <ul className="grid gap-1 text-caption">
            {checks.map((check) => {
              const words = checkWords(check);
              return (
                <li key={check.id} className={check.severity === 'BLOCKING' ? 'text-danger' : 'text-warning'}>
                  {words ? x(words.key, words.values) : check.message}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {dirty && hasDraft && <p className="text-caption text-warning">{x('script.unsaved')}</p>}
      {error && <Banner variant="danger" {...error} />}
      <div className="flex flex-wrap gap-2">
        {mayEdit && (
          <>
            <Button
              variant="secondary"
              label={x('script.saveDraft')}
              disabled={text.trim() === '' || !dirty}
              loading={busy === 'save'}
              onClick={() => void save()}
              testId="script-save"
            />
            <Button
              variant="secondary"
              label={x('script.freeze')}
              disabled={!hasDraft || dirty}
              loading={busy === 'freeze'}
              onClick={() => void freeze()}
              testId="script-freeze"
            />
          </>
        )}
        {mayDecide && (
          <Button
            variant="primary"
            label={x('script.approve')}
            disabled={!canApprove || dirty}
            loading={busy === 'approve'}
            onClick={() => void approve()}
            testId="script-approve"
          />
        )}
      </div>
    </div>
  );
}

export function ScriptEditor({ episode, onClose }: { episode: StudioEpisode; onClose: () => void }) {
  const { x } = useScreensI18n();
  const script = useScript(episode.id);
  return (
    <Sheet
      open
      onClose={onClose}
      title={x('script.title', { n: episode.episodeNumber })}
      variant="side"
      testId="script-sheet"
    >
      {script.isError ? (
        <ErrorState error={script.error} onRetry={() => void script.refetch()} />
      ) : !script.data ? (
        <LoadingRegion className="grid gap-3">
          <Skeleton shape="title" />
          <Skeleton shape="stat" />
        </LoadingRegion>
      ) : (
        <Editor episode={episode} script={script.data} />
      )}
    </Sheet>
  );
}
