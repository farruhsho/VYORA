'use client';

import type { Me } from '@platform/contracts';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { FormField, focusFirstError } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { StepError } from '@/features/auth/parts';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { SESSION_KEY } from '@/lib/session/provider';
import { asForm } from './request';

const api = apiFor({ users: usersRoutes });
const MAX = 50;

export function EditProfile({ me, onClose }: { me: Me; onClose: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const client = useQueryClient();
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const [name, setName] = useState(me.displayName);
  const [checked, setChecked] = useState(false);
  const save = useMutation({
    ...asForm,
    mutationFn: (displayName: string) => api.users.updateMe({ body: { displayName } }),
    onSuccess: (saved) => {
      track('profile_edit_save', {});
      client.setQueryData(SESSION_KEY, { kind: 'user', me: saved });
      toast.show({ variant: 'success', message: t('account.saved') });
      onClose();
    },
  });
  const clean = name.trim();

  return (
    <Sheet
      open
      onClose={onClose}
      title={t('account.editProfile')}
      footer={
        <Button
          type="submit"
          form={formId}
          variant="primary"
          size="lg"
          fullWidth
          label={t('common.save')}
          loading={save.isPending}
        />
      }
    >
      <form
        ref={form}
        id={formId}
        noValidate
        className="grid gap-4"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          setChecked(true);
          if (!clean) focusFirstError(form.current);
          else if (clean === me.displayName) onClose();
          else if (!save.isPending) save.mutate(clean);
        }}
      >
        <StepError error={save.error} />
        <FormField
          label={t('account.name')}
          helper={t('account.nameHelp')}
          error={checked && !clean ? t('account.nameMissing') : undefined}
          counter={{ current: name.length, max: MAX }}
        >
          <Input name="name" autoComplete="nickname" maxLength={MAX} value={name} onChange={setName} />
        </FormField>
      </form>
    </Sheet>
  );
}
