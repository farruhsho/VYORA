'use client';

import { Search, X } from 'lucide-react';
import { clsx } from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/i18n/provider';
import { IconButton } from './IconButton';
import { Spinner } from './Spinner';

export interface SearchBarProps {
  value: string;
  /** Called 250 ms after the last key, and at once on clear and on Enter. */
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
  placeholder: string;
  loading?: boolean;
  /** `filter` is 44 high for staff tables: the smallest target (QUALITY_BAR 2). `page` is 48. */
  variant?: 'page' | 'filter';
  autoFocus?: boolean;
  /** Read out when the results arrive: "24 results". */
  resultText?: string;
}

export function SearchBar({
  value,
  onChange,
  onSubmit,
  placeholder,
  loading,
  variant = 'page',
  autoFocus,
  resultText,
}: SearchBarProps) {
  const { t } = useI18n();
  const [text, setText] = useState(value);
  const [given, setGiven] = useState(value);
  const [committed, setCommitted] = useState(value);
  const input = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  // The owner changed the value (a filter was cleared, the back button): take it over. Our own change comes back here
  // too, possibly later than the next key, and must not undo what was typed meanwhile.
  if (value !== given) {
    setGiven(value);
    if (value !== committed) {
      setCommitted(value);
      setText(value);
    }
  }
  const commit = (next: string) => {
    clearTimeout(timer.current);
    setCommitted(next);
    onChange(next);
  };

  return (
    <form
      role="search"
      className={clsx(
        'flex w-full items-center gap-2 rounded-full border border-line bg-surface-2 ps-4 pe-1 focus-within:outline-2 focus-within:outline-focus',
        variant === 'page' ? 'h-12' : 'h-11',
      )}
      onSubmit={(event) => {
        event.preventDefault();
        commit(text);
        onSubmit?.(text);
        // On a phone the keyboard closes, so the results under it can be seen.
        input.current?.blur();
      }}
    >
      <Search
        size={variant === 'page' ? 20 : 18}
        strokeWidth={1.75}
        className="shrink-0 text-fg-subtle"
        aria-hidden
      />
      <input
        ref={input}
        type="search"
        // Empty: the direction of the page, so the placeholder starts at the right edge in Arabic.
        dir={text === '' ? undefined : 'auto'}
        enterKeyHint="search"
        autoFocus={autoFocus}
        aria-label={placeholder}
        placeholder={placeholder}
        className={clsx(
          'h-full w-full min-w-0 bg-transparent outline-none placeholder:text-fg-subtle [&::-webkit-search-cancel-button]:hidden',
          // 16 px on a phone: iOS Safari zooms the page into a smaller field.
          variant === 'page' ? 'text-[1rem] md:text-body-md' : 'text-body-sm',
        )}
        value={text}
        onChange={(event) => {
          const next = event.target.value;
          setText(next);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => commit(next), 250);
        }}
      />
      {loading && <Spinner size={18} />}
      {text !== '' && (
        <IconButton
          icon={X}
          size="sm"
          label={t('common.clear')}
          onClick={() => {
            setText('');
            commit('');
            input.current?.focus();
          }}
        />
      )}
      <span role="status" className="sr-only">
        {resultText}
      </span>
    </form>
  );
}
