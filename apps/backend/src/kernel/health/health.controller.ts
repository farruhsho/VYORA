import { routes, type HealthLive, type HealthReady } from '@platform/contracts';
import { Controller, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AppError } from '../../common/errors/app-error';
import { AppConfig } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';
import { Route } from '../http/route.decorator';
import { JobsService } from '../jobs/jobs.service';
import { StorageService } from '../storage/storage.service';

const CHECK_TIMEOUT_MS = 2_000;
/** Storage and FFmpeg do not change from one second to the next. */
const SLOW_CHECK_TTL_MS = 30_000;

/** Can this process do its work? Each role needs different things. */
@Injectable()
export class ReadinessService implements OnModuleDestroy {
  private readonly logger = new Logger('Readiness');
  private stopping = false;
  private slowCheckedAt = 0;

  constructor(
    private readonly config: AppConfig,
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly jobs: JobsService,
  ) {}

  /** First step of a shutdown: the load balancer stops sending requests while the running ones finish. */
  onModuleDestroy(): void {
    this.stopping = true;
  }

  async check(): Promise<void> {
    if (this.stopping) throw new AppError('SERVICE_UNAVAILABLE');
    const checks: [string, () => Promise<unknown>][] = [
      ['database', () => this.prisma.$queryRaw`SELECT 1`],
      ['jobs', () => this.jobs.client.getQueue('system.dead-letter')],
    ];
    const slow = Date.now() - this.slowCheckedAt > SLOW_CHECK_TTL_MS;
    if (slow) {
      checks.push(['storage', () => this.storage.check()]);
      if (this.config.role.consumes.includes('worker-media')) {
        checks.push(['ffmpeg', () => promisify(execFile)(this.config.get('FFMPEG_PATH'), ['-version'])]);
      }
    }
    const results = await Promise.all(
      checks.map(async ([name, run]) => {
        try {
          await withTimeout(run());
          return null;
        } catch (error) {
          this.logger.error({ err: error, dependency: name }, 'A dependency does not answer');
          return name;
        }
      }),
    );
    if (results.some((name) => name !== null)) throw new AppError('SERVICE_UNAVAILABLE');
    if (slow) this.slowCheckedAt = Date.now();
  }
}

async function withTimeout(work: Promise<unknown>): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('No answer in time')), CHECK_TIMEOUT_MS);
  });
  try {
    await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

@Controller()
export class HealthController {
  constructor(private readonly readiness: ReadinessService) {}

  @Route(routes.security.getLiveness)
  live(): HealthLive {
    return { status: 'ok' };
  }

  @Route(routes.security.getReadiness)
  async ready(): Promise<HealthReady> {
    await this.readiness.check();
    return { status: 'ok', database: 'ok' };
  }
}
