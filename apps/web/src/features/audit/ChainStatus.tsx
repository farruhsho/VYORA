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
  const { format } = useI18n();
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
  const state = chain.data;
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
