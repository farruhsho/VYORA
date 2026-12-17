'use client';

import { clsx } from 'clsx';
import Link from 'next/link';
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

export interface TabItem {
  id: string;
  label: string;
  badge?: string;
  disabled?: boolean;
  /** Set it on every item when the tabs change the URL. They become links. */
  href?: string;
}

type TabsVariant = 'underline' | 'segmented' | 'pill' | 'media';

export interface TabsProps {
  items: readonly TabItem[];
  value: string;
  onChange?: (id: string) => void;
  /** `segmented` for 2 to 4 equal options, `pill` for sub-navigation, `media` over a picture. */
  variant?: TabsVariant;
  /** Name of the group for screen readers. */
  label: string;
  /** Content of the selected tab. Leave it out for links. */
  children?: ReactNode;
  /**
   * Content of every tab instead of `children`. All of it is in the HTML, only the selected one is shown: for public
   * pages, whose text a search engine reads without a click.
   */
  panels?: Readonly<Record<string, ReactNode>>;
  /** Classes of the row itself, for example the inner margin of a full-width page. */
  className?: string;
}

const LIST: Record<TabsVariant, string> = {
  underline: 'flex gap-6 border-b border-line-subtle',
  segmented: 'grid auto-cols-fr grid-flow-col rounded-control bg-surface-2 p-1',
  pill: 'flex gap-2',
  media: 'flex gap-5 [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]',
};

function tabClass(variant: TabsVariant, selected: boolean, disabled?: boolean): string {
  return clsx(
    'inline-flex min-h-11 shrink-0 items-center justify-center gap-2 text-label-lg whitespace-nowrap',
    'transition-colors duration-(--vy-duration-base) ease-standard',
    // Inside a scrolling row an outer ring would be cut off.
    'outline-offset-[-2px]!',
    disabled && 'cursor-default opacity-40',
    variant === 'underline' && [
      'border-b-2',
      selected ? 'border-fg text-fg' : 'border-transparent text-fg-muted hover:text-fg',
    ],
    variant === 'segmented' && [
      'min-w-0 rounded-[calc(var(--vy-radius-control)-2px)] px-3',
      selected ? 'bg-surface-raised text-fg shadow-e1' : 'text-fg-muted hover:text-fg',
    ],
    variant === 'media' && [
      'border-b-2 px-1',
      selected
        ? 'border-media-fg text-media-fg'
        : 'border-transparent text-media-fg-muted hover:text-media-fg',
    ],
    variant === 'pill' && [
      'rounded-chip px-4',
      selected
        ? 'bg-surface-inverse text-fg-inverse'
        : 'bg-surface-2 text-fg-muted hover:bg-surface-3 hover:text-fg',
    ],
  );
}

export function Tabs({
  items,
  value,
  onChange,
  variant = 'underline',
  label,
  children,
  panels,
  className,
}: TabsProps) {
  const id = useId();
  const list = useRef<HTMLDivElement>(null);
  const content = (item: TabItem) => (
    <>
      <span className="truncate">{item.label}</span>
      {item.badge && <span className="text-label-sm tabular-nums opacity-70">{item.badge}</span>}
    </>
  );
  const listClass = clsx('no-scrollbar overflow-x-auto', LIST[variant], className);
  const panelId = (item: string) => (panels ? `${id}-panel-${item}` : `${id}-panel`);

  if (items.every((item) => item.href !== undefined)) {
    return (
      <nav aria-label={label} className={listClass}>
        {items.map((item) => (
          <Link
            key={item.id}
            href={item.href!}
            aria-current={item.id === value ? 'page' : undefined}
            className={tabClass(variant, item.id === value)}
          >
            {content(item)}
          </Link>
        ))}
      </nav>
    );
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const enabled = items.filter((item) => !item.disabled);
    const index = enabled.findIndex((item) => item.id === value);
    const rtl = getComputedStyle(event.currentTarget).direction === 'rtl';
    const target = {
      [rtl ? 'ArrowLeft' : 'ArrowRight']: (index + 1) % enabled.length,
      [rtl ? 'ArrowRight' : 'ArrowLeft']: (index - 1 + enabled.length) % enabled.length,
      Home: 0,
      End: enabled.length - 1,
    }[event.key];
    const next = target === undefined ? undefined : enabled[target];
    if (!next) return;
    event.preventDefault();
    onChange?.(next.id);
    list.current?.querySelector<HTMLElement>(`[id="${id}-${next.id}"]`)?.focus();
  };

  return (
    <>
      <div ref={list} role="tablist" aria-label={label} className={listClass} onKeyDown={onKeyDown}>
        {items.map((item) => (
          <button
            key={item.id}
            id={`${id}-${item.id}`}
            type="button"
            role="tab"
            aria-selected={item.id === value}
            aria-controls={children || panels ? panelId(item.id) : undefined}
            // One stop for the Tab key; the arrows move inside the group.
            tabIndex={item.id === value ? 0 : -1}
            disabled={item.disabled}
            className={tabClass(variant, item.id === value, item.disabled)}
            onClick={() => onChange?.(item.id)}
          >
            {content(item)}
          </button>
        ))}
      </div>
      {children && (
        <div
          id={panelId(value)}
          role="tabpanel"
          aria-labelledby={`${id}-${value}`}
          tabIndex={0}
          className="pt-4"
        >
          {children}
        </div>
      )}
      {panels &&
        items.map((item) => (
          <div
            key={item.id}
            id={panelId(item.id)}
            role="tabpanel"
            aria-labelledby={`${id}-${item.id}`}
            hidden={item.id !== value}
          >
            {panels[item.id]}
          </div>
        ))}
    </>
  );
}
