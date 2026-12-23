'use client';

/**
 * «Сценарий» of an episode (spec 2, 8): a plain textarea saved as the draft (saveScriptDraft), frozen as the next version
 * (createScriptVersion) and approved by a person at gate G1 (decideGate). One of the three buttons is there at a time, the
 * next one. The textarea maps to the screenplay: a heading line starts a scene, «ИМЯ: текст» is dialogue, «ШОТ 07 · 5 с · …»
 * is a shot with its prompt, everything else is action. The field shows only what the author wrote: the shots and prompts by
 * rule are made anew from it on saving. A file (.docx, .txt, .md) can take the place of the text.
 */
import type { Script, StudioEpisode } from '@platform/contracts';
import { ApiError, newIdempotencyKey } from '@platform/contracts/dist/client';
import { scriptRemarks, textFromScreenplay, withoutShotsByRule } from '@platform/contracts/dist/script-text';
import { useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { HelpTip } from '@/components/ui/HelpTip';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { LoadingRegion, Skeleton } from '@/components/ui/Skeleton';
import { ErrorState } from '@/components/ui/ErrorState';
import { useToast } from '@/components/ui/Toast';
import { useCloseQuestion } from '@/components/ui/useCloseQuestion';
import { api } from '@/features/video-studio/api';
import { boardKeys, useScript } from '@/features/studio-board/hooks';
import { useScreensI18n } from '@/features/studio-board/messages';
import { ScriptRemarks } from '@/features/studio-board/ScriptOutline';
import { SelfApprovalHelp } from '@/features/studio-board/SelfApprovalHelp';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { MAX_TEXT_CHARS, readScriptFile, ScriptFileError } from './docx';
import { checkWords, type ScriptCheck } from './scriptChecks';
import { contentOfText, fileProblemKey, importScript, SCRIPT_FILES } from './scriptImport';

/** The words of the author, as he edits them. */
const wordsOf = (content: Parameters<typeof withoutShotsByRule>[0], localeCode: string): string =>
  textFromScreenplay(withoutShotsByRule(content), localeCode);

function initialText(script: Script, localeCode: string): string {
  const content = script.draft?.content ?? script.current?.content ?? null;
  return content && content.scenes.length > 0 ? wordsOf(content, localeCode) : '';
}

function Editor({
  episode,
  script,
  onDirty,
}: {
  episode: StudioEpisode;
  script: Script;
  /** The sheet around it asks before it closes over words that are not saved. */
  onDirty: (dirty: boolean) => void;
}) {
  const { x, t, locale } = useScreensI18n();
  const { can } = useSession();
  const toast = useToast();
  const client = useQueryClient();
  const [text, setText] = useState(() => initialText(script, locale.code));
  const [saved, setSaved] = useState(() => initialText(script, locale.code));
  const [stored, setStored] = useState(script.draft?.content ?? script.current?.content ?? { scenes: [] });
  const [revision, setRevision] = useState(script.draft?.revision ?? 0);
  const [hasDraft, setHasDraft] = useState(script.draft !== null);
  const [checks, setChecks] = useState<ScriptCheck[]>(script.current?.checks ?? []);
  const [runtime, setRuntime] = useState<number | null>(script.current?.runtimeEstimateSec ?? null);
  const [busy, setBusy] = useState<'save' | 'freeze' | 'approve' | null>(null);
  const [error, setError] = useState<{ title?: string; body: ReactNode } | null>(null);
  /** The text of a file that waits for a yes, because it would replace words in the field. */
  const [loaded, setLoaded] = useState<{ name: string; text: string } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const freezeKey = useRef<{ revision: number; key: string } | null>(null);
  const current = script.current;
  const dirty = text !== saved;
  useEffect(() => onDirty(dirty), [onDirty, dirty]);
  const mayEdit = can('studio.project.edit');
  const mayDecide = can('studio.gate.decide');
  const canApprove = current !== null && current.status === 'IN_REVIEW';
  /** Of the words in the field: a draft goes on behind the version that was approved or waits for it. */
  const status = hasDraft ? 'DRAFT' : current?.status;
  /** The one next button: the words first, then «на проверку», then the approval. */
  const isWriting = dirty || (!hasDraft && current === null);
  // What stands in the script now, not what is being typed.
  const remarks = useMemo(() => scriptRemarks(stored), [stored]);

  const refresh = () => void client.invalidateQueries({ queryKey: boardKeys.all });

  const fail = (caught: unknown) => {
    if (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT')
      setError({ body: x('script.conflict') });
    else if (caught instanceof ApiError && caught.code === 'SELF_APPROVAL_FORBIDDEN')
      setError({
        title: x('script.selfApproval'),
        body: <SelfApprovalHelp onAllowed={() => setError(null)} />,
      });
    else setError({ body: describeError(t, caught).message });
  };

  const load = async (file: File) => {
    setError(null);
    try {
      const raw = await readScriptFile(file);
      const script = importScript(raw, (n) => x('script.scene', { n }));
      if (!script || script.problem) {
        setError({
          body: script?.problem ? x(script.problem.key, script.problem.values) : x('import.problem.EMPTY'),
        });
        return;
      }
      const next = { name: file.name, text: wordsOf(script.content, locale.code) };
      if (text.trim() === '') setText(next.text);
      else setLoaded(next);
    } catch (caught) {
      setError({ body: x(fileProblemKey(caught instanceof ScriptFileError ? caught.problem : 'BROKEN')) });
    }
  };

  const save = async () => {
    setBusy('save');
    setError(null);
    try {
      const { content, problem } = contentOfText(text, (n) => x('script.scene', { n }));
      if (problem) {
        setError({ body: x(problem.key, problem.values) });
        return;
      }
      const draft = await api.studio.saveScriptDraft({
        params: { episodeId: episode.id },
        body: { content, revision },
      });
      setRevision(draft.revision);
      setSaved(text);
      setStored(content);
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
      <div className="flex flex-wrap items-center gap-x-2 text-caption text-fg-muted">
        {status ? (
          <Badge
            variant={status === 'APPROVED' ? 'success' : status === 'IN_REVIEW' ? 'info' : 'neutral'}
            label={x('script.version', { status: x(`project.scriptStatus.${status}`) })}
          />
        ) : (
          <span>{x('script.noVersion')}</span>
        )}
        {runtime !== null && <span>{x('script.runtime', { n: runtime })}</span>}
        <HelpTip about={x('import.formsAbout')}>{x('script.body')}</HelpTip>
      </div>
      {mayEdit && (
        <div>
          <Button
            size="sm"
            variant="ghost"
            iconStart={Upload}
            label={x('script.load')}
            disabled={busy !== null}
            onClick={() => picker.current?.click()}
          />
          <input
            ref={picker}
            type="file"
            tabIndex={-1}
            aria-hidden
            className="sr-only"
            accept={SCRIPT_FILES.join(',')}
            onChange={(event) => {
              const file = event.target.files?.[0];
              // The same file can be chosen again after a refusal.
              event.target.value = '';
              if (file) void load(file);
            }}
            data-testid="script-file"
          />
        </div>
      )}
      <FormField label={x('script.label')}>
        <Input
          multiline
          value={text}
          onChange={setText}
          placeholder={x('script.placeholder')}
          readOnly={!mayEdit}
          maxLength={MAX_TEXT_CHARS}
          testId="script-text"
        />
      </FormField>
      <ScriptRemarks remarks={remarks} />
      {checks.length > 0 && (
        <details className="text-caption" open={checks.some(({ severity }) => severity === 'BLOCKING')}>
          <summary className="min-h-9 cursor-pointer content-center text-label-md">
            {x('script.checks')}: {checks.length}
          </summary>
          <ul className="grid gap-1">
            {checks.map((check) => {
              const words = checkWords(check);
              return (
                <li key={check.id} className={check.severity === 'BLOCKING' ? 'text-danger' : 'text-warning'}>
                  {words ? x(words.key, words.values) : check.message}
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {dirty && hasDraft && <p className="text-caption text-warning">{x('script.unsaved')}</p>}
      {error && <Banner variant="danger" {...error} />}
      <div className="flex flex-wrap gap-2">
        {mayEdit && isWriting && (
          <Button
            variant="primary"
            label={x('script.saveDraft')}
            disabled={text.trim() === '' || !dirty}
            loading={busy === 'save'}
            onClick={() => void save()}
            testId="script-save"
          />
        )}
        {mayEdit && hasDraft && !dirty && (
          <Button
            variant="primary"
            label={x('script.freeze')}
            loading={busy === 'freeze'}
            onClick={() => void freeze()}
            testId="script-freeze"
          />
        )}
        {mayDecide && canApprove && !dirty && (
          <Button
            variant={hasDraft ? 'ghost' : 'primary'}
            label={x('script.approve')}
            loading={busy === 'approve'}
            onClick={() => void approve()}
            testId="script-approve"
          />
        )}
      </div>
      <ConfirmDialog
        open={loaded !== null}
        onClose={() => setLoaded(null)}
        onConfirm={() => {
          if (loaded) setText(loaded.text);
          setLoaded(null);
        }}
        title={x('script.loadTitle')}
        body={x('script.loadBody', { name: loaded?.name ?? '' })}
        confirmLabel={x('script.loadConfirm')}
      />
    </div>
  );
}

export function ScriptEditor({ episode, onClose }: { episode: StudioEpisode; onClose: () => void }) {
  const { x } = useScreensI18n();
  const script = useScript(episode.id);
  const [dirty, setDirty] = useState(false);
  const { close, question } = useCloseQuestion(dirty, onClose);
  return (
    <>
      <Sheet
        open
        onClose={close}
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
          <Editor episode={episode} script={script.data} onDirty={setDirty} />
        )}
      </Sheet>
      {question}
    </>
  );
}
