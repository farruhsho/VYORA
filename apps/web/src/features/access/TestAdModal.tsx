'use client';

import { FlaskConical, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { useModal } from '@/components/ui/useModal';
import { useI18n } from '@/i18n/provider';

/** How long the TEST ad plays. The server counts it only after 10 s on screen (test-ad-network.ts of the backend). */
export const TEST_AD_SECONDS = 12;

export type TestAdPhase = 'PLAYING' | 'CHECKING' | 'FAILED';

export interface TestAdModalProps {
  open: boolean;
  phase: TestAdPhase;
  /** "Episode 2" or the title of the film: what the ad opens. */
  target: string;
  /** Shown when `phase` is FAILED. */
  failure?: string;
  /** The ad played to its end: report it EARNED and wait for the proof of the server. */
  onEnded: () => void;
  /** Closed before the end (DISMISSED), or closed after a failure. */
  onClose: () => void;
}

/**
 * The TEST ad of a development stand (network TEST_WEB). It says in big letters that it is a test, plays a countdown
 * that cannot be skipped, and only then lets the server prove it. No real ad is shown and nobody is paid. Closing it
 * before the end opens nothing.
 */
export function TestAdModal({ open, phase, target, failure, onEnded, onClose }: TestAdModalProps) {
  const { t } = useI18n();
  const modal = useModal({ open, onClose, dismissible: phase !== 'CHECKING' });
  const left = useCountdown(open && phase === 'PLAYING', TEST_AD_SECONDS, onEnded);
  const done = TEST_AD_SECONDS - left;

  return (
    <dialog
      {...modal}
      aria-labelledby="test-ad-title"
      aria-describedby="test-ad-text"
      data-testid="app-test-ad"
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-black p-0 text-white backdrop:bg-black"
    >
      <div className="relative flex h-full flex-col items-center justify-center gap-6 overflow-hidden px-6 text-center">
        {/* A slow drift of colour, so it is clearly a placeholder and not a frame of a film. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-60 motion-safe:animate-pulse"
          style={{
            background:
              'radial-gradient(60% 45% at 30% 30%, rgb(255 170 60 / 0.35), transparent 70%), radial-gradient(55% 40% at 70% 70%, rgb(120 90 255 / 0.35), transparent 70%)',
          }}
        />
        <div className="relative grid justify-items-center gap-3">
          <span className="inline-flex items-center gap-2 rounded-full border-2 border-white px-4 py-1.5 text-sm font-bold uppercase tracking-[0.2em]">
            <FlaskConical size={18} aria-hidden />
            {t('access.testAdBadge')}
          </span>
          <h2 id="test-ad-title" className="text-4xl font-black uppercase leading-tight tracking-wide sm:text-6xl">
            {t('access.testAdTitle')}
          </h2>
          <p id="test-ad-text" className="max-w-md text-base text-white/80">
            {t('access.testAdBody', { target })}
          </p>
        </div>

        <div className="relative grid w-full max-w-sm gap-3" role="status" aria-live="polite">
          {phase === 'PLAYING' && (
            <>
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full rounded-full bg-white transition-[width] duration-200 ease-linear"
                  style={{ width: `${(done / TEST_AD_SECONDS) * 100}%` }}
                />
              </div>
              <p className="text-lg tabular-nums" data-testid="app-test-ad-countdown">
                {t('access.testAdCountdown', { n: left, target })}
              </p>
            </>
          )}
          {phase === 'CHECKING' && (
            <p className="inline-flex items-center justify-center gap-3 text-lg">
              <Spinner size={22} />
              {t('access.testAdChecking')}
            </p>
          )}
          {phase === 'FAILED' && (
            <p className="text-lg" data-testid="app-test-ad-failed">
              {failure ?? t('access.testAdFailed')}
            </p>
          )}
        </div>

        {phase !== 'CHECKING' && (
          <div className="absolute end-4 top-[max(1rem,env(safe-area-inset-top))]">
            <Button
              variant="secondary"
              size="md"
              iconStart={X}
              label={t(phase === 'FAILED' ? 'common.close' : 'access.testAdClose')}
              onClick={onClose}
              testId="app-test-ad-close"
            />
          </div>
        )}
        {phase === 'PLAYING' && (
          <p className="absolute inset-x-6 bottom-[max(1.5rem,env(safe-area-inset-bottom))] text-sm text-white/70">
            {t('access.testAdCloseHint')}
          </p>
        )}
      </div>
    </dialog>
  );
}

/** Seconds left of a countdown that runs while `running`, by the wall clock, so a slow tab never shortens it. */
function useCountdown(running: boolean, seconds: number, onEnd: () => void): number {
  const [left, setLeft] = useState(seconds);
  const end = useRef(onEnd);
  useEffect(() => {
    end.current = onEnd;
  }, [onEnd]);
  useEffect(() => {
    // The modal is made anew for every ad, so the count starts full.
    if (!running) return;
    const start = Date.now();
    let ended = false;
    const tick = () => {
      const remaining = Math.max(0, Math.ceil(seconds - (Date.now() - start) / 1000));
      setLeft(remaining);
      if (remaining === 0 && !ended) {
        ended = true;
        clearInterval(timer);
        end.current();
      }
    };
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [running, seconds]);
  return left;
}
