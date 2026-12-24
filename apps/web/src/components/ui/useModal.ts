'use client';

import { useEffect, useRef, type RefObject } from 'react';

/**
 * Keeps a native `<dialog>` in step with `open`. `showModal()` gives the top layer, makes the rest of the page inert,
 * keeps the focus inside and returns it to the trigger, so none of that is written by hand.
 */
export function useModal({
  open,
  onClose,
  dismissible = true,
  initialFocus,
}: {
  open: boolean;
  onClose: () => void;
  dismissible?: boolean;
  initialFocus?: RefObject<HTMLElement | null>;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const pressedBackdrop = useRef(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    const trigger = document.activeElement;
    if (!dialog.open) dialog.showModal();
    (initialFocus?.current ?? dialog.querySelector<HTMLElement>('[data-initial-focus]'))?.focus();
    return () => {
      dialog.close();
      // The browser does this too, but not when the trigger was removed and rendered again meanwhile. Like the browser, it
      // leaves the page where it is: the button that closed the window may just have taken it to the next step.
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open, initialFocus]);

  return {
    ref,
    onCancel: (event: React.SyntheticEvent) => {
      if (event.target !== event.currentTarget) return;
      event.preventDefault();
      if (dismissible) onClose();
    },
    // A press that starts inside and ends on the backdrop (selecting text) does not close it.
    onPointerDown: (event: React.PointerEvent) => {
      pressedBackdrop.current = event.target === ref.current;
    },
    onClick: (event: React.MouseEvent) => {
      if (dismissible && pressedBackdrop.current && event.target === ref.current) onClose();
    },
  };
}
