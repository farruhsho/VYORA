import { UNBOUND_ROUTE_IDS, routeList, routes, type RouteDef } from '@platform/contracts';
import { Controller, Get, Injectable, type Provider, type Type } from '@nestjs/common';
import { DiscoveryModule, ModulesContainer } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { AppConfig } from '../src/config/app-config.service';
import { ContextService } from '../src/kernel/context/request-context';
import { CryptoService } from '../src/kernel/crypto/crypto.service';
import { InternalRoute, Route } from '../src/kernel/http/route.decorator';
import { RouteRegistry } from '../src/kernel/http/route.registry';
import { JobHandler } from '../src/kernel/jobs/job-handler';
import { CRON, QUEUES, QUEUE_NAMES, type QueueName } from '../src/kernel/jobs/jobs.registry';
import { JobsRunner } from '../src/kernel/jobs/jobs.runner';
import { JobsService } from '../src/kernel/jobs/jobs.service';
import { MetricsService } from '../src/kernel/metrics/metrics.service';
import { openApiDocument } from '../src/openapi/openapi';
import { createDatabase, dropDatabase } from './harness/database';
import { TestApp, type TestClient } from './harness';

const all = routeList as readonly RouteDef[];
const LAYERS = JSON.parse(readFileSync(resolve(__dirname, '../module-layers.json'), 'utf8')) as Record<
  string,
  number
>;

describe('start of the application', () => {
  let app: TestApp;
  beforeAll(async () => {
    app = await TestApp.start();
  });
  afterAll(() => app.close());

  it('binds every route of the foundation modules once', () => {
    const bound = app
      .get(RouteRegistry)
      .list()
      .map(({ route }) => route.id);
    expect(new Set(bound).size).toBe(bound.length);
    const contract = new Set(all.map(({ id }) => id));
    expect(bound.filter((id) => !contract.has(id))).toEqual([]);
    // Who builds one of them takes it off the list in packages/contracts/src/route-plan.ts.
    expect(bound.filter((id) => UNBOUND_ROUTE_IDS.has(id))).toEqual([]);
    const own = all.map(({ id }) => id).filter((id) => /^(auth|users|webhooks)\./.test(id));
    expect(own.filter((id) => !bound.includes(id))).toEqual([]);
    expect(bound).toEqual(
      expect.arrayContaining(['analytics.ingestEvents', 'admin.decideApproval', 'admin.publishLegalVersion']),
    );
  });

  it('serves every bound route under the path of the contract', async () => {
    const client = app.client();
    for (const { route } of app.get(RouteRegistry).list()) {
      const path = `/api/v1${route.path.replace(/:[a-zA-Z]+/g, '0199a000-0000-7000-8000-000000000000')}`;
      const { status, body } = await client.request(route.method, path);
      const code = (body as { error?: { code?: string; details?: { resource?: string } } } | null)?.error;
      // A path that Nest does not know answers with the resource "route".
      expect([route.id, status === 404 && code?.details?.resource === 'route']).toEqual([route.id, false]);
      if (typeof route.auth === 'object') expect([route.id, status]).toEqual([route.id, 401]);
    }
  });

  it('opens no route to somebody who may not use it', async () => {
    const statusesOf = async (client: TestClient, routes: readonly RouteDef[]) => {
      const answers: Record<string, number> = {};
      for (const route of routes) {
        const path = `/api/v1${route.path.replace(/:\w+/g, randomUUID())}`;
        answers[route.id] = (await client.request(route.method, path)).status;
      }
      return answers;
    };
    const everywhere = (routes: readonly RouteDef[], status: number) =>
      Object.fromEntries(routes.map(({ id }) => [id, status]));
    const bound = app
      .get(RouteRegistry)
      .list()
      .map(({ route }) => route);
    const closed = bound.filter(({ auth }) => auth !== 'public');
    expect(await statusesOf(app.client(), closed)).toEqual(everywhere(closed, 401));

    const guest = app.client();
    guest.guestToken = (await guest.call(routes.auth.createGuestSession, { body: {} })).token;
    const personal = closed.filter(({ auth }) => auth !== 'guest');
    expect(await statusesOf(guest, personal)).toEqual(everywhere(personal, 401));

    const viewer = (await app.make.signedIn()).client;
    const staff = closed.filter(({ auth }) => typeof auth === 'object');
    expect(staff.length).toBeGreaterThan(10);
    expect(await statusesOf(viewer, staff)).toEqual(everywhere(staff, 403));
  });

  it('answers an unknown path with the error envelope', async () => {
    const { status, body } = await app.client().request('GET', '/api/v1/does-not-exist');
    expect(status).toBe(404);
    expect(body).toMatchObject({ error: { code: 'NOT_FOUND', requestId: expect.any(String) } });
  });

  it('has an acyclic module graph that follows the layers', () => {
    // The DiscoveryModule of Nest has the name of one of ours.
    const modules = [...app.nest.get(ModulesContainer).values()].filter(
      ({ metatype }) => metatype !== DiscoveryModule,
    );
    const nameOf = (name: string) =>
      name
        .replace(/Module$/, '')
        .replace(/([a-z])([A-Z])/g, '$1-$2')
        .toLowerCase();
    const feature = new Map(
      modules.map((item) => [item, nameOf(item.metatype.name)] as const).filter(([, n]) => n in LAYERS),
    );
    expect([...feature.values()]).toEqual(
      expect.arrayContaining(['kernel', 'auth', 'users', 'approvals', 'webhooks', 'analytics']),
    );
    for (const [item, name] of feature) {
      for (const imported of item.imports) {
        const other = feature.get(imported);
        if (other === undefined || other === 'kernel') continue;
        expect({ from: name, to: other, isLower: LAYERS[other]! < LAYERS[name]! }).toEqual({
          from: name,
          to: other,
          isLower: true,
        });
      }
    }
  });

  it('gives every module folder a layer', () => {
    const folders = readdirSync(join(__dirname, '../src/modules'));
    expect(folders.filter((name) => !(name in LAYERS))).toEqual([]);
  });

  it('knows the queues of its handlers and schedules only real queues', async () => {
    const handled = app.get(JobsRunner).handledQueues();
    expect(new Set(handled).size).toBe(handled.length);
    expect(handled).toEqual(
      expect.arrayContaining([
        'events.handle',
        'mail.send',
        'webhooks.process',
        'users.export',
        'users.erase',
        'retention.purge',
      ]),
    );
    expect(Object.keys(CRON).filter((name) => !(name in QUEUES))).toEqual([]);
    const installed = (await app.get(JobsService).client.getQueues()).map(({ name }) => name);
    expect(QUEUE_NAMES.filter((name) => !installed.includes(name))).toEqual([]);
  });

  it('describes every contract route in OpenAPI', () => {
    const document = openApiDocument(new Set(['auth.login']));
    const operations = Object.values(document.paths).flatMap((path) => Object.values(path as object)) as {
      operationId: string;
      'x-bound': boolean;
    }[];
    expect(operations).toHaveLength(all.length);
    expect(new Set(operations.map(({ operationId }) => operationId)).size).toBe(all.length);
    expect(
      operations.filter((operation) => operation['x-bound']).map(({ operationId }) => operationId),
    ).toEqual(['auth_login']);
  });
});

