'use client';

/**
 * «Снять сериал по сценарию» (docs/design/SIMPLE_UI.md): one dialog. A file or pasted text, at once what was found in it,
 * a title and one button. The text stays in the browser until that button is pressed.
 */
import { FileText } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Dropzone } from '@/components/ui/Dropzone';
import { FormField } from '@/components/ui/FormField';
import { HelpTip } from '@/components/ui/HelpTip';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { useCloseQuestion } from '@/components/ui/useCloseQuestion';
import { isSandboxTitle } from '@/features/studio-board/logic';
import { useScreensI18n } from '@/features/studio-board/messages';
import { ScriptOutline, ScriptRemarks, useFoundText } from '@/features/studio-board/ScriptOutline';
import { describeError } from '@/lib/api/errors';
import { MAX_FILE_BYTES, MAX_TEXT_CHARS, readScriptFile, ScriptFileError } from './docx';
import { fileProblemKey, importScript, SCRIPT_FILES } from './scriptImport';
import { EpisodeTaken, useSeriesFromScript, type ExistingSeries } from './useSeriesFromScript';

/** Lines that belong to no scene, behind a press: a title page, descriptions of heroes, a check list. */
function LeftOut({ lines }: { lines: readonly string[] }) {
  const { x } = useScreensI18n();
  const [open, setOpen] = useState(false);
  const id = useId();
  if (lines.length === 0) return null;
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen(!open)}
        className="hit-area min-h-9 rounded-control text-body-sm text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-focus"
        data-testid="import-left-out"
      >
        {x('import.left', { n: lines.length })}
      </button>
      <ul
        id={id}
        hidden={!open}
        dir="auto"
        className="max-h-40 overflow-y-auto rounded-control bg-surface-1 p-3 text-caption text-fg-muted"
      >
        {lines.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ul>
    </div>
  );
}

export interface SeriesFromScriptProps {
  onClose: () => void;
  /** An episode for this series; without it a new series is made. */
  series?: ExistingSeries;
  /** «Пустой проект без сценария» */
  onEmptyProject?: () => void;
  /** A text that he has pasted somewhere else already. */
  text?: string;
}

