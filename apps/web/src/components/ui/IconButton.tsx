import type { LucideIcon } from 'lucide-react';
import { clsx } from 'clsx';
import Link from 'next/link';
import type { MouseEvent, Ref } from 'react';
import { Spinner } from './Spinner';
import { Tooltip } from './Tooltip';

export interface IconButtonProps {
  icon: LucideIcon;
  /** Accessible name and tooltip. For a toggle it stays the same in both states ("Like"). */
  label: string;
  /**
   * `media` lies over video, `rail` is the action column of the player with a count below, `player` stands in the row of
   * controls under a film.
   */
  variant?: 'standard' | 'tonal' | 'media' | 'rail' | 'player';
  size?: 'sm' | 'md' | 'lg';
  /** Makes it a toggle button. The icon is filled while it is on. */
  selected?: boolean;
  selectedClassName?: string;
  /** A filled sign that is not a toggle: play and pause. */
  solid?: boolean;
  /** Already formatted: "12.4K". */
  count?: string;
  /** Full text for the count: "12,400 likes". */
  countLabel?: string;
  /** Text under the icon of a `rail` button without a count. */
  caption?: string;
  badge?: boolean | number;
  /** Turns the icon around in right-to-left languages. Only for arrows. */
  directional?: boolean;
  disabled?: boolean;
  loading?: boolean;
  href?: string;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  expanded?: boolean;
  controls?: string;
  hasPopup?: 'dialog' | 'menu' | 'listbox';
  ref?: Ref<HTMLButtonElement>;
  testId?: string;
}

const ICON = { sm: 20, md: 24, lg: 28 } as const;

export function IconButton({
  icon: Icon,
  label,
  variant = 'standard',
  size = 'md',
  selected,
  selectedClassName,
  solid,
  count,
  countLabel,
  caption,
  badge,
  directional,
  disabled,
  loading,
  href,
  onClick,
  expanded,
  controls,
  hasPopup,
  ref,
  testId,
}: IconButtonProps) {
  const media = variant === 'media' || variant === 'rail' || variant === 'player';
  const className = clsx(
    'relative inline-flex shrink-0 flex-col items-center justify-center rounded-full',
    'transition-colors duration-(--vy-duration-fast) ease-standard',
    media ? 'text-media-icon' : 'text-fg',
    variant === 'rail'
      ? 'group/rail min-w-12'
      : variant === 'standard' || variant === 'tonal'
        ? 'size-11'
        : 'size-12',
    variant === 'media' && 'bg-black/32 hover:bg-black/48',
    // Six of them fit the smallest phone.
    variant === 'player' && 'hover:bg-black/32 active:bg-black/48 max-[22em]:w-11',
    variant === 'standard' && 'hover:bg-hover active:bg-pressed',
    variant === 'tonal' && 'bg-surface-3 hover:bg-surface-raised',
    disabled && 'pointer-events-none opacity-40',
  );
  const icon = loading ? (
    <Spinner size={ICON[size]} />
  ) : (
    <Icon
      size={variant === 'rail' ? 26 : ICON[size]}
      strokeWidth={1.75}
      aria-hidden
      className={clsx(
        directional && 'flip-rtl',
        (selected || solid) && 'fill-current',
        selected && selectedClassName,
        media && 'drop-shadow-[0_1px_2px_rgb(0_0_0/0.6)]',
      )}
    />
  );
  const text = count ?? caption;
  const content = (
    <>
      {variant === 'rail' ? (
        // A bare glyph over the film, as in a feed of short videos: no disc behind it, only a shadow to read it on light.
        <span className="grid size-12 place-items-center rounded-full transition-transform duration-(--vy-duration-fast) group-active/rail:scale-90">
          {icon}
        </span>
      ) : (
        icon
      )}
      {variant === 'rail' && text && (
        <span
          className="-mt-1.5 text-caption font-semibold tabular-nums drop-shadow-[0_1px_2px_rgb(0_0_0/0.8)]"
          aria-hidden
        >
          {text}
        </span>
      )}
      {badge !== undefined && badge !== false && badge !== 0 && (
        <span
          className={clsx(
            'absolute rounded-full bg-accent text-fg-on-accent ring-2 ring-base',
            badge === true
              ? 'end-2.5 top-2.5 size-2'
              : 'end-0.5 top-0.5 min-w-5 px-1 text-center text-label-sm tabular-nums',
          )}
          aria-hidden
        >
          {badge === true ? null : badge > 99 ? '99+' : badge}
        </span>
      )}
    </>
  );
  const name = countLabel ? `${label}, ${countLabel}` : label;

  return (
    <Tooltip text={label} disabled={variant === 'rail' && Boolean(caption)}>
      {href !== undefined ? (
        <Link href={href} className={className} aria-label={name} onClick={onClick} data-testid={testId}>
          {content}
        </Link>
      ) : (
        <button
          ref={ref}
          type="button"
          className={className}
          aria-label={name}
          aria-pressed={selected}
          aria-expanded={expanded}
          aria-controls={controls}
          aria-haspopup={hasPopup}
          aria-busy={loading || undefined}
          disabled={disabled}
          onClick={(event) => {
            if (!loading) onClick?.(event);
          }}
          data-testid={testId}
        >
          {content}
        </button>
      )}
    </Tooltip>
  );
}