describe('an application that must not start', () => {
  /** Only the part that checks, without a database. Returns the error that stops the start. */
  async function startError(controllers: Type[], providers: Provider[] = []): Promise<string> {
    const unused = [AppConfig, JobsService, MetricsService].map((provide) => ({
      provide,
      useValue: { isTest: true },
    }));
    const module = await Test.createTestingModule({
      imports: [DiscoveryModule],
      controllers,
      providers: [
        RouteRegistry,
        JobsRunner,
        ContextService,
        { provide: CryptoService, useValue: {} },
        ...unused,
        ...providers,
      ],
    }).compile();
    return module.init().then(
      () => 'it started',
      (error: Error) => error.message,
    );
  }

  it('refuses a route that is bound twice', async () => {
    @Controller()
    class First {
      @Route(routes.auth.login)
      login() {
        return null;
      }
    }
    @Controller()
    class Second {
      @Route(routes.auth.login)
      login() {
        return null;
      }
    }
    expect(await startError([First])).toBe('it started');
    expect(await startError([First, Second])).toMatch(
      /auth\.login is bound twice: First\.login and Second\.login/,
    );
  });

  it('refuses a handler that is not a route of the contract', async () => {
    @Controller('open')
    class Open {
      @Get('door')
      door() {
        return 'everything';
      }
    }
    expect(await startError([Open])).toMatch(/Open\.door has neither @Route nor @InternalRoute/);
  });

  it('refuses an internal route outside health checks and the media gate', async () => {
    @Controller('admin')
    class Backdoor {
      @InternalRoute()
      @Get('everything')
      read() {
        return 'everything';
      }
    }
    expect(await startError([Backdoor])).toMatch(/only for health checks and the media gate/);
  });

  it('refuses a route without a permission rule', () => {
    const { response } = routes.auth.login;
    const bare = {
      id: 'x.secrets',
      method: 'GET',
      path: '/secrets',
      description: 'x',
      response,
    } as unknown as RouteDef;
    const bind = () => Route(bare)({}, 'read', { value: () => null });
    expect(bind).toThrow(/x\.secrets/);
  });

  it('refuses two handlers for one queue and a handler without a queue', async () => {
    class Mailer {
      handle() {
        return Promise.resolve();
      }
    }
    const handlerOf = (queue: string) => {
      @Injectable()
      @JobHandler(queue as QueueName)
      class Handler extends Mailer {}
      return Handler;
    };
    expect(await startError([], [handlerOf('mail.send')])).toBe('it started');
    expect(await startError([], [handlerOf('mail.send'), handlerOf('mail.send')])).toMatch(
      /mail\.send has two handlers/,
    );
    expect(await startError([], [handlerOf('mail.unknown')])).toMatch(/mail\.unknown is not a queue/);
  });
});

describe('the test harness', () => {
  it('touches only test databases', async () => {
    await expect(createDatabase('app_dev')).rejects.toThrow(/not a test database/);
    await expect(dropDatabase('app_dev')).rejects.toThrow(/not a test database/);
  });
});
