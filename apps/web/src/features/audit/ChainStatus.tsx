'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Banner } from '@/components/ui/Banner';
import { Button } from '@/components/ui/Button';
import { api } from '@/features/economy/api';
import { Failure } from '@/features/economy/parts';
import { useEconomyText } from '@/features/economy/useEconomyText';
import { useI18n } from '@/i18n/provider';
import { useSession } from '@/lib/session/provider';

const CHAIN = ['admin', 'audit', 'chain'] as const;

/** "Verified 06:00 today"; a break is a P0 and stands above the log in red (BR-857). */
export function ChainStatus() {
  const e = useEconomyText();
  const { t, format } = useI18n();
  const { can } = useSession();
  const client = useQueryClient();
  const chain = useQuery({
    queryKey: CHAIN,
    queryFn: ({ signal }) => api.admin.getAuditChain(undefined, { signal }),
  });
  const verify = useMutation({
    mutationFn: () => api.admin.verifyAuditChain(),
    onSuccess: (result) => {
      client.setQueryData(CHAIN, result);
      void client.invalidateQueries({ queryKey: ['admin', 'audit'] });
    },
  });
  // The newest record anyone may read, to say when records were written after the last check.
  const latest = useQuery({
    queryKey: ['admin', 'audit', 'latest'],
    enabled: can('audit.read'),
    queryFn: ({ signal }) => api.admin.listAuditLogs({ query: { limit: 2 } }, { signal }),
  });
  const state = chain.data;
  // A check writes a record of its own; it is not a record the check missed.
  const newest = latest.data?.items.find((item) => item.action !== 'audit.chain.verify')?.occurredAt;
  const isBehind =
    state?.state === 'VERIFIED' &&
    state.checkedAt !== null &&
    newest !== undefined &&
    new Date(newest).getTime() > new Date(state.checkedAt).getTime();
  const label = !state
    ? e('chainLoading')
    : state.state === 'VERIFIED' && state.checkedAt
      ? e('chainVerified', { when: format.date(state.checkedAt, 'dateTime'), n: state.checkedRecords })
      : e(`chain_${state.state}`);
  return (
    <div className="grid gap-3" data-testid="app-audit-chain">
      <div className="flex flex-wrap items-center gap-3">
        <Badge
          icon={ShieldCheck}
          variant={state?.state === 'VERIFIED' ? 'success' : state?.state === 'BROKEN' ? 'danger' : 'neutral'}
          label={label}
        />
        {can('audit.read') && (
          <Button
            variant="secondary"
            label={e('verifyChain')}
            loading={verify.isPending}
            onClick={() => verify.mutate()}
          />
        )}
      </div>
      {isBehind && (
        <p className="max-w-80 text-caption text-fg-muted" data-testid="app-audit-chain-behind">
          {t('staff.chainNewSince')}
        </p>
      )}
      {state?.state === 'BROKEN' && (
        <Banner
          variant="danger"
          title={e('chainBrokenTitle')}
          body={e('chainBrokenBody', { seq: state.brokenAtSeq ?? 0 })}
        />
      )}
      <Failure error={verify.error} />
    </div>
  );
}
