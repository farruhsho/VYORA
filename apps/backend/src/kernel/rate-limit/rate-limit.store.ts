import { Injectable } from '@nestjs/common';
import { Clock } from '../clock/clock';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Request counters. Per process until CACHE_DRIVER=redis, so N `api` processes allow up to N times more. Limits that
 * protect money or accounts are counted in PostgreSQL by their module.
 */
export abstract class RateLimitStore {
  abstract hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult>;
}

interface Window {
  startedAt: number;
  windowMs: number;
  current: number;
  previous: number;
}

/** Sliding window from two fixed ones: no burst of twice the limit at a window border. */
@Injectable()
export class MemoryRateLimitStore extends RateLimitStore {
  private static readonly MAX_KEYS = 100_000;
  private readonly windows = new Map<string, Window>();
  private lastSweep = 0;

  constructor(private readonly clock: Clock) {
    super();
  }

  async hit(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult> {
    const now = this.clock.now().getTime();
    const windowMs = windowSeconds * 1000;
    this.sweep(now);
    let window = this.windows.get(key);
    if (!window) {
      window = { startedAt: now, windowMs, current: 0, previous: 0 };
      this.windows.set(key, window);
    }
    const elapsedWindows = Math.floor((now - window.startedAt) / windowMs);
    if (elapsedWindows >= 1) {
      window.previous = elapsedWindows === 1 ? window.current : 0;
      window.current = 0;
      window.startedAt += elapsedWindows * windowMs;
    }
    const share = 1 - (now - window.startedAt) / windowMs;
    const used = window.current + window.previous * share;
    if (used + 1 > limit) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil(this.waitMs(window, limit, now) / 1000)),
      };
    }
    window.current += 1;
    return { allowed: true, remaining: Math.max(0, Math.floor(limit - used - 1)), retryAfterSeconds: 0 };
  }

  /** Time until one more request fits. */
  private waitMs(window: Window, limit: number, now: number): number {
    const untilNext = window.startedAt + window.windowMs - now;
    if (window.current + 1 > limit) {
      // The current count must fade as the previous window of the next one.
      return untilNext + window.windowMs * (1 - (limit - 1) / window.current);
    }
    const allowedShare = (limit - 1 - window.current) / window.previous;
    return Math.max(0, window.startedAt + window.windowMs * (1 - allowedShare) - now);
  }

  private sweep(now: number): void {
    if (now - this.lastSweep < 60_000 && this.windows.size < MemoryRateLimitStore.MAX_KEYS) return;
    this.lastSweep = now;
    for (const [key, window] of this.windows) {
      if (now - window.startedAt > 2 * window.windowMs) this.windows.delete(key);
    }
  }
}
