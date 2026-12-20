'use client';

import { Upload } from 'lucide-react';
import { clsx } from 'clsx';
import { useId, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react';
import { Spinner } from './Spinner';

export type DropzoneRejection = 'type' | 'size' | 'count';

export interface DropzoneProps {
  /** Visible name of the control, for example "Upload a first frame". */
  label: string;
  /** Read out after the label: accepted types and the size limit. */
  hint?: string;
  /** MIME types, for example `['image/png', 'image/jpeg']`. Empty = any. */
  accept?: readonly string[];
  multiple?: boolean;
  /** Largest file in bytes. */
  maxBytes?: number;
  disabled?: boolean;
  /** An upload is running: the control keeps its size, shows a spinner and takes no new file. */
  busy?: boolean;
  onFiles: (files: File[]) => void;
  /** A file that was not taken, with the reason, so the screen can say it. */
  onReject?: (reason: DropzoneRejection, file: File | null) => void;
  /** Replaces the default icon and text inside the area. */
  children?: ReactNode;
  className?: string;
  testId?: string;
}

/**
 * An area to drop files on, and a real button that opens the file picker. The button is in the tab order, so Enter and
 * Space work as with any button; Delete or Backspace are left to the screen. Dropped files are checked against `accept`,
 * `maxBytes` and `multiple` before `onFiles` gets them.
 */
export function Dropzone({
  label,
  hint,
  accept = [],
  multiple = false,
  maxBytes,
  disabled = false,
  busy = false,
  onFiles,
  onReject,
  children,
  className,
  testId,
}: DropzoneProps) {
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();
  const [over, setOver] = useState(false);
  const inert = disabled || busy;

  const take = (list: FileList | File[] | null) => {
    const files = Array.from(list ?? []);
    if (files.length === 0) return;
    if (!multiple && files.length > 1) {
      onReject?.('count', null);
      return;
    }
    const accepted: File[] = [];
    for (const file of files) {
      if (accept.length > 0 && !accept.includes(file.type)) onReject?.('type', file);
      else if (maxBytes !== undefined && file.size > maxBytes) onReject?.('size', file);
      else accepted.push(file);
    }
    if (accepted.length > 0) onFiles(accepted);
  };

  const open = () => {
    if (!inert) input.current?.click();
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setOver(false);
    if (!inert) take(event.dataTransfer?.files ?? null);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    // A native button opens on Enter and Space already; this keeps it working inside forms that catch Enter.
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  };

  return (
    <div
      data-testid={testId}
      data-over={over || undefined}
      onDragOver={(event) => {
        event.preventDefault();
        if (!inert) setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={clsx(
        'relative flex min-h-24 flex-col items-center justify-center gap-2 rounded-card border border-dashed p-4 text-center',
        over ? 'border-accent bg-surface-2' : 'border-line bg-surface-1',
        inert && 'opacity-60',
        className,
      )}
    >
      {children ?? <>{busy ? <Spinner size={20} /> : <Upload size={20} strokeWidth={1.75} aria-hidden />}</>}
      <button
        type="button"
        className="hit-area rounded-control px-2 text-label-lg text-link underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-focus disabled:text-fg-disabled"
        onClick={open}
        onKeyDown={onKeyDown}
        disabled={disabled}
        aria-disabled={busy || undefined}
        aria-busy={busy || undefined}
        aria-describedby={hint ? hintId : undefined}
      >
        {label}
      </button>
      {hint && (
        <span id={hintId} className="text-caption text-fg-subtle">
          {hint}
        </span>
      )}
      <input
        ref={input}
        type="file"
        tabIndex={-1}
        aria-hidden
        className="sr-only"
        accept={accept.join(',') || undefined}
        multiple={multiple}
        disabled={inert}
        onChange={(event) => {
          take(event.target.files);
          // The same file can be chosen again after a refusal.
          event.target.value = '';
        }}
      />
    </div>
  );
}
