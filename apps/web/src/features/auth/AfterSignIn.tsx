'use client';

import { usersRoutes } from '@platform/contracts/dist/routes/users.routes';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { authPaths } from './addresses';
import { MergePrompt, type MergeOffer } from './MergePrompt';
import { StepTitle } from './parts';

const api = apiFor({ users: usersRoutes });
/** The person is signed in and waits. A slow answer to these questions must not hold the page back. */
const PATIENCE = { timeoutMs: 8000 };

/**
 * Between the sign-in and the page the person wanted (NAVIGATION 8): keep the progress of this device, then an account
 * that is suspended or waits for new terms. When one of these questions cannot be answered, the page opens anyway: its
 * own guard asks again.
 */
export function AfterSignIn({ next, summary }: { next: string; summary?: { title: string; body: string } }) {
  const { t, path } = useI18n();
  const [offer, setOffer] = useState<MergeOffer | null>(null);
  const [leaving, setLeaving] = useState(false);
  const proceed = useRef<HTMLButtonElement>(null);
  const answered = useRef(false);
  // BR-750: the question comes before the next page, so leaving waits for the answer to "is there anything to keep?".
  const preview = useRef<Promise<MergeOffer | null>>(Promise.resolve(null));

  const leave = useCallback(async () => {
    setLeaving(true);
    const found = await preview.current;
    if (found && !answered.current) {
      setOffer(found);
      setLeaving(false);
      return;
    }
    const me = await api.users.getMe(undefined, PATIENCE).catch(() => null);
    const target =
      me?.status === 'SUSPENDED'
        ? path(authPaths.suspended)
        : me?.status === 'PENDING_DELETION'
          ? path('/settings/account')
          : me?.pendingDocuments.some((document) => document.blocking)
            ? path(authPaths.acceptLegal(next))
            : next;
    // A full load: the new page starts with the new session and without any answer of the old one.
    window.location.assign(target);
  }, [next, path]);

  const waits = summary !== undefined;
  useEffect(() => {
    const controller = new AbortController();
    const found = api.users.previewGuestMerge(undefined, { ...PATIENCE, signal: controller.signal }).then(
      (answer) => answer.offer,
      () => null,
    );
    preview.current = found;
    void found.then((offered) => {
      if (controller.signal.aborted) return;
      if (offered) setOffer(offered);
      else if (!waits) void leave();
    });
    return () => controller.abort();
  }, [leave, waits]);

  // The dialog had the focus and gives it back to nobody, because nothing on the page opened it.
  useEffect(() => {
    if (!offer && answered.current) proceed.current?.focus();
  }, [offer]);

  return (
    <>
      {summary && (
        <div className="grid gap-6">
          <StepTitle title={summary.title} body={summary.body} announce />
          {/* One Lumen button at a time: while the question is open, its answer is the next step. */}
          {!offer && (
            <Button
              ref={proceed}
              variant="primary"
              size="lg"
              fullWidth
              label={t('common.continue')}
              loading={leaving}
              onClick={() => void leave()}
            />
          )}
        </div>
      )}
      {offer && (
        <MergePrompt
          offer={offer}
          onDone={() => {
            answered.current = true;
            if (waits) setOffer(null);
            else void leave();
          }}
        />
      )}
    </>
  );
}
