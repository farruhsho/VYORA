import { clsx } from 'clsx';

const SIZE = {
  sm: 'size-6 text-label-sm',
  md: 'size-8 text-label-md',
  lg: 'size-12 text-title-md',
  xl: 'size-18 text-headline-md',
} as const;

/** First character of up to two words. Characters, not code units: an emoji or a conjunct stays whole. */
export function initials(name: string): string {
  const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => segments.segment(word)[Symbol.iterator]().next().value?.segment ?? '')
    .join('')
    .toUpperCase();
}

/** Decoration next to the name, so it has no text of its own for screen readers. */
export function Avatar({ name, size = 'md' }: { name: string; size?: keyof typeof SIZE }) {
  return (
    <span
      aria-hidden
      className={clsx(
        'inline-grid shrink-0 place-items-center rounded-full bg-surface-raised text-fg select-none',
        SIZE[size],
      )}
    >
      {initials(name)}
    </span>
  );
}
