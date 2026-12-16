'use client';

import { MonitorSmartphone } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/ui/EmptyState';
import { useI18n } from '@/i18n/provider';

/** `overlay` of the player after STREAM_LIMIT: another device took the place (BR-1421). */
export function StreamLimit({ onStopOthers }: { onStopOthers: () => Promise<void> }) {
  const { t } = useI18n();
  const [pending, setPending] = useState(false);
  return (
    <div className="grid size-full place-items-center bg-locked">
      <EmptyState
        icon={MonitorSmartphone}
        title={t('player.streamLimitTitle')}
        body={t('player.streamLimitBody')}
        action={{
          label: t('player.stopOthers'),
          loading: pending,
          onClick: () => {
            setPending(true);
            void onStopOthers().finally(() => setPending(false));
          },
        }}
      />
    </div>
  );
}
