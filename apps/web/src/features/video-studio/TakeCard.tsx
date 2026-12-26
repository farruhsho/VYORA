'use client';

import type { AiJobSummary, AiResult } from '@platform/contracts';
import { useQuery } from '@tanstack/react-query';
import { Ban, CircleAlert, Clock, RefreshCw, Star, Wallet } from 'lucide-react';
import { clsx } from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { api, keys } from './api';
import {
  FIX_CHECK,
  FIX_KEYS,
  FIX_LIMITS,
  FIX_MONEY,
  fileWaitOf,
  lateCancelOf,
  moneyOf,
  moneyValues,
  sellerOf,
  serverTextOf,
} from './cloud';
import { FixLink } from './FixLink';
import { cardStateOf, clock, isUnfinished, type CardTone } from './logic';
import { useStudioI18n } from './messages';

/** A clock that ticks only while something runs, for «1:12 из ~1:40». */
export function useNow(active: boolean, everyMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [active, everyMs]);
  return now;
}

/** A signed, short-lived URL of an asset from our media origin; never a ComfyUI URL (spec 1.4). */
export function useAccessUrl(assetId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: keys.accessUrl(assetId ?? ''),
    queryFn: ({ signal }) =>
      api.media.createAssetAccessUrl(
        { params: { assetId: assetId! }, body: { disposition: 'INLINE' } },
        { signal },
      ),
    enabled: Boolean(assetId) && enabled,
    staleTime: 4 * 60_000,
    gcTime: 10 * 60_000,
  });
}

/** True once the element came near the screen: a long list of takes must not open every video at once. */
function useSeen<T extends HTMLElement>(wanted: boolean) {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    const element = ref.current;
    if (!wanted || seen || !element) return;
    const observer = new IntersectionObserver(
      (entries) => entries.some((entry) => entry.isIntersecting) && setSeen(true),
      { rootMargin: '200px' },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [wanted, seen]);
  return { ref, seen };
}

const TONE: Record<CardTone, string> = {
  neutral: 'border-line bg-surface-1',
  running: 'border-info bg-info-subtle',
  done: 'border-line bg-surface-1',
  danger: 'border-danger bg-danger-subtle',
  warning: 'border-warning bg-warning-subtle',
  muted: 'border-line-subtle bg-surface-1 opacity-50',
};

const ICON = {
  neutral: Clock,
  danger: CircleAlert,
  warning: RefreshCw,
  muted: Ban,
} as const;

export interface TakeCardProps {
  job: AiJobSummary;
  /** The output of a finished job. */
  result?: AiResult | null;
  takeNo: number;
  /** Position in the queue, for «В очереди · позиция n». */
  position?: number | null;
  /** Seconds one take takes, for «1:12 из ~1:40». */
  etaSec?: number | null;
  active?: boolean;
  /** i18n label of the reject tag kept in this tab. */
  rejectLabel?: string | null;
  onOpen?: () => void;
  onCancel?: () => void;
  onRetry?: () => void;
  /**
   * «Изменить и снять снова»: a paid seller refused the picture or the text, so the same take is not sent again. «Снять снова»:
   * its answer was lost, so a new take is a new decision. Both fill the form, and the button there asks for the price.
   */
  onEdit?: () => void;
  busy?: boolean;
}

