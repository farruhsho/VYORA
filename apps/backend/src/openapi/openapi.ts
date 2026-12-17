import {
  API_PREFIX,
  BRAND,
  COOKIES,
  ERRORS,
  ErrorEnvelopeSchema,
  HEADERS,
  routeList,
  type ErrorCode,
  type RouteDef,
} from '@platform/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';
import { z } from 'zod';
import { RouteRegistry } from '../kernel/http/route.registry';

type Json = Record<string, unknown>;

const DOCS_PATH = 'api/docs';
const ALWAYS: readonly ErrorCode[] = ['VALIDATION_FAILED', 'RATE_LIMITED', 'INTERNAL_ERROR'];

const schemaOf = (schema: z.ZodType, io: 'input' | 'output'): Json => {
  const { $schema: _dialect, ...json } = z.toJSONSchema(schema, {
    io,
    unrepresentable: 'any',
    target: 'openapi-3.0',
  });
  return json;
};

const domainOf = ({ id }: RouteDef): string => id.split('.')[0]!;

/** OpenAPI 3.0 document of the whole contract, including routes that no module binds yet (`x-bound: false`). */
export function openApiDocument(boundRouteIds: ReadonlySet<string> = new Set()): OpenAPIObject {
  const paths: Record<string, Json> = {};
  for (const route of routeList as readonly RouteDef[]) {
    const path = `${API_PREFIX}${route.path.replace(/:([a-zA-Z]+)/g, '{$1}')}`;
    (paths[path] ??= {})[route.method.toLowerCase()] = {
      ...operationOf(route),
      'x-bound': boundRouteIds.has(route.id),
    };
  }
  return {
    openapi: '3.0.3',
    info: {
      title: `${BRAND.name} API`,
      version: '1',
      description: 'Generated from packages/contracts. Errors have one shape, and clients act on `code`.',
    },
    servers: [],
    tags: [...new Set((routeList as readonly RouteDef[]).map(domainOf))].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        bearer: { type: 'http', scheme: 'bearer' },
        cookie: { type: 'apiKey', in: 'cookie', name: COOKIES.accessToken },
        guest: { type: 'apiKey', in: 'header', name: HEADERS.guestToken },
      },
      schemas: {
        Error: schemaOf(ErrorEnvelopeSchema, 'output'),
      },
    },
  } as OpenAPIObject;
}

function operationOf(route: RouteDef): Json {
  const status = String(route.status ?? 200);
  const notes = [
    typeof route.auth === 'object' ? `Permission: ${[route.auth.permission].flat().join(' or ')}.` : null,
    route.reauth ? 'Needs a recent sign-in.' : null,
    route.audited ? 'Audited.' : null,
  ].filter((note) => note !== null);
  return {
    operationId: route.id.replaceAll('.', '_'),
    tags: [domainOf(route)],
    summary: route.description,
    ...(notes.length > 0 ? { description: notes.join(' ') } : {}),
    security: securityOf(route),
    parameters: [
      ...parametersOf(route.params, 'path'),
      ...parametersOf(route.query, 'query'),
      ...(route.idempotent
        ? [
            {
              name: HEADERS.idempotencyKey,
              in: 'header',
              required: true,
              schema: { type: 'string', format: 'uuid' },
            },
          ]
        : []),
    ],
    ...requestBodyOf(route),
    responses: { [status]: responseOf(route), ...errorResponses(route) },
  };
}

function parametersOf(schema: z.ZodType | undefined, location: 'path' | 'query'): Json[] {
  if (!schema) return [];
  const { properties = {}, required = [] } = schemaOf(schema, 'input') as {
    properties?: Record<string, Json>;
    required?: string[];
  };
  return Object.entries(properties).map(([name, property]) => ({
    name,
    in: location,
    required: location === 'path' || required.includes(name),
    schema: property,
  }));
}

function requestBodyOf(route: RouteDef): Json {
  if (route.rawBody) {
    const content = { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } };
    return { requestBody: { required: true, content } };
  }
  if (!route.body) return {};
  return {
    requestBody: {
      required: true,
      content: { 'application/json': { schema: schemaOf(route.body, 'input') } },
    },
  };
}

function responseOf(route: RouteDef): Json {
  switch (route.format ?? 'json') {
    case 'json':
      if (route.status === 204) return { description: 'Done' };
      return {
        description: 'Success',
        content: { 'application/json': { schema: schemaOf(route.response, 'output') } },
      };
    case 'sse':
      return {
        description: 'Events',
        content: { 'text/event-stream': { schema: schemaOf(route.response, 'output') } },
      };
    case 'redirect':
      return { description: 'Redirect' };
    default:
      return {
        description: 'File',
        content: { 'application/octet-stream': { schema: { type: 'string', format: 'binary' } } },
      };
  }
}

function errorResponses(route: RouteDef): Json {
  const codes = new Set<ErrorCode>([...ALWAYS, ...(route.errors ?? [])]);
  if (route.auth !== 'public') codes.add('UNAUTHORIZED');
  if (typeof route.auth === 'object') codes.add('FORBIDDEN');
  if (route.reauth) codes.add('REAUTH_REQUIRED');
  const byStatus = new Map<number, ErrorCode[]>();
  for (const code of codes) {
    const { status } = ERRORS[code];
    byStatus.set(status, [...(byStatus.get(status) ?? []), code]);
  }
  return Object.fromEntries(
    [...byStatus].map(([status, names]) => [
      status,
      {
        description: names.join(', '),
        content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } },
      },
    ]),
  );
}

function securityOf(route: RouteDef): Json[] {
  if (route.auth === 'public') return [];
  const account = [{ bearer: [] }, { cookie: [] }];
  return route.auth === 'guest' ? [...account, { guest: [] }] : account;
}

/** Interactive documentation, never in production. */
export function serveOpenApi(app: NestExpressApplication): void {
  SwaggerModule.setup(DOCS_PATH, app, () => openApiDocument(boundRoutesOf(app)), {
    jsonDocumentUrl: `${DOCS_PATH}/openapi.json`,
  });
}

function boundRoutesOf(app: NestExpressApplication): Set<string> {
  return new Set(
    app
      .get(RouteRegistry)
      .list()
      .map(({ route }) => route.id),
  );
}
