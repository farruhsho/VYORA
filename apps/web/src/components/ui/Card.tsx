import { clsx } from 'clsx';
import type { ReactNode } from 'react';

export interface CardProps {
  title?: string;
  meta?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  selected?: boolean;
  as?: 'section' | 'article' | 'div';
}

/** A quiet surface for a group of things. Not a decoration for every paragraph. */
export function Card({ title, meta, actions, children, selected, as: Tag = 'section' }: CardProps) {
  return (
    <Tag
      className={clsx(
        'rounded-card border bg-(--vy-card-bg) p-(--vy-card-padding)',
        selected ? 'border-accent' : 'border-(--vy-card-border)',
      )}
    >
      {(title || actions) && (
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            {title && <h3 className="type-title-md">{title}</h3>}
            {meta && <p className="mt-0.5 text-body-sm text-fg-muted">{meta}</p>}
          </div>
          {actions}
        </header>
      )}
      {children && <div className={clsx((title || actions) && 'mt-4')}>{children}</div>}
    </Tag>
  );
}
