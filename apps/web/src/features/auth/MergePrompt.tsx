'use client';

import type { GuestMergePreview } from '@platform/contracts';
import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Banner } from '@/components/ui/Banner';
import { Dialog } from '@/components/ui/Dialog';
import { asForm } from '@/features/account/request';
import { useI18n } from '@/i18n/provider';
import { track } from '@/lib/analytics/track';
import { apiFor } from '@/lib/api/client';
import { describeError } from '@/lib/api/errors';
import { isCode } from './fields';

const api = apiFor({ users: usersRoutes });

export type MergeOffer = NonNullable<GuestMergePreview['offer']>;

/** BR-750: what this device collected without an account can move into it. Nothing is merged without an answer. */
export function MergePrompt({ offer, onDone }: { offer: MergeOffer; onDone: () => void }) {
  const { t, locale } = useI18n();
  const keep = useRef<HTMLButtonElement>(null);
  const decide = useMutation({
    mutationFn: (accept: boolean) =>
      api.users.mergeGuest({ body: { guestSessionId: offer.guestSessionId, accept } }),
    ...asForm,
    onSuccess: (_, accept) => {
      if (!accept) track('merge_declined', {});
      onDone();
    },
  });
  useEffect(() => track('merge_prompt_shown', {}), []);
  const { episodesInProgress, historyItems, favorites, likes } = offer.counts;
  const parts = [
    // A finished episode is in the history and no longer in progress, so one of the two says it all.
    episodesInProgress > 0
      ? t('auth.mergeProgress', { n: episodesInProgress })
      : historyItems > 0 && t('auth.mergeHistory', { n: historyItems }),
    favorites > 0 && t('auth.mergeFavorites', { n: favorites }),
    likes > 0 && t('auth.mergeLikes', { n: likes }),
  ].filter((part) => part !== false);
  const list = new Intl.ListFormat(locale.code, { type: 'conjunction' }).format(parts);
  // Another account took it, or it ran out: there is nothing left to decide.
  const gone = isCode(decide.error, 'MERGE_NOT_AVAILABLE');

  return (
    <Dialog
      open
      dismissible={false}
      onClose={onDone}
      size="sm"
      title={t('auth.mergeTitle')}
      description={parts.length > 0 ? t('auth.mergeBody', { list }) : t('auth.mergeBodyEmpty')}
      initialFocus={keep}
      testId="app-merge"
      secondaryAction={
        gone
          ? undefined
          : {
              label: t('auth.mergeDecline'),
              onClick: () => !decide.isPending && decide.mutate(false),
              loading: decide.isPending && !decide.variables,
            }
      }
      primaryAction={
        gone
          ? { label: t('common.continue'), onClick: onDone }
          : {
              ref: keep,
              label: t('auth.mergeAccept'),
              onClick: () => !decide.isPending && decide.mutate(true),
              loading: (decide.isPending && decide.variables) || decide.isSuccess,
            }
      }
    >
      {decide.error && (
        <Banner
          variant={gone ? 'info' : 'danger'}
          body={describeError(t, decide.error).message}
          action={gone ? undefined : { size: 'md', label: t('auth.mergeSkip'), onClick: onDone }}
        />
      )}
    </Dialog>
  );
}
