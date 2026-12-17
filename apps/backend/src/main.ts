import 'reflect-metadata';
import { startTelemetry } from './kernel/telemetry/telemetry';

// Before every other import of the application: tracing patches `http` and `pg` while they load.
startTelemetry();

import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module';
import { AppConfig } from './config/app-config.service';
import { configureHttpApp } from './http-app';
import { MetricsService } from './kernel/metrics/metrics.service';
import { serveOpenApi } from './openapi/openapi';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
    bodyParser: false,
  });
  const config = app.get(AppConfig);
  const logger = app.get(Logger);
  app.useLogger(logger);
  app.flushLogs();

  // Node would end the process. One forgotten promise must not take the requests of everybody else with it.
  process.on('unhandledRejection', (error) => {
    logger.error({ err: error }, 'Unhandled rejection');
    app.get(MetricsService).alert('process.unhandled-rejection');
  });

  configureHttpApp(app);
  // SIGTERM: stop accepting, finish running requests and jobs, then close the database (KernelShutdown).
  app.enableShutdownHooks();
  if (!config.isProduction && config.role.servesApi) serveOpenApi(app);

  await app.listen(config.get('PORT'));
  logger.log({ port: config.get('PORT'), processRole: config.processRole }, 'The process is ready');
}

bootstrap().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
