import type { ProgressBatchRequest, ProgressBatchResult, ProgressEvent } from '@platform/contracts';
import { PLAYBACK_INTERVALS, PROGRESS_BATCH_LIMITS } from '@platform/contracts/dist/playback';

export type SendProgress = (
  batch: ProgressBatchRequest,
  options: { keepalive: boolean },
) => Promise<ProgressBatchResult>;

/** A batch is sent every 30 s, or at once when the person pauses, leaves or finishes the episode. */
const FLUSH_EVERY_MS = PLAYBACK_INTERVALS.progress * 3 * 1000;

/**
 * Watch progress on its way to the API (BR-761). The player hands in a position every 10 s; this queue groups them,
 * keeps what could not be sent, and sends it later with the time it really happened (`clientTs`).
 */
export class ProgressQueue {
  private events: ProgressEvent[] = [];
  private sending: Promise<void> | undefined;
  private lastFlush: number;

  constructor(
    private readonly send: SendProgress,
    private readonly onResult: (result: ProgressBatchResult) => void = () => {},
    private readonly now: () => number = Date.now,
  ) {
    this.lastFlush = now();
  }

  get size(): number {
    return this.events.length;
  }

  add(event: Omit<ProgressEvent, 'clientTs'>): void {
    this.events.push({ ...event, clientTs: new Date(this.now()).toISOString() });
    // Offline for hours: the newest positions matter.
    if (this.events.length > PROGRESS_BATCH_LIMITS.maxEvents) {
      this.events = this.events.slice(-PROGRESS_BATCH_LIMITS.maxEvents);
    }
    if (this.now() - this.lastFlush >= FLUSH_EVERY_MS) void this.flush();
  }

  /** `keepalive` lets the request outlive a page that is being closed. */
  async flush(keepalive = false): Promise<void> {
    // Two requests at the same time could arrive in the wrong order. A closing page cannot wait.
    if (this.sending && !keepalive) return this.sending;
    if (this.events.length === 0) return;
    const batch = this.events;
    this.events = [];
    this.lastFlush = this.now();
    this.sending = this.send({ events: batch }, { keepalive })
      .then(this.onResult, (error: unknown) => {
        // A refusal would be refused again. Everything else goes back to the front of the queue.
        const status = (error as { status?: number }).status ?? 0;
        if (status === 0 || status >= 500 || status === 429) {
          this.events = [...batch, ...this.events].slice(-PROGRESS_BATCH_LIMITS.maxEvents);
        }
      })
      .finally(() => {
        this.sending = undefined;
      });
    return this.sending;
  }
}
