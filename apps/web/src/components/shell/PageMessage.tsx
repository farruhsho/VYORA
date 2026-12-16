import { EmptyState, type EmptyStateProps } from '@/components/ui/EmptyState';

/** A whole page that only says one thing: not found, broken. */
export function PageMessage(props: EmptyStateProps) {
  return (
    <div className="grid min-h-[70dvh] place-items-center">
      <EmptyState level={1} {...props} />
    </div>
  );
}
