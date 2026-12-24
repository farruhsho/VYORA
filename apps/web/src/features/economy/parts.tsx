'use client';

import type { AdminReasonCode, IntegrationStatus } from '@platform/contracts';
import { AdminReasonCodeSchema } from '@platform/contracts/dist/generated/enums';
import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { clsx } from 'clsx';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { BESIDE_HELP, HelpTip } from '@/components/ui/HelpTip';
import type { SelectOption } from '@/components/ui/Select';
import { useToast } from '@/components/ui/Toast';
import { useReauth, visibleError } from '@/features/account/useReauth';
import { useI18n } from '@/i18n/provider';
import { ApiError, describeError } from '@/lib/api/errors';
import type { EconomyText } from './text';
import { useEconomyText } from './useEconomyText';

/**
 * A change of the owner: asks for a fresh confirmation when the API wants one and repeats the same call, then reloads
 * what it changed (`invalidate`, and `also` where the same rows are shown, such as the products inside the plans).
 * `dialog` must be rendered.
 */
export function useOwnerChange<A, R>({
  run,
  invalidate,
  also,
  done,
}: {
  run: (args: A) => Promise<R>;
  invalidate: QueryKey;
  also?: QueryKey;
  done?: (result: R, args: A) => string | undefined;
}) {
  const { confirmed, dialog } = useReauth();
  const client = useQueryClient();
  const toast = useToast();
  const mutation = useMutation({
    mutationFn: (args: A) => confirmed(() => run(args)),
    onSuccess: async (result, args) => {
      await Promise.all(
        [invalidate, ...(also ? [also] : [])].map((queryKey) => client.invalidateQueries({ queryKey })),
      );
      const message = done?.(result, args);
      if (message) toast.show({ message, variant: 'success' });
    },
  });
  return { mutation, dialog, failure: visibleError(mutation.error) };
}

/**
 * The refusal of the last attempt in words; nothing after a cancelled confirmation. `explain` replaces the general text
 * of a code where this screen knows what the owner has to do.
 */
export function Failure({ error, explain }: { error: unknown; explain?: Readonly<Record<string, string>> }) {
  const { t } = useI18n();
  if (error === null || error === undefined) return null;
  const own = error instanceof ApiError && explain ? explain[error.code] : undefined;
  return <Banner variant="danger" body={own ?? describeError(t, error).message} />;
}

export const reasonOptions = (e: EconomyText): SelectOption[] =>
  AdminReasonCodeSchema.options.map((value: AdminReasonCode) => ({ value, label: e(`reason_${value}`) }));

const STATUS: Record<IntegrationStatus, BadgeVariant> = {
  AWAITING_CONFIGURATION: 'neutral',
  SANDBOX: 'info',
  ACTIVE: 'success',
  DISABLED: 'warning',
  ERROR: 'danger',
};

/** Connected, test mode, awaiting configuration, switched off or failing. */
export function StatusBadge({ status }: { status: IntegrationStatus }) {
  const e = useEconomyText();
  return <Badge variant={STATUS[status]} label={e(`status_${status}`)} />;
}

/**
 * A titled group of a screen: one heading, an explanation behind the «?» beside it and an action on the right.
 * `bodyVisible` keeps the text under the heading: for facts such as the time of a check, and where it protects money or
 * data (docs/design/SIMPLE_UI.md, rule 4).
 */
export function Section({
  id,
  title,
  body,
  bodyVisible,
  action,
  children,
}: {
  id: string;
  title: string;
  body?: ReactNode;
  bodyVisible?: boolean;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={`${id}-title`} className="grid gap-3" data-testid={`app-section-${id}`}>
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-1">
          <h2
            id={`${id}-title`}
            className={clsx('min-w-0 type-title-md', body && !bodyVisible && BESIDE_HELP)}
          >
            {title}
          </h2>
          {body && !bodyVisible && <HelpTip about={title}>{body}</HelpTip>}
          {body && bodyVisible && (
            <p className="mt-1 max-w-reading basis-full text-body-sm text-fg-muted">{body}</p>
          )}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

/** What a beginner does not need, one press away. The summary says what is inside. */
export function MoreDetails({
  label,
  children,
  testId = 'app-more',
}: {
  label?: string;
  children: ReactNode;
  testId?: string;
}) {
  const { t } = useI18n();
  return (
    <details className="group/more" data-testid={testId}>
      <summary className="flex min-h-11 w-fit max-w-full cursor-pointer list-none items-center gap-2 rounded-control border border-line px-4 py-1.5 text-label-lg hover:bg-hover [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">{label ?? t('nav.more')}</span>
        <ChevronDown
          size={18}
          strokeWidth={1.75}
          className="shrink-0 text-fg-muted transition-transform duration-(--vy-duration-fast) group-open/more:rotate-180 motion-reduce:transition-none"
          aria-hidden
        />
      </summary>
      <div className="mt-4">{children}</div>
    </details>
  );
}
