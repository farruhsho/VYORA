import { Injectable } from '@nestjs/common';

/** Server time. Services never call `new Date()` for a decision, so tests can move time (`FixedClock`). */
export abstract class Clock {
  abstract now(): Date;
}

@Injectable()
export class SystemClock extends Clock {
  now(): Date {
    return new Date();
  }
}
