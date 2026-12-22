import { CircleCheck, Lock, SearchX, Sparkles, TriangleAlert, WifiOff, type LucideIcon } from 'lucide-react';
import { clsx } from 'clsx';
import { Button, type ButtonProps } from './Button';

export type EmptyStateVariant = 'first-use' | 'no-results' | 'cleared' | 'permission' | 'offline' | 'error';

const ICON: Record<EmptyStateVariant, LucideIcon> = {
  'first-use': Sparkles,
  'no-results': SearchX,
  cleared: CircleCheck,
  permission: Lock,
  offline: WifiOff,
  error: TriangleAlert,
};

export interface EmptyStateProps {
  title: string;
  /** One helpful next step. */
  body: string;
  variant?: EmptyStateVariant;
  icon?: LucideIcon;
  action?: ButtonProps;
  secondaryAction?: ButtonProps;
  /** Support reference of a failed request. */
  reference?: string;
  /** Heading level: `1` when this is the whole page. */
  level?: 1 | 2 | 3;
  compact?: boolean;
}

export function EmptyState({
  title,
  body,
  variant = 'first-use',
  icon,
  action,
  secondaryAction,
  reference,
  level = 2,
  compact,
}: EmptyStateProps) {
  const Icon = icon ?? ICON[variant];
  const Heading = `h${level}` as const;
  return (
    <div
      className={clsx(
        'mx-auto flex max-w-md flex-col items-center px-4 text-center',
        compact ? 'py-8' : 'py-16',
      )}
      role={variant === 'error' ? 'alert' : undefined}
      data-testid={`app-empty-${variant}`}
    >
      <Icon
        size={32}
        strokeWidth={1.75}
        aria-hidden
        className={variant === 'error' ? 'text-danger' : 'text-fg-subtle'}
      />
      <Heading className={clsx('mt-4', level === 1 ? 'type-display-md' : 'type-title-md')}>{title}</Heading>
      <p className="mt-2 text-body-md text-fg-muted">{body}</p>
      {reference && <p className="mt-3 type-mono-md text-fg-subtle select-all">{reference}</p>}
      {(action || secondaryAction) && (
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {/* The only way on from an empty page must not look switched off. An error or a refusal says so instead. */}
          {action && (
            <Button
              variant={variant === 'error' || variant === 'permission' ? undefined : 'primary'}
              {...action}
            />
          )}
          {secondaryAction && <Button variant="ghost" {...secondaryAction} />}
        </div>
      )}
    </div>
  );
}
