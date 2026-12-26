'use client';

import { useState, type ReactNode } from 'react';
import { useI18n } from '@/i18n/provider';
import { ConfirmDialog } from './Dialog';

/**
 * A dialog with typed work never closes on one stray press of Escape or beside it: while `dirty`, every way out asks first.
 * Give `close` to the dialog and to its Cancel button, and render `question` beside the dialog. After a save call the own
 * `onClose`: then there is nothing left to lose.
 */
export function useCloseQuestion(
  dirty: boolean,
  onClose: () => void,
): { close: () => void; question: ReactNode } {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  return {
    close: () => (dirty ? setAsking(true) : onClose()),
    question: (
      <ConfirmDialog
        open={asking}
        onClose={() => setAsking(false)}
        onConfirm={onClose}
        title={t('common.unsavedTitle')}
        body={t('common.unsavedBody')}
        confirmLabel={t('common.unsavedConfirm')}
        danger
      />
    ),
  };
}
