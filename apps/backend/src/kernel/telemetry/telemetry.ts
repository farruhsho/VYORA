import type * as SentryNode from '@sentry/node';

/**
 * Error tracking and tracing of this process. Both are off without their address, and loaded only when they are on.
 * `main.ts` imports this file first, because tracing must patch `http` and `pg` before anything else loads them.
 */
let sentry: typeof SentryNode | null = null;
let stopTracing: (() => Promise<void>) | null = null;

export function startTelemetry(env: NodeJS.ProcessEnv = process.env): void {
  const role = env.PROCESS_ROLE ?? 'all';
  if (env.SENTRY_DSN && !sentry) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    sentry = require('@sentry/node') as typeof SentryNode;
    sentry.init({
      dsn: env.SENTRY_DSN,
      environment: env.APP_ENV_LABEL ?? env.NODE_ENV ?? 'development',
      // Everything that could hold a person's data, a token or a price is off. An error keeps its stack and its tags.
      // No trace sample rate: tracing is the OpenTelemetry pipeline below, and only one pipeline may run.
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
        databaseQueryData: false,
        queues: false,
        stackFrameVariables: false,
        graphQL: { document: false, variables: false },
        genAI: { inputs: false, outputs: false },
        mcp: { inputs: false, outputs: false },
      },
      enableOpenTelemetrySetup: false,
      initialScope: { tags: { process_role: role } },
    });
  }
  if (env.OTEL_EXPORTER_OTLP_ENDPOINT && !stopTracing) {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { NodeSDK } = require('@opentelemetry/sdk-node') as typeof import('@opentelemetry/sdk-node');
    const { OTLPTraceExporter } =
      require('@opentelemetry/exporter-trace-otlp-http') as typeof import('@opentelemetry/exporter-trace-otlp-http');
    const { HttpInstrumentation } =
      require('@opentelemetry/instrumentation-http') as typeof import('@opentelemetry/instrumentation-http');
    const { PgInstrumentation } =
      require('@opentelemetry/instrumentation-pg') as typeof import('@opentelemetry/instrumentation-pg');
    /* eslint-enable @typescript-eslint/no-require-imports */
    const sdk = new NodeSDK({
      serviceName: `platform-${role}`,
      traceExporter: new OTLPTraceExporter({
        url: `${env.OTEL_EXPORTER_OTLP_ENDPOINT.replace(/\/$/, '')}/v1/traces`,
      }),
      instrumentations: [
        // The path of a media gate request holds the playback token, and spans record the path.
        new HttpInstrumentation({
          ignoreIncomingRequestHook: (req) => /^\/media\/v\d+\//i.test(req.url ?? ''),
        }),
        new PgInstrumentation({ enhancedDatabaseReporting: false }),
      ],
    });
    sdk.start();
    stopTracing = () => sdk.shutdown();
  }
}

export function reportError(error: unknown, tags: Record<string, string>): void {
  sentry?.captureException(error, { tags });
}

export async function stopTelemetry(): Promise<void> {
  await Promise.allSettled([sentry?.close(2_000), stopTracing?.()]);
}
