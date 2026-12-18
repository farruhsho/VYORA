'use client';

import type { CheckoutSession } from '@platform/contracts';
import { newIdempotencyKey } from '@platform/contracts/dist/client';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { asForm } from '@/features/account/request';
import { ApiError, isTransient } from '@/lib/api/errors';
import { goToBank, rememberReturn, type CheckoutReturn } from './checkout';

/** The payment page of the bank cannot be opened from this site yet: its address is not allowed (checkout.ts). */
const BANK_PAGE_BLOCKED = new ApiError({
  code: 'INTEGRATION_AWAITING_CONFIGURATION',
  message: 'The Content-Security-Policy refused the form of the bank',
  status: 0,
  routeId: 'monetization.goToBank',
});

/**
 * Opens one checkout and leaves for the bank. The same order keeps its idempotency key until the server gave a final
 * answer, so a second click, a retry after a lost connection and a reload send one order to the bank (BR-354); another
 * pack, plan or way to pay is another order.
 */
export function useCheckout<Body extends object>(
  send: (body: Body, idempotencyKey: string) => Promise<CheckoutSession>,
  back: CheckoutReturn,
) {
  const last = useRef<{ order: string; key: string }>(null);
  const keyFor = (body: Body) => {
    const order = JSON.stringify(body);
    if (last.current?.order !== order) last.current = { order, key: newIdempotencyKey() };
    return last.current.key;
  };
  // A second click lands before the button shows that it is busy.
  const running = useRef(false);
  const [blocked, setBlocked] = useState(false);
  const checkout = useMutation({
    ...asForm,
    mutationFn: (body: Body) => send(body, keyFor(body)),
    onSuccess: (session) => {
      rememberReturn(session.id, back);
      // The order stays with its key: once the bank is allowed, the next press opens the same one.
      goToBank(session, () => {
        running.current = false;
        setBlocked(true);
      });
    },
    onError: (error) => {
      running.current = false;
      if (!isTransient(error)) last.current = null;
    },
  });

  const { reset: forget } = checkout;
  const reset = () => {
    running.current = false;
    setBlocked(false);
    forget();
  };
  // Back from the bank with the Back button, the page comes out of the cache as it was left: busy.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      running.current = false;
      forget();
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, [forget]);

  return {
    /** `onError` runs after the failure is on the page, for the latest press only. */
    start: (body: Body, onError?: (error: Error) => void) => {
      if (running.current) return;
      running.current = true;
      setBlocked(false);
      checkout.mutate(body, { onError });
    },
    /** True from the click until the page of the bank opens. */
    busy: (checkout.isPending || checkout.isSuccess) && !blocked,
    error: checkout.error ?? (blocked ? BANK_PAGE_BLOCKED : null),
    reset,
  };
}
