'use client';

import { CircleAlert, CircleCheck, X } from 'lucide-react';
import { clsx } from 'clsx';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '@/i18n/provider';
import { CoinIcon } from './CoinIcon';
import { IconButton } from './IconButton';

export interface ToastOptions {
  message: string;
  variant?: 'neutral' | 'success' | 'error' | 'reward';
  action?: { label: string; onClick: () => void };
  /** Milliseconds. 4 s, or 8 s with an action. */
  duration?: number;
}

interface ToastApi {
  /** Answers with a way to take it away before its time, for example when what it says was seen. */
  show: (toast: ToastOptions) => () => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/**
 * One toast at a time, the others wait. The timer stops while a person points at it or tabs into it (WCAG 2.2.1). From a
 * tablet up it stands at the top: at the bottom it covered the button of the form that a person had just used.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const [queue, setQueue] = useState<(ToastOptions & { id: number })[]>([]);
  const [paused, setPaused] = useState(false);
  const nextId = useRef(0);
  const layer = useRef<HTMLDivElement>(null);

  const close = useCallback((id: number) => {
    setPaused(false);
    setQueue((waiting) => waiting.filter((toast) => toast.id !== id));
  }, []);
  const show = useCallback(
    (toast: ToastOptions) => {
      const id = nextId.current++;
      setQueue((waiting) =>
        waiting.some((other) => other.message === toast.message) ? waiting : [...waiting, { ...toast, id }],
      );
      return () => close(id);
    },
    [close],
  );
  const api = useMemo(() => ({ show }), [show]);
  const current = queue[0];

  useEffect(() => {
    // The top layer keeps the toast above an open dialog. Opening it again moves it to the front.
    const element = layer.current;
    if (!element?.showPopover) return;
    if (element.matches(':popover-open')) element.hidePopover();
    if (current) element.showPopover();
  }, [current]);

  useEffect(() => {
    if (!current || paused) return;
    const timer = setTimeout(() => close(current.id), current.duration ?? (current.action ? 8000 : 4000));
    return () => clearTimeout(timer);
  }, [current, paused, close]);

  return (
    <ToastContext value={api}>
      {children}
      <div
        ref={layer}
        popover="manual"
        className="pointer-events-none fixed inset-x-4 top-auto bottom-[calc(var(--vy-size-tabbar-height)+env(safe-area-inset-bottom)+1rem)] z-(--vy-z-toast) m-0 w-auto justify-center bg-transparent p-0 text-fg open:flex md:top-4 md:bottom-auto"
      >
        {/* The live region stays in the page, only its content changes. */}
        <div role="status" aria-live="polite">
          {current && (
            <div
              key={current.id}
              className="pointer-events-auto flex max-w-md animate-vy-rise-in items-center gap-3 rounded-card border border-line bg-surface-raised py-1 ps-4 pe-1 shadow-e3"
              onPointerEnter={() => setPaused(true)}
              onPointerLeave={() => setPaused(false)}
              onFocus={() => setPaused(true)}
              onBlur={() => setPaused(false)}
              data-testid="app-toast"
            >
              {current.variant === 'success' && (
                <CircleCheck size={20} strokeWidth={1.75} className="shrink-0 text-success" aria-hidden />
              )}
              {current.variant === 'error' && (
                <CircleAlert size={20} strokeWidth={1.75} className="shrink-0 text-danger" aria-hidden />
              )}
              {current.variant === 'reward' && <CoinIcon className="shrink-0 text-coin" />}
              <p
                className={clsx(
                  'min-w-0 py-2.5 text-body-sm [overflow-wrap:anywhere]',
                  current.variant === 'reward' && 'tabular-nums',
                )}
              >
                {current.message}
              </p>
              {current.action && (
                <button
                  type="button"
                  className="min-h-11 shrink-0 rounded-control px-3 text-label-lg text-link hover:bg-hover"
                  onClick={() => {
                    current.action?.onClick();
                    close(current.id);
                  }}
                >
                  {current.action.label}
                </button>
              )}
              <IconButton icon={X} size="sm" label={t('common.dismiss')} onClick={() => close(current.id)} />
            </div>
          )}
        </div>
      </div>
    </ToastContext>
  );
}

export function useToast(): ToastApi {
  const api = use(ToastContext);
  if (!api) throw new Error('useToast needs a ToastProvider');
  return api;
}
