'use client';

/**
 * The prompt of a scene, changed in its place. A scene that waits its turn is shot with the words that are saved then. Its
 * turn may come while somebody types: the text stays, and the page says for what it counts.
 */
import type { ShootScene } from '@platform/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useCloseQuestion } from '@/components/ui/useCloseQuestion';
import { api, keys } from '@/features/video-studio/api';
import { describeError } from '@/lib/api/errors';
import { withWords } from './list';
import { useShootI18n } from './messages';

const MAX_WORDS = 15_000;

export function PromptEditor({
  scene,
  number,
  words,
  onUnsaved,
  onClose,
}: {
  scene: ShootScene;
  number: number;
  words: string;
  /** Typed and not saved: nobody may buy the old words by mistake. */
  onUnsaved: (isUnsaved: boolean) => void;
  onClose: () => void;
}) {
  const { h, t } = useShootI18n();
  const client = useQueryClient();
  const toast = useToast();
  const [text, setText] = useState(words);
  const [isSaving, setIsSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const isChanged = text.trim() !== words.trim();
  const isLate = scene.state === 'PREPARING' || scene.state === 'SHOOTING';
  const leave = () => {
    onUnsaved(false);
    onClose();
  };
  const { close, question } = useCloseQuestion(isChanged, leave);
  const save = async () => {
    setIsSaving(true);
    setFailure(null);
    try {
      await api.studio.setShotPrompt({
        params: { shotId: scene.shotId },
        body: { prompt: withWords(scene.prompt, text.trim()) },
      });
      await client.invalidateQueries({ queryKey: [...keys.all, 'screens'] });
      toast.show({ variant: 'success', message: h('prompt.saved', { n: number }) });
      leave();
    } catch (error) {
      setFailure(describeError(t, error).message);
      setIsSaving(false);
    }
  };
  return (
    <div className="grid gap-2">
      <textarea
        autoFocus
        aria-label={h('prompt.field', { n: number })}
        className="min-h-48 w-full resize-y rounded-control border border-line-input bg-surface-2 p-3 text-body-sm focus-visible:outline-2 focus-visible:outline-focus"
        value={text}
        maxLength={MAX_WORDS}
        onChange={(event) => {
          setText(event.target.value);
          onUnsaved(event.target.value.trim() !== words.trim());
        }}
        dir="auto"
        data-testid="shoot-prompt-field"
      />
      {isLate && <p className="text-body-sm text-warning">{h('prompt.late')}</p>}
      {failure && (
        <p className="text-body-sm text-danger" role="alert">
          {failure}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          label={t('common.save')}
          loading={isSaving}
          disabled={!isChanged || text.trim() === ''}
          onClick={() => void save()}
          testId="shoot-prompt-save"
        />
        <Button size="sm" variant="ghost" label={t('common.cancel')} onClick={close} disabled={isSaving} />
      </div>
      {question}
    </div>
  );
}
