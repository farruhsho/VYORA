'use client';

import { Cpu } from 'lucide-react';
import { clsx } from 'clsx';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { useSession } from '@/lib/session/provider';
import { useGpuStatus, useLocalProvider } from './hooks';
import type { GpuState } from './logic';
import { useStudioI18n, type StudioKey } from './messages';

const CHIP: Record<GpuState, { key: StudioKey; tone: string }> = {
  ready: { key: 'gpu.ready', tone: 'bg-success-subtle text-success' },
  down: { key: 'gpu.down', tone: 'bg-danger-subtle text-danger' },
  unconfigured: { key: 'gpu.unconfigured', tone: 'bg-warning-subtle text-warning' },
  missingFiles: { key: 'gpu.missingFiles', tone: 'bg-warning-subtle text-warning' },
  error: { key: 'gpu.error', tone: 'bg-danger-subtle text-danger' },
  unknown: { key: 'gpu.unknown', tone: 'bg-surface-3 text-fg-muted' },
};

/** «GPU: свободен» in the top strip (spec 5). The state of the free connection test, cached 30 s. */
export function GpuChip() {
  const { s } = useStudioI18n();
  const { state, checking } = useGpuStatus();
  const chip = CHIP[state];
  return (
    <span
      role="status"
      className={clsx(
        'inline-flex min-h-7 items-center gap-1.5 rounded-chip px-2.5 text-label-md',
        chip.tone,
      )}
      data-testid="studio-gpu-chip"
      data-state={state}
      aria-label={`${s('gpu.label')}: ${s(chip.key)}`}
    >
      <Cpu size={14} strokeWidth={2} aria-hidden />
      {checking && state === 'unknown' ? s('gpu.checking') : s(chip.key)}
    </span>
  );
}

const STATUS_VARIANT: Record<string, BadgeVariant> = {
  ACTIVE: 'success',
  SANDBOX: 'info',
  AWAITING_CONFIGURATION: 'warning',
  DISABLED: 'neutral',
};

/**
 * The providers of the catalogue (spec 7): the local ComfyUI with «Проверить подключение», and the paid providers, whose
 * key is not set. The server's own text of the test (missing model files, VRAM) is shown as it comes.
 */
export function ProviderStrip() {
  const { s, format } = useStudioI18n();
  const { can } = useSession();
  const { providers, local } = useLocalProvider();
  const gpu = useGpuStatus();
  if (providers.length === 0) return null;
  /** Nobody gave the server the address of ComfyUI: a sentence says it, not the chip and the words of the test. */
  const awaiting = local?.status === 'AWAITING_CONFIGURATION' && gpu.state !== 'ready';
  const others = providers.filter((provider) => provider.id !== local?.id && !provider.isMock);
  const connected = others.filter(({ activeKeyCount }) => activeKeyCount > 0);
  const waiting = others.filter(({ activeKeyCount }) => activeKeyCount === 0);
  return (
    <section
      aria-label={s('provider.title')}
      className="grid gap-3 rounded-card border border-line-subtle bg-surface-1 p-4"
      data-testid="studio-provider-strip"
    >
      {local && (
        <div className="flex flex-wrap items-center gap-3">
          {!awaiting && (
            <>
              <span className="type-title-sm">{local.displayName}</span>
              <GpuChip />
            </>
          )}
          {gpu.test?.ok && gpu.test.latencyMs !== null && (
            <span className="text-caption text-fg-muted">
              {s('provider.connected', { ms: format.number(gpu.test.latencyMs) })}
            </span>
          )}
          {awaiting && <span className="text-body-sm text-fg-muted">{s('provider.awaitingUrl')}</span>}
          {can('ai.registry.edit') && gpu.recheck && (
            <Button
              size="sm"
              label={s('provider.test')}
              loading={gpu.checking}
              onClick={gpu.recheck}
              testId="studio-provider-test"
            />
          )}
          {gpu.test?.message && gpu.state !== 'unconfigured' && (
            <span
              className="w-full text-caption text-fg-muted"
              data-testid="studio-provider-message"
              dir="auto"
            >
              {s('provider.serverSays', { message: gpu.test.message })}
            </span>
          )}
        </div>
      )}
      {connected.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {connected.map((provider) => (
            <li key={provider.id} className="flex items-center gap-1.5">
              <span className="text-label-md">{provider.displayName}</span>
              <Badge variant={STATUS_VARIANT[provider.status] ?? 'neutral'} label={s('provider.keySet')} />
            </li>
          ))}
        </ul>
      )}
      {waiting.length > 0 && (
        <p className="text-caption text-fg-muted">
          {s('provider.keyNotSet', { names: waiting.map(({ displayName }) => displayName).join(', ') })}
        </p>
      )}
    </section>
  );
}
