'use client';

import { X } from 'lucide-react';
import { clsx } from 'clsx';
import { useId, useState, type ReactNode, type RefObject } from 'react';
import { useI18n } from '@/i18n/provider';
import { Button, type ButtonProps } from './Button';
import { FormField } from './FormField';
import { IconButton } from './IconButton';
import { Input } from './Input';
import { Select, type SelectOption } from './Select';
import { useModal } from './useModal';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  primaryAction?: ButtonProps;
  secondaryAction?: ButtonProps;
  /** False only for a choice that has to be made, such as new terms. */
  dismissible?: boolean;
  size?: 'sm' | 'md' | 'lg';
  initialFocus?: RefObject<HTMLElement | null>;
  testId?: string;
}

const WIDTH = { sm: 'max-w-sm', md: 'max-w-[35rem]', lg: 'max-w-3xl' } as const;

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  primaryAction,
  secondaryAction,
  dismissible = true,
  size = 'md',
  initialFocus,
  testId = 'app-dialog',
}: DialogProps) {
  const { t } = useI18n();
  const id = useId();
  const modal = useModal({ open, onClose, dismissible, initialFocus });
  return (
    <dialog
      {...modal}
      aria-labelledby={`${id}-title`}
      aria-describedby={description ? `${id}-text` : undefined}
      className={clsx(
        'm-auto w-[calc(100vw-2rem)] rounded-dialog bg-surface-2 p-0 text-fg shadow-e4 open:animate-vy-scale-in',
        WIDTH[size],
      )}
      data-testid={testId}
    >
      {open && (
        <div className="flex max-h-[calc(100dvh-4rem)] flex-col">
          <header className="flex items-start gap-2 ps-6 pe-3 pt-4">
            <h2
              id={`${id}-title`}
              tabIndex={-1}
              data-initial-focus={initialFocus ? undefined : ''}
              className="flex-1 pt-2 type-title-lg"
            >
              {title}
            </h2>
            {dismissible && <IconButton icon={X} size="sm" label={t('common.close')} onClick={onClose} />}
          </header>
          {/* `relative`: a text for screen readers low in the content would make the whole window longer, and it would scroll too. */}
          <div className="relative overflow-y-auto px-6 pt-2 pb-6">
            {description && (
              <div id={`${id}-text`} className="text-body-md text-fg-muted">
                {description}
              </div>
            )}
            {children && <div className={clsx(description && 'mt-5')}>{children}</div>}
          </div>
          {(primaryAction || secondaryAction) && (
            // Two long labels take two rows on a phone: then the main button stands first and both reach the edges.
            <footer className="flex flex-wrap-reverse justify-end gap-3 border-t border-line-subtle px-6 py-4 max-sm:*:grow">
              {secondaryAction && <Button variant="ghost" {...secondaryAction} />}
              {primaryAction && <Button variant="primary" {...primaryAction} />}
            </footer>
          )}
        </div>
      )}
    </dialog>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  body: ReactNode;
  confirmLabel: string;
  /** Red button, and the focus starts on Cancel. */
  danger?: boolean;
  loading?: boolean;
  /** The person types this name before the button works: for things that cannot be undone. */
  typeToConfirm?: string;
  children?: ReactNode;
}

export function ConfirmDialog({ open, ...props }: ConfirmDialogProps) {
  // Mounted per opening, so the typed text starts empty every time.
  return open ? <ConfirmDialogContent {...props} /> : null;
}

function ConfirmDialogContent({
  onClose,
  onConfirm,
  title,
  body,
  confirmLabel,
  danger,
  loading,
  typeToConfirm,
  children,
}: Omit<ConfirmDialogProps, 'open'>) {
  const { t } = useI18n();
  const [typed, setTyped] = useState('');
  const blocked = typeToConfirm !== undefined && typed.trim() !== typeToConfirm;
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!loading}
      title={title}
      description={body}
      size="sm"
      secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: loading }}
      primaryAction={{
        label: confirmLabel,
        variant: danger ? 'danger' : 'primary',
        onClick: onConfirm,
        loading,
        disabled: blocked,
      }}
      testId="app-dialog-confirm"
    >
      {children}
      {typeToConfirm !== undefined && (
        <FormField label={t('common.typeToConfirm', { name: typeToConfirm })}>
          <Input value={typed} onChange={setTyped} autoComplete="off" />
        </FormField>
      )}
    </Dialog>
  );
}

const REASON_MIN = 10;

export interface ReasonDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: { code: string; text: string }) => void;
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  reasons: SelectOption[];
  danger?: boolean;
  loading?: boolean;
}

/** Every staff override needs a reason code and an explanation for the audit log (BR-852). */
export function ReasonDialog({ open, ...props }: ReasonDialogProps) {
  return open ? <ReasonDialogContent {...props} /> : null;
}

function ReasonDialogContent({
  onClose,
  onConfirm,
  title,
  body,
  confirmLabel,
  reasons,
  danger,
  loading,
}: Omit<ReasonDialogProps, 'open'>) {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [text, setText] = useState('');
  const ready = code !== '' && text.trim().length >= REASON_MIN;
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      description={body}
      dismissible={!loading}
      secondaryAction={{ label: t('common.cancel'), onClick: onClose, disabled: loading }}
      primaryAction={{
        label: confirmLabel,
        variant: danger ? 'danger' : 'primary',
        disabled: !ready,
        loading,
        onClick: () => onConfirm({ code, text: text.trim() }),
      }}
      testId="app-dialog-reason"
    >
      <div className="grid gap-4">
        <FormField label={t('common.reasonCode')} required>
          <Select options={reasons} value={code} onChange={setCode} placeholder={t('common.reasonCode')} />
        </FormField>
        <FormField
          label={t('common.reasonText')}
          required
          helper={t('common.reasonHelper', { n: REASON_MIN })}
          counter={{ current: text.length, max: 500 }}
        >
          <Input multiline value={text} onChange={setText} maxLength={500} />
        </FormField>
      </div>
    </Dialog>
  );
}
