'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';
import { useI18n } from '@/i18n/provider';
import { describeError } from '@/lib/api/errors';

const UNDO_MS = 6000;

interface Removal {
  ids: readonly string[];
  text: string;
  /** The row that had the focus is gone, so the focus goes on to "Undo". A pointer needs no such help. */
  byKeyboard: boolean;
}

/**
 * Takes rows away at once and tells the API after the time for "Undo": a removed history entry cannot be put back
 * (contract of `deleteHistoryItem`). The request is also sent when the person leaves the page or removes the next row.
 */
export function useRemoval({
  send,
  onRemoved,
  track,
}: {
  send: (id: string, init: { keepalive: boolean }) => Promise<unknown>;
  /** The API knows about it: take the rows out of the cached list. */
  onRemoved: (ids: readonly string[]) => void;
  /** Notes the decision. An undone removal was none. */
  track?: (id: string) => void;
}): {
  remove: (ids: readonly string[], text: string) => void;
  isHidden: (id: string) => boolean;
  bar: ReactNode;
} {
  const { t } = useI18n();
  const toast = useToast();
  const [waiting, setWaiting] = useState<Removal | null>(null);
  const [sent, setSent] = useState<readonly string[]>([]);
  const open = useRef<Removal | null>(null);
  const latest = useRef({ send, onRemoved, track, t, toast });
  useEffect(() => {
    latest.current = { send, onRemoved, track, t, toast };
  });

  const flush = useCallback((keepalive = false) => {
    const removal = open.current;
    if (!removal) return;
    open.current = null;
    setWaiting(null);
    setSent((ids) => [...ids, ...removal.ids]);
    const { send, onRemoved, track, t, toast } = latest.current;
    if (track) removal.ids.forEach(track);
    void Promise.allSettled(removal.ids.map((id) => send(id, { keepalive }))).then((results) => {
      onRemoved(removal.ids.filter((_, index) => results[index]!.status === 'fulfilled'));
      // What failed comes back into the list, with the reason.
      setSent((ids) => ids.filter((id) => !removal.ids.includes(id)));
      const failed = results.find((result) => result.status === 'rejected');
      if (failed) toast.show({ variant: 'error', message: describeError(t, failed.reason).message });
    });
  }, []);

  useEffect(() => {
    const leave = () => flush(true);
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      flush(true);
    };
  }, [flush]);

  const remove = useCallback(
    (ids: readonly string[], text: string) => {
      flush();
      open.current = {
        ids,
        text,
        byKeyboard: document.activeElement?.matches(':focus-visible') ?? false,
      };
      setWaiting(open.current);
    },
    [flush],
  );

  const isHidden = (id: string) => sent.includes(id) || waiting?.ids.includes(id) === true;
  const bar = (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--vy-size-tabbar-height)+env(safe-area-inset-bottom)+1rem)] z-(--vy-z-toast) flex justify-center px-4 lg:bottom-8"
    >
      {waiting && (
        <UndoBar
          key={waiting.ids.join()}
          removal={waiting}
          onTimeout={() => flush()}
          onUndo={() => {
            open.current = null;
            setWaiting(null);
          }}
        />
      )}
    </div>
  );
  return { remove, isHidden, bar };
}

/** The time stops while the bar is pointed at or has the focus (WCAG 2.2.1). */
function UndoBar({
  removal,
  onTimeout,
  onUndo,
}: {
  removal: Removal;
  onTimeout: () => void;
  onUndo: () => void;
}) {
  const { t } = useI18n();
  const [paused, setPaused] = useState(false);
  const timeout = useRef(onTimeout);
  useEffect(() => {
    timeout.current = onTimeout;
  });
  useEffect(() => {
    if (paused) return;
    const timer = setTimeout(() => timeout.current(), UNDO_MS);
    return () => clearTimeout(timer);
  }, [paused]);
  return (
    <div
      className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-card border border-line bg-surface-raised py-1 ps-4 pe-1 shadow-e3"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <p className="min-w-0 flex-1 text-body-md">{removal.text}</p>
      <Button variant="ghost" label={t('account.undo')} autoFocus={removal.byKeyboard} onClick={onUndo} />
    </div>
  );
}