export function SeriesFromScript({ onClose, series, onEmptyProject, text = '' }: SeriesFromScriptProps) {
  const { x, t } = useScreensI18n();
  const router = useRouter();
  const toast = useToast();
  const found = useFoundText();
  const { create, busy, isTitleFixed } = useSeriesFromScript(series);
  const [raw, setRaw] = useState(text);
  /** The words of the chosen file: what differs from them the person typed, and only that can be lost. */
  const [fileText, setFileText] = useState('');
  const [isLeaving, setLeaving] = useState(false);
  const [reading, setReading] = useState(false);
  /** The text came whole, from a file or the clipboard: what was found in it is shown in its place. */
  const [isFolded, setFolded] = useState(false);
  const isPasting = useRef(false);
  const foundLine = useRef<HTMLParagraphElement>(null);
  /** Null until the person writes a title: then the one from the text is shown. The name of a file is no title. */
  const [ownTitle, setOwnTitle] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Nothing of the text is on the server before the button is pressed.
  const { close, question } = useCloseQuestion(raw.trim() !== '' && raw !== text, onClose);

  // A long script is read again with every letter that is typed, so the typing goes first.
  const settled = useDeferredValue(raw);
  const script = useMemo(() => importScript(settled, (n) => x('script.scene', { n })), [settled, x]);
  const title = (ownTitle ?? script?.title ?? '').trim();
  const isReady = script !== null && script.problem === null;
  // Text that is being typed stays in its field. A whole text would push the title under the edge of the window.
  const showText = !isFolded || !isReady;
  const mayCreate =
    isReady && settled === raw && (series !== undefined || (title !== '' && !isSandboxTitle(title)));

  const read = async (file: File) => {
    setError(null);
    setReading(true);
    try {
      const text = await readScriptFile(file);
      setRaw(text);
      setFileText(text);
      setFolded(true);
    } catch (caught) {
      setError(x(fileProblemKey(caught instanceof ScriptFileError ? caught.problem : 'BROKEN')));
    } finally {
      setReading(false);
    }
  };

  const write = (text: string) => {
    setRaw(text);
    // A word that is pasted into a finished text changes it by hand, like typing does.
    setFolded(isPasting.current && !isReady);
    isPasting.current = false;
  };

  // The field of a pasted text goes away together with the focus in it.
  useEffect(() => {
    if (!showText && document.activeElement === document.body) foundLine.current?.focus();
  }, [showText]);

  const startAgain = () => {
    setRaw('');
    setFileText('');
    setFolded(false);
    setError(null);
    setLeaving(false);
    if (!isTitleFixed) setOwnTitle(null);
  };

  const run = async () => {
    if (!script) return;
    setError(null);
    setOwnTitle(title);
    try {
      const place = await create(title, script);
      if (!place) return;
      toast.show({ variant: 'success', message: x('import.created') });
      onClose();
      router.push(`/studio/p/${place.projectId}/episodes/${place.episodeId}`);
    } catch (caught) {
      setError(caught instanceof EpisodeTaken ? x('import.taken') : describeError(t, caught).message);
    }
  };

  return (
    <>
      <Dialog
        open
        onClose={close}
        dismissible={!busy}
        size="lg"
        title={series ? x('import.titleEpisode', { n: series.nextEpisodeNumber }) : x('import.title')}
        secondaryAction={{ label: x('common.cancel'), onClick: close, disabled: busy }}
        primaryAction={{
          label: x(series ? 'import.createEpisode' : 'import.create'),
          loading: busy,
          disabled: !mayCreate,
          onClick: () => void run(),
          testId: 'import-create',
        }}
        testId="import-dialog"
      >
        <div className="grid gap-4">
          {showText && (
            <>
              {!isReady && (
                <Dropzone
                  label={x(reading ? 'import.reading' : 'import.file')}
                  hint={x('import.fileHint')}
                  accept={SCRIPT_FILES}
                  maxBytes={MAX_FILE_BYTES}
                  busy={reading}
                  onFiles={([file]) => file && void read(file)}
                  onReject={(reason, file) => {
                    // Not every computer names the type of a .docx: the reader looks at the file itself.
                    if (reason === 'type' && file) void read(file);
                    else setError(x(reason === 'size' ? 'import.problem.TOO_BIG' : 'import.problem.COUNT'));
                  }}
                  testId="import-file"
                >
                  <FileText size={24} strokeWidth={1.75} aria-hidden />
                </Dropzone>
              )}
              <div onPaste={() => (isPasting.current = true)}>
                <FormField label={x(isReady ? 'script.label' : 'import.paste')}>
                  <Input
                    multiline
                    value={raw}
                    onChange={write}
                    placeholder={x('script.placeholder')}
                    maxLength={MAX_TEXT_CHARS}
                    readOnly={busy}
                    testId="import-text"
                  />
                </FormField>
              </div>
              {!isReady && (
                <div className="flex flex-wrap items-center text-caption text-fg-muted">
                  <span className="min-w-0">{x('import.private')}</span>
                  <HelpTip about={x('import.formsAbout')}>{x('import.forms')}</HelpTip>
                </div>
              )}
            </>
          )}
          {script?.problem && (
            <Banner variant="warning" body={x(script.problem.key, script.problem.values)} />
          )}
          {isReady && (
            <>
              <p
                ref={foundLine}
                tabIndex={-1}
                className="type-title-md"
                role="status"
                data-testid="import-found"
              >
                {found(script.scenes)}
              </p>
              {/* Before the list of shots: without a title the button stays grey, and he has to see why. */}
              <FormField
                label={x(series ? 'import.episodeName' : 'import.name')}
                required={!series}
                helper={!series && title === '' ? x('import.nameAsk') : undefined}
              >
                <Input
                  value={ownTitle ?? title}
                  onChange={setOwnTitle}
                  maxLength={200}
                  readOnly={busy || isTitleFixed}
                  testId="import-title"
                />
              </FormField>
              <ScriptOutline scenes={script.scenes} />
              <ScriptRemarks remarks={script.remarks} />
              <LeftOut lines={script.leftOut} />
              <div className="flex flex-wrap gap-2">
                {!showText && (
                  <Button
                    size="sm"
                    variant="ghost"
                    label={x('import.editText')}
                    disabled={busy}
                    onClick={() => setFolded(false)}
                  />
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  label={x('import.otherText')}
                  disabled={busy}
                  onClick={() => (raw === fileText ? startAgain() : setLeaving(true))}
                />
              </div>
            </>
          )}
          {error && (
            <Banner variant="danger" {...(isTitleFixed ? { title: x('import.stopped') } : {})} body={error} />
          )}
          {raw.trim() === '' && !series && onEmptyProject && (
            <span>
              <Button size="sm" variant="link" label={x('import.empty')} onClick={onEmptyProject} />
            </span>
          )}
        </div>
      </Dialog>
      {question}
      <ConfirmDialog
        open={isLeaving}
        onClose={() => setLeaving(false)}
        onConfirm={startAgain}
        title={x('import.otherTitle')}
        body={t('common.unsavedBody')}
        confirmLabel={x('import.otherConfirm')}
        danger
      />
    </>
  );
}
