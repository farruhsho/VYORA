'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

const DELAY = 500;

/**
 * Repeats the name of an icon button for people who use a pointer or the keyboard. It is hidden from screen readers,
 * which already read that name, so it must never hold information of its own. Escape closes it (WCAG 1.4.13).
 */
export function Tooltip({
  text,
  disabled,
  children,
}: {
  text: string;
  disabled?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const hide = () => {
    clearTimeout(timer.current);
    setOpen(false);
  };
  const showLater = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), DELAY);
  };

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (disabled) return children;
  return (
    <span
      className="relative inline-flex"
      onPointerEnter={(event) => event.pointerType === 'mouse' && showLater()}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(event) => event.target.matches(':focus-visible') && showLater()}
      onBlur={hide}
    >
      {children}
      {open && (
        <span
          aria-hidden
          className="absolute top-full left-1/2 z-(--vy-z-tooltip) -translate-x-1/2 pt-1.5 whitespace-nowrap"
        >
          <span className="block animate-vy-fade-in rounded-control bg-surface-inverse px-2 py-1 text-label-md text-fg-inverse shadow-e2">
            {text}
          </span>
        </span>
      )}
    </span>
  );
}