/** One take in the takes grid, in every JobStatus state of spec 3.3. */
export function TakeCard({
  job,
  result,
  takeNo,
  position,
  etaSec,
  active,
  rejectLabel,
  onOpen,
  onCancel,
  onRetry,
  onEdit,
  busy,
}: TakeCardProps) {
  const { s, format, locale } = useStudioI18n();
  const running = isUnfinished(job.status) && job.status !== 'UNKNOWN_NEEDS_RECONCILE';
  const now = useNow(running);
  const state = cardStateOf(job, { position: position ?? null, now });
  const [hover, setHover] = useState(false);
  const asset = result?.asset ?? null;
  const video = asset?.kind === 'VIDEO';
  const [failed, setFailed] = useState<{ thumb?: true; still?: true }>({});
  const thumb = failed.thumb ? null : (asset?.thumbnailUrl ?? null);
  // Without a small picture the clip itself is the picture: its first moment, not the whole file.
  const wantsStill = job.status === 'SUCCEEDED' && video && !thumb && !failed.still;
  const { ref, seen } = useSeen<HTMLButtonElement>(wantsStill);
  const clip = useAccessUrl(asset?.id, video && (hover || (wantsStill && seen)));
  const isTest = job.isTest || Boolean(asset?.isTest);
  const seller = sellerOf(job.modelKey);
  // Every paid take is one of HappyWan, so its name says nothing.
  const modelShort = seller ? '' : ((job.modelKey ?? '').split(/[./@]/).filter(Boolean).slice(-1)[0] ?? '');
  const note = fileWaitOf(job) ?? lateCancelOf(job);
  const explained = serverTextOf(job, locale.code) ?? (note ? s(note) : null);
  const statusText = s(state.key, state.values);
  const money = seller ? moneyOf(job) : null;
  const Icon = state.tone in ICON ? ICON[state.tone as keyof typeof ICON] : null;

  return (
    <article
      className={clsx(
        'group relative grid grid-cols-1 gap-1.5 rounded-card border p-1.5 text-start',
        TONE[state.tone],
        active && 'outline-2 -outline-offset-2 outline-accent',
      )}
      data-testid="studio-take-card"
      data-status={job.status}
      aria-label={`${s('takes.takeNo', { n: takeNo })} · ${explained || statusText}`}
    >
      <button
        ref={ref}
        type="button"
        // The clip takes the place of the picture under the finger. A press that began on an element that is gone is no
        // click, so only the button itself is pressed.
        className="relative block aspect-[9/16] w-full overflow-hidden rounded-frame bg-surface-2 text-start focus-visible:outline-2 focus-visible:outline-focus [&_*]:pointer-events-none"
        onClick={onOpen}
        onPointerEnter={() => setHover(true)}
        onPointerLeave={() => setHover(false)}
        onFocus={() => setHover(true)}
        onBlur={() => setHover(false)}
        aria-label={s('takes.open', { n: takeNo })}
        disabled={!onOpen}
      >
        {job.status === 'SUCCEEDED' && asset ? (
          hover && video && clip.data ? (
            <video
              key="play"
              src={clip.data.url}
              className="size-full object-cover"
              autoPlay
              muted
              loop
              playsInline
              aria-hidden
            />
          ) : thumb ? (
            // eslint-disable-next-line @next/next/no-img-element -- signed media thumbnail
            <img
              src={thumb}
              alt=""
              className="size-full object-cover"
              onError={() => setFailed((now) => ({ ...now, thumb: true }))}
            />
          ) : wantsStill && clip.data ? (
            <video
              key="still"
              // The time makes every browser draw a frame, also one that would wait for the first play.
              src={`${clip.data.url}#t=0.1`}
              className="size-full object-cover"
              preload="metadata"
              muted
              playsInline
              aria-hidden
              data-testid="studio-take-still"
              onError={() => setFailed((now) => ({ ...now, still: true }))}
            />
          ) : (
            <span className="grid size-full place-items-center text-caption text-fg-subtle">
              {statusText}
            </span>
          )
        ) : (
          <span className="grid size-full grid-cols-1 content-center justify-items-center gap-2 p-2 text-center text-caption">
            {state.tone === 'running' ? (
              <Spinner size={18} />
            ) : job.status === 'PENDING_APPROVAL' || job.status === 'BLOCKED_BUDGET' ? (
              <Wallet size={18} aria-hidden />
            ) : Icon ? (
              <Icon size={18} aria-hidden />
            ) : null}
            <span className="max-w-full break-words" data-testid="studio-take-status">
              {statusText}
            </span>
            {state.elapsedSec !== null && (
              <span className="tabular-nums text-fg-muted" data-testid="studio-take-elapsed">
                {/* The ETA of the last local estimate says nothing about a seller. */}
                {etaSec && !seller
                  ? s('job.elapsed', { elapsed: clock(state.elapsedSec), eta: clock(etaSec) })
                  : clock(state.elapsedSec)}
              </span>
            )}
            {job.progressPct !== null && job.status === 'RUNNING' && (
              <span className="tabular-nums text-fg-muted">{job.progressPct}%</span>
            )}
          </span>
        )}
        <span className="absolute inset-x-1 top-1 flex flex-wrap gap-1">
          {result?.isSelected && <Badge variant="success" icon={Star} label={s('takes.main')} onMedia />}
          {isTest && <Badge variant="danger" label={s('takes.test')} onMedia />}
          {rejectLabel && <Badge variant="warning" label={rejectLabel} onMedia />}
        </span>
      </button>
      <span className="flex flex-wrap items-center gap-x-1.5 text-caption text-fg-muted">
        <span className="text-label-md text-fg">{s('takes.takeNo', { n: takeNo })}</span>
        {modelShort && <span className="truncate">{modelShort}</span>}
        {result?.seed && !seller && <span>{s('takes.seed', { seed: result.seed })}</span>}
      </span>
      {/* The server's own words can be long and name an address: below the picture nothing cuts them. */}
      {explained && (
        <span className="text-caption [overflow-wrap:anywhere]" data-testid="studio-take-reason">
          {explained}
        </span>
      )}
      {/* «Деньги не списаны» is already a part of the explanation. */}
      {money && !(explained && money.micros === 0) && (
        <span className="text-caption text-fg-muted" data-testid="studio-take-money">
          {s(money.key, moneyValues(money, format.usd))}
        </span>
      )}
      {state.fix === 'keys' && <FixLink fix={FIX_KEYS} />}
      {state.fix === 'limits' && <FixLink fix={FIX_LIMITS} />}
      {state.fix === 'money' && seller && <FixLink fix={FIX_MONEY[seller]} />}
      {state.fix === 'check' && seller && <FixLink fix={FIX_CHECK[seller]} />}
      {(state.fix === 'edit' || state.fix === 'check') && onEdit && (
        <Button
          size="sm"
          variant="secondary"
          label={s(state.fix === 'edit' ? 'job.editAgain' : 'job.shootAgain')}
          onClick={onEdit}
          loading={busy}
        />
      )}
      {(state.canCancel && onCancel) || (state.canRetry && onRetry) ? (
        <span className="flex gap-1">
          {state.canCancel && onCancel && (
            <Button size="sm" variant="ghost" label={s('job.cancel')} onClick={onCancel} loading={busy} />
          )}
          {state.canRetry && onRetry && (
            <Button size="sm" variant="secondary" label={s('job.retry')} onClick={onRetry} loading={busy} />
          )}
        </span>
      ) : null}
    </article>
  );
}
