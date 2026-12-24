import type { AppConfig } from '../../../config/app-config.service';
import type { ConsumerRole } from '../../../config/process-role';
import type { Clock } from '../../../kernel/clock/clock';
import type { JobsService } from '../../../kernel/jobs/jobs.service';
import { MINUTE } from '../../../kernel/util/time';
import type { PrismaService } from '../../../prisma/prisma.service';
import type { RenderService } from '../render.service';
import type { UploadsService } from '../upload/uploads.service';
import { SweepJob } from './media.jobs';

describe('the sweep of the media jobs', () => {
  const NOW = new Date('2026-12-24T09:00:00.000Z');
  const startOf = async (consumes: ConsumerRole[]) => {
    const enqueue = jest.fn().mockResolvedValue(true);
    const sweep = new SweepJob(
      { isTest: false, role: { consumes } } as unknown as AppConfig,
      {} as PrismaService,
      { now: () => NOW } as Clock,
      { enqueue } as unknown as JobsService,
      {} as UploadsService,
      {} as RenderService,
    );
    await sweep.onApplicationBootstrap();
    return enqueue.mock.calls as [string, object, { startAfter: Date }][];
  };

  it('looks within a minute of a start for films whose process was killed', async () => {
    const [[queue, , { startAfter }]] = (await startOf(['worker-media'])) as [
      [string, object, { startAfter: Date }],
    ];
    expect(queue).toBe('media.sweep');
    expect(startAfter.getTime() - NOW.getTime()).toBeLessThanOrEqual(MINUTE);
  });

  it('is left to the process that works on media', async () => {
    expect(await startOf(['scheduler', 'worker-ai'])).toEqual([]);
  });
});
