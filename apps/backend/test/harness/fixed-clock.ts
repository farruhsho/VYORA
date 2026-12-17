import { Clock } from '../../src/kernel/clock/clock';

/** Stands still until a test moves it. Starts at the real time, because defaults of the database use that one. */
export class FixedClock extends Clock {
  private time = Date.now();

  now(): Date {
    return new Date(this.time);
  }

  set(at: Date | string): void {
    this.time = new Date(at).getTime();
  }

  advance(ms: number): void {
    this.time += ms;
  }
}
