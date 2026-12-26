import type { DiscoveryService } from '@nestjs/core';
import type { AppConfig } from '../../config/app-config.service';
import { ContextService } from '../context/request-context';
import type { CryptoService } from '../crypto/crypto.service';
import type { MetricsService } from '../metrics/metrics.service';
import { JobHandler, type JobContext, type JobHandlerOf } from './job-handler';
import { JobsRunner, type BossJob } from './jobs.runner';
import type { JobsService } from './jobs.service';

/** Works until it is told to stop, as a handler does whose program runs for minutes. */
@JobHandler('media.scan')
class LongJob implements JobHandlerOf<'media.scan'> {
  started = 0;

  handle(_data: { assetId: string }, { signal }: JobContext): Promise<void> {
    this.started += 1;
    return new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason as Error), { once: true });
    });
  }
}

describe('the end of the process', () => {
  it('stops the jobs that did not finish in time, so that none of their programs lives on', async () => {
    const handler = new LongJob();
    const runner = new JobsRunner(
      { getProviders: () => [{ metatype: LongJob, instance: handler }] } as unknown as DiscoveryService,
      { isTest: true } as AppConfig,
      {} as JobsService,
      new ContextService(),
      { newId: () => 'request' } as unknown as CryptoService,
      { count: () => undefined, observe: () => undefined } as unknown as MetricsService,
    );
    await runner.onApplicationBootstrap();
    const job = { id: 'job', data: null, retryCount: 0, retryLimit: 3 } as unknown as BossJob;
    const running = [runner.execute('media.scan', job), runner.execute('media.scan', job)];
    expect(handler.started).toBe(2);
    runner.abortRunning();
    const ends = await Promise.allSettled(running);
    expect(ends.map((end) => end.status === 'rejected' && (end.reason as Error).message)).toEqual([
      'The process ends',
      'The process ends',
    ]);
  });
});
