'use client';

import type { ModerationActionType, ModerationCaseDetail, ModerationDecideRequest } from '@platform/contracts';
import { useRef, useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Dialog } from '@/components/ui/Dialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Failure, useOwnerChange } from '@/features/economy/parts';
import { useI18n } from '@/i18n/provider';
import { newId } from '@/lib/utils/id';
import { api, trustKeys } from './api';
import { APPLICABLE, AWAITING_RULES, actionText } from './labels';

export const GROUND = { min: 3, max: 200 } as const;
export const FACTS = { min: 20, max: 4000 } as const;
const NOTES_MAX = 2000;

/**
 * A decision with its statement of reasons (BR-1312). Only the measures this build applies can be chosen; the others are
 * shown, switched off, with the reason, because they change paid access or accounts and wait for the founder's rules.
 */
export function DecideDialog({
  detail,
  onClose,
  onDone,
}: {
  detail: ModerationCaseDetail;
  onClose: () => void;
  onDone: (next: ModerationCaseDetail) => void;
}) {
  const { t } = useI18n();
  const [action, setAction] = useState<ModerationActionType>('NONE');
  const [ground, setGround] = useState('');
  const [facts, setFacts] = useState('');
  const [notes, setNotes] = useState('');
  const key = useRef(newId());
  const change = useOwnerChange({
    run: (body: ModerationDecideRequest) =>
      api.moderation.decideCase({ params: { caseId: detail.id }, body, idempotencyKey: key.current }),
    invalidate: trustKeys.cases,
    done: () => t('trust.decided'),
  });
  const warnNeedsOwner = action === 'WARN' && detail.owner === null;
  const ready =
    ground.trim().length >= GROUND.min && facts.trim().length >= FACTS.min && !warnNeedsOwner && APPLICABLE.includes(action);
  const submit = () => {
    if (!ready) return;
    const body = {
      action: action as 'NONE' | 'WARN',
      ground: ground.trim(),
      facts: facts.trim(),
      ...(notes.trim() ? { notes: notes.trim() } : {}),
    };
    change.mutation.mutate(body, { onSuccess: onDone });
  };
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!change.mutation.isPending}
        title={t('trust.decideTitle')}
        description={t('trust.decideBody')}
        secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: change.mutation.isPending }}
        primaryAction={{
          label: t('trust.decideConfirm', { action: actionText(t, action) }),
          variant: action === 'NONE' ? 'primary' : 'danger',
          disabled: !ready,
          loading: change.mutation.isPending,
          onClick: submit,
        }}
        testId="app-case-decide"
      >
        <div className="grid gap-4">
          <FormField label={t('trust.measure')} required>
            <Select
              value={action}
              onChange={(next) => setAction(next as ModerationActionType)}
              options={[
                ...APPLICABLE.map((value) => ({
                  value,
                  label: actionText(t, value),
                  description: t(`trust.actionHelp_${value}` as 'trust.actionHelp_NONE'),
                })),
                ...AWAITING_RULES.map((value) => ({
                  value,
                  label: actionText(t, value),
                  description: t('trust.awaitingRules'),
                  disabled: true,
                })),
              ]}
              testId="app-case-measure"
            />
          </FormField>
          {warnNeedsOwner && <Banner variant="warning" body={t('trust.warnNoOwner')} />}
          <FormField
            label={t('trust.ground')}
            required
            helper={t('trust.groundHelper')}
            counter={{ current: ground.length, max: GROUND.max }}
          >
            <Input value={ground} onChange={setGround} maxLength={GROUND.max} />
          </FormField>
          <FormField
            label={t('trust.facts')}
            required
            helper={t('trust.factsHelper', { n: FACTS.min })}
            counter={{ current: facts.length, max: FACTS.max }}
          >
            <Input multiline value={facts} onChange={setFacts} maxLength={FACTS.max} />
          </FormField>
          <FormField label={t('trust.notes')} helper={t('trust.notesHelper')} counter={{ current: notes.length, max: NOTES_MAX }}>
            <Input multiline value={notes} onChange={setNotes} maxLength={NOTES_MAX} />
          </FormField>
          <Failure
            error={change.failure}
            explain={{
              INVALID_STATE: t('trust.decideInvalidState'),
              SELF_TARGET_FORBIDDEN: t('trust.decideSelf'),
              FEATURE_DISABLED: t('trust.awaitingRules'),
            }}
          />
        </div>
      </Dialog>
      {change.dialog}
    </>
  );
}
