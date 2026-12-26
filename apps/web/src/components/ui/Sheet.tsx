'use client';

import { X } from 'lucide-react';
import { clsx } from 'clsx';
import { useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useI18n } from '@/i18n/provider';
import { IconButton } from './IconButton';
import { useModal } from './useModal';

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** `auto` is a bottom sheet on phones and a drawer at the end of the line from 840 px. */
  variant?: 'auto' | 'bottom' | 'side';
  /** Over video: always the dark theme, whatever the page uses. */
  media?: boolean;
  /** Height of the bottom sheet. */
  height?: 'auto' | 'half' | 'full';
  /** Hides the visible title, which then only names the dialog. */
  hideTitle?: boolean;
  dismissible?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  testId?: string;
}

const CLOSE_AFTER = 96;

const BOTTOM =
  'mx-auto mt-auto mb-0 w-full max-w-xl rounded-t-sheet max-h-[min(92dvh,56rem)] open:animate-sheet-up';
const SIDE_MD =
  'md:ms-auto md:me-0 md:my-0 md:h-dvh md:max-h-none md:w-[27.5rem] md:max-w-none md:rounded-none md:border-s md:border-line-subtle md:open:animate-sheet-side';

export function Sheet({
  open,
  onClose,
  title,
  variant = 'auto',
  media,
  height = 'auto',
  hideTitle,
  dismissible = true,
  children,
  footer,
  testId = 'app-sheet',
}: SheetProps) {
  const { t } = useI18n();
  const id = useId();
  const modal = useModal({ open, onClose, dismissible });
  const drag = useRef<number | null>(null);
  const [offset, setOffset] = useState(0);

  // Dragging is an extra. The close button and Escape do the same (WCAG 2.5.7).
  const end = (event: PointerEvent) => {
    const distance = drag.current === null ? 0 : event.clientY - drag.current;
    drag.current = null;
    setOffset(0);
    if (distance > CLOSE_AFTER) onClose();
  };

  return (
    <dialog
      {...modal}
      aria-labelledby={`${id}-title`}
      data-theme={media ? 'dark' : undefined}
      data-surface={media ? 'media' : undefined}
      data-testid={testId}
      className={clsx(
        'overflow-hidden bg-surface-2 p-0 text-fg shadow-e4',
        variant !== 'side' && BOTTOM,
        variant === 'auto' && SIDE_MD,
        variant === 'side' &&
          'my-0 ms-auto me-0 h-dvh max-h-none w-full max-w-[27.5rem] border-s border-line-subtle open:animate-sheet-side',
        variant !== 'side' && height === 'half' && 'max-md:h-[55dvh]',
        variant !== 'side' && height === 'full' && 'max-md:h-[92dvh]',
      )}
      style={offset > 0 ? { transform: `translateY(${offset}px)`, animation: 'none' } : undefined}
    >
      {open && (
        <div className="flex h-full max-h-[inherit] flex-col">
          {variant !== 'side' && dismissible && (
            <div
              className={clsx(
                'flex shrink-0 cursor-grab touch-none justify-center pt-3 pb-1',
                variant === 'auto' && 'md:hidden',
              )}
              onPointerDown={(event) => {
                drag.current = event.clientY;
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerMove={(event) =>
                drag.current !== null && setOffset(Math.max(0, event.clientY - drag.current))
              }
              onPointerUp={end}
              onPointerCancel={() => {
                drag.current = null;
                setOffset(0);
              }}
              aria-hidden
            >
              <span className="h-1 w-9 rounded-full bg-line-strong" />
            </div>
          )}
          <header
            className={clsx(
              'flex shrink-0 items-center gap-2 ps-6 pe-3',
              hideTitle ? 'h-0' : 'min-h-14 py-1.5',
            )}
          >
            <h2
              id={`${id}-title`}
              tabIndex={-1}
              data-initial-focus=""
              title={hideTitle ? undefined : title}
              className={hideTitle ? 'sr-only' : 'line-clamp-2 min-w-0 flex-1 type-title-lg'}
            >
              {title}
            </h2>
            {dismissible && (
              <span className={clsx(hideTitle && 'absolute end-3 top-3 z-1')}>
                <IconButton icon={X} size="sm" label={t('common.close')} onClick={onClose} />
              </span>
            )}
          </header>
          {/* A bar that sticks to the lower edge would stop at the padding. `--sheet-end` lets it reach the edge. */}
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-(--sheet-end) [--sheet-end:1.5rem] has-data-price-bar:scroll-pb-28">
            {children}
          </div>
          {footer && (
            <footer className="shrink-0 border-t border-line-subtle px-6 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
              {footer}
            </footer>
          )}
        </div>
      )}
    </dialog>
  );
}
