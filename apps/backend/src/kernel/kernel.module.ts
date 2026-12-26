import { Global, Injectable, Module, type OnApplicationShutdown, type Provider } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, DiscoveryModule } from '@nestjs/core';
import { AllExceptionsFilter } from '../common/filters/all-exceptions.filter';
import { AppConfig } from '../config/app-config.service';
import { PrismaService } from '../prisma/prisma.service';
import { AuditChainHandler, AuditChainService } from './audit/audit-chain';
import { AuditService } from './audit/audit.service';
import { CacheService, MemoryCache } from './cache/cache.service';
import { Clock, SystemClock } from './clock/clock';
import { ContextService } from './context/request-context';
import { CryptoService } from './crypto/crypto.service';
import { EventSubscribers, EventsHandler, OutboxService } from './events/outbox.service';
import { HealthController, ReadinessService } from './health/health.controller';
import { SafeHttpClient } from './http-client/safe-http.client';
import { CookieService } from './http/cookies';
import { CsrfService } from './http/csrf.service';
import { AccessPolicyGuard } from './http/guards/access-policy.guard';
import { ActorGuard } from './http/guards/actor.guard';
import { CsrfGuard } from './http/guards/csrf.guard';
import { RateLimitGuard } from './http/guards/rate-limit.guard';
import { ContractInterceptor, IdempotencyInterceptor } from './http/interceptors/contract.interceptor';
import { RouteRegistry } from './http/route.registry';
import { IntegrationVault } from './integrations/integration-vault';
import { DeadLetterHandler } from './jobs/dead-letter.handler';
import { JobsRunner } from './jobs/jobs.runner';
import { JobsService } from './jobs/jobs.service';
import { MailSendHandler, MailService } from './mail/mail.service';
import { MailTemplates } from './mail/mail.templates';
import { RetentionHandler, RetentionTasks } from './maintenance/retention';
import { MetricsService } from './metrics/metrics.service';
import { PortsService } from './ports/ports';
import { MemoryRateLimitStore, RateLimitStore } from './rate-limit/rate-limit.store';
import { SecurityEventsService } from './security-events/security-events.service';
import { SettingsService } from './settings/settings.service';
import { LocalDownloadController } from './storage/local-download.controller';
import { LocalStorage } from './storage/local.storage';
import { R2Storage } from './storage/r2.storage';
import { StaffOperationsService } from './staff-operations/staff-operations.service';
import { StorageService } from './storage/storage.service';
import { stopTelemetry } from './telemetry/telemetry';

/**
 * Last step of a shutdown. Nest has already stopped the HTTP server, so nothing new arrives: finish the running jobs,
 * write what is still in memory, then close the database.
 */
@Injectable()
export class KernelShutdown implements OnApplicationShutdown {
  constructor(
    private readonly jobs: JobsService,
    private readonly runner: JobsRunner,
    private readonly security: SecurityEventsService,
    private readonly metrics: MetricsService,
    private readonly prisma: PrismaService,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await this.jobs.stop();
    this.runner.abortRunning();
    await this.security.flush();
    await this.metrics.close();
    await this.prisma.close();
    await stopTelemetry();
  }
}

const services: Provider[] = [
  ContextService,
  PortsService,
  CryptoService,
  { provide: Clock, useClass: SystemClock },
  { provide: CacheService, useClass: MemoryCache },
  { provide: RateLimitStore, useClass: MemoryRateLimitStore },
  MetricsService,
  AuditService,
  AuditChainService,
  SecurityEventsService,
  SettingsService,
  StaffOperationsService,
  JobsService,
  OutboxService,
  {
    provide: StorageService,
    inject: [AppConfig, CryptoService],
    useFactory: (config: AppConfig, crypto: CryptoService): StorageService =>
      config.get('STORAGE_DRIVER') === 'r2' ? new R2Storage(config) : new LocalStorage(config, crypto),
  },
  SafeHttpClient,
  MailTemplates,
  MailService,
  IntegrationVault,
  CookieService,
  CsrfService,
  RouteRegistry,
  RetentionTasks,
];

/** The shared kernel (layer 0). Everything here is global, so modules import only each other. */
@Global()
@Module({
  imports: [DiscoveryModule],
  controllers: [HealthController, LocalDownloadController],
  providers: [
    ...services,
    EventSubscribers,
    EventsHandler,
    JobsRunner,
    DeadLetterHandler,
    MailSendHandler,
    AuditChainHandler,
    RetentionHandler,
    ReadinessService,
    KernelShutdown,
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // The order is part of the design (ARCHITECTURE section 4.2).
    { provide: APP_GUARD, useClass: ActorGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: CsrfGuard },
    { provide: APP_GUARD, useClass: AccessPolicyGuard },
    { provide: APP_INTERCEPTOR, useClass: ContractInterceptor },
    { provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor },
  ],
  exports: [...services, JobsRunner],
})
export class KernelModule {}
