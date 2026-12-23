'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { useToast } from '@/components/ui/Toast';
import { useReauth, visibleError } from '@/features/account/useReauth';
import { api } from '@/features/economy/api';
import { FixLink } from '@/features/video-studio/FixLink';
import { describeError } from '@/lib/api/errors';
import { useSession } from '@/lib/session/provider';
import { useScreensI18n } from './messages';

const KEY = 'studio.allow_self_approval';
/** The long list of this tab opens with this one setting found. */
const SETTING = {
  href: `/admin/settings?tab=general&find=${KEY}`,
  key: 'cloud.fix.settings',
} as const;

type Outcome = 'allowed' | 'waiting' | 'locked';

/**
 * Switches the platform setting on, by the same route and rules as the settings screen: the version that was read, a note
 * for the log, and a fresh confirmation of the identity when the server asks for one.
 */
function AllowDialog({ onClose, onDone }: { onClose: () => void; onDone: (outcome: Outcome) => void }) {
  const { x, t } = useScreensI18n();
  const client = useQueryClient();
  const { confirmed, dialog } = useReauth();
  const allow = useMutation({
    mutationFn: () =>
      confirmed(async (): Promise<Outcome> => {
        const { items } = await api.admin.listSettings({ query: {} });
        const setting = items.find(({ key }) => key === KEY);
        if (setting?.value === true) return 'allowed';
        if (!setting?.canEdit) return 'locked';
        const answer = await api.admin.updateSettings({
          body: {
            changes: [{ key: KEY, value: true, expectedVersion: setting.version }],
            dryRun: false,
            note: x('script.allowSelfNote'),
          },
        });
        return answer.outcome === 'PENDING_APPROVAL' ? 'waiting' : 'allowed';
      }),
    onSuccess: async (outcome) => {
      await client.invalidateQueries({ queryKey: ['admin'] });
      if (outcome !== 'locked') onDone(outcome);
    },
  });
  const failure = visibleError(allow.error);
  return (
    <>
      <Dialog
        open
        onClose={onClose}
        dismissible={!allow.isPending}
        size="sm"
        title={x('script.allowSelfTitle')}
        description={x('script.allowSelfBody')}
        secondaryAction={{ label: x('common.cancel'), onClick: onClose, disabled: allow.isPending }}
        primaryAction={{
          label: x('script.allowSelfConfirm'),
          loading: allow.isPending,
          onClick: () => allow.mutate(),
          testId: 'studio-allow-self-confirm',
        }}
        testId="studio-allow-self"
      >
        {failure !== null && failure !== undefined && (
          <Banner variant="danger" body={describeError(t, failure).message} />
        )}
        {allow.data === 'locked' && <FixLink fix={SETTING} />}
      </Dialog>
      {dialog}
    </>
  );
}

/**
 * The way on after SELF_APPROVAL_FORBIDDEN: the owner allows it here, everybody else reads whom to ask. `onAllowed` lets
 * the screen take its refusal away.
 */
export function SelfApprovalHelp({ onAllowed }: { onAllowed?: () => void }) {
  const { x } = useScreensI18n();
  const { can } = useSession();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  if (!can('platform.settings.edit'))
    return <span data-testid="studio-self-approval">{x('script.selfApprovalOther')}</span>;
  return (
    <span className="grid justify-items-start gap-2" data-testid="studio-self-approval">
      {outcome === null ? (
        <>
          {x('script.selfApprovalOwner')}
          <Button
            size="sm"
            label={x('script.allowSelf')}
            onClick={() => setOpen(true)}
            testId="studio-allow-self-open"
          />
        </>
      ) : (
        <span role="status">
          {x(outcome === 'waiting' ? 'script.allowSelfPending' : 'script.allowSelfDone')}
        </span>
      )}
      {open && (
        <AllowDialog
          onClose={() => setOpen(false)}
          onDone={(next) => {
            setOpen(false);
            setOutcome(next);
            if (next !== 'allowed') return;
            toast.show({ variant: 'success', message: x('script.allowSelfDone') });
            onAllowed?.();
          }}
        />
      )}
    </span>
  );
}
