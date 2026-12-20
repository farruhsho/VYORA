'use client';

import { newIdempotencyKey } from '@platform/contracts/dist/client';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';
import { api } from '@/features/video-studio/api';
import { isSandboxTitle } from '@/features/studio-board/logic';
import { useScreensI18n } from '@/features/studio-board/messages';
import { describeError } from '@/lib/api/errors';

/** «Новый проект»: a draft series in Russian. Episodes, script and board follow on the series page. */
export function NewProjectDialog({ onClose }: { onClose: () => void }) {
  const { x, t } = useScreensI18n();
  const toast = useToast();
  const client = useQueryClient();
  const router = useRouter();
  const [title, setTitle] = useState('');
  const [logline, setLogline] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per body: trying the same project again after a lost answer does not make a second one.
  const key = useRef<{ body: string; key: string } | null>(null);
  const reserved = isSandboxTitle(title);

  const create = async () => {
    setBusy(true);
    setError(null);
    const body = {
      title: title.trim(),
      ...(logline.trim() ? { logline: logline.trim() } : {}),
      originalLanguageCode: 'ru',
    };
    const snapshot = JSON.stringify(body);
    if (key.current?.body !== snapshot) key.current = { body: snapshot, key: newIdempotencyKey() };
    try {
      const project = await api.studio.createProject({ body, idempotencyKey: key.current.key });
      toast.show({ variant: 'success', message: x('projects.created') });
      void client.invalidateQueries({ queryKey: ['studio', 'projects'] });
      onClose();
      router.push(`/studio/p/${project.id}`);
    } catch (caught) {
      setError(describeError(t, caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={x('projects.newTitle')}
      description={x('projects.newBody')}
      secondaryAction={{ label: x('common.cancel'), onClick: onClose }}
      primaryAction={{
        label: x('projects.new'),
        variant: 'primary',
        loading: busy,
        disabled: title.trim() === '' || reserved,
        onClick: () => void create(),
      }}
      testId="projects-new-dialog"
    >
      <div className="grid gap-3">
        <FormField label={x('projects.field.title')} required>
          <Input value={title} onChange={setTitle} maxLength={200} />
        </FormField>
        <FormField label={x('projects.field.logline')}>
          <Input multiline value={logline} onChange={setLogline} maxLength={1000} />
        </FormField>
        {error && <Banner variant="danger" body={error} />}
      </div>
    </Dialog>
  );
}
