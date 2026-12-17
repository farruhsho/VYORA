import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import type { ModuleMetadata, Type } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request } from 'express';
import { rm } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { AppModule } from '../../src/app.module';
import { configureHttpApp } from '../../src/http-app';
import { Clock } from '../../src/kernel/clock/clock';
import type { Actor } from '../../src/kernel/context/actor';
import { ContextService, systemContext, type RequestContext } from '../../src/kernel/context/request-context';
import { CryptoService } from '../../src/kernel/crypto/crypto.service';
import { JobsRunner } from '../../src/kernel/jobs/jobs.runner';
import { JobsService } from '../../src/kernel/jobs/jobs.service';
import { ACTOR_RESOLVER, type ActorResolver } from '../../src/kernel/ports/ports';
import { SecurityEventsService } from '../../src/kernel/security-events/security-events.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { TestClient, type ClientOptions } from './client';
import { createDatabase, dropDatabase } from './database';
import { Factories } from './factories';
import { FixedClock } from './fixed-clock';
import { JobsTestHarness } from './jobs';

export interface TestAppOptions {
  /** More modules, for example one that registers fake adapters. */
  imports?: ModuleMetadata['imports'];
  /** Replaces providers: `(builder) => builder.overrideProvider(X).useValue(fake)`. */
  override?: (builder: TestingModuleBuilder) => TestingModuleBuilder;
}

/**
 * The whole application on a database of its own, with a clock that stands still. One per test file:
 * `beforeAll(async () => { app = await TestApp.start(); })` and `afterAll(() => app.close())`.
 */
export class TestApp {
  readonly make: Factories;

  private constructor(
    readonly nest: NestExpressApplication,
    readonly clock: FixedClock,
    readonly jobs: JobsTestHarness,
    /** Origin of the running server. */
    readonly url: string,
  ) {
    this.make = new Factories(this);
  }

  static async start({
    imports = [],
    override = (builder) => builder,
  }: TestAppOptions = {}): Promise<TestApp> {
    await createDatabase(databaseName());
    const clock = new FixedClock();
    const builder = Test.createTestingModule({ imports: [AppModule, ...imports] })
      .overrideProvider(Clock)
      .useValue(clock);
    const module = await override(builder).compile();
    const nest = module.createNestApplication<NestExpressApplication>({ bodyParser: false, logger: false });
    configureHttpApp(nest);
    try {
      await nest.listen(0, '127.0.0.1');
    } catch (error) {
      await nest.close().catch(() => undefined);
      await cleanUp();
      throw error;
    }
    const { port } = nest.getHttpServer().address() as AddressInfo;
    const jobs = new JobsTestHarness(
      nest.get(PrismaService),
      nest.get(JobsService),
      nest.get(JobsRunner),
      clock,
    );
    return new TestApp(nest, clock, jobs, `http://127.0.0.1:${port}`);
  }

  async close(): Promise<void> {
    await this.nest.close();
    await cleanUp();
  }

  get prisma(): PrismaService {
    return this.nest.get(PrismaService);
  }

  get<T>(token: Type<T> | symbol | (abstract new (...args: never[]) => T)): T {
    return this.nest.get<T>(token as Type<T>, { strict: false });
  }

  client(options?: ClientOptions): TestClient {
    return new TestClient(this.url, options);
  }

  /** Calls services directly, outside a request. */
  asSystem<T>(fn: () => Promise<T>): Promise<T> {
    return this.as({ kind: 'system', name: 'test' }, fn);
  }

  as<T>(actor: Actor, fn: () => Promise<T>, patch: Partial<RequestContext> = {}): Promise<T> {
    const context = { ...systemContext('test', this.get(CryptoService).newId()), actor, ...patch };
    return this.get(ContextService).run(context, fn);
  }

  /** Calls services as this signed-in person, with the permissions of the session, like a request does. */
  async asPerson<T>({ client }: { client: TestClient }, fn: () => Promise<T>): Promise<T> {
    const req = { headers: { authorization: `Bearer ${client.bearer}` }, cookies: {} } as unknown as Request;
    const actor = await this.get<ActorResolver>(ACTOR_RESOLVER).resolve(req, { fresh: true });
    return this.as(actor, fn);
  }

  /** Sends the queued mails and returns the last one to this address. */
  async mail(toEmail: string): Promise<{ subject: string; text: string; token: string | null } | null> {
    await this.jobs.drain(['mail.send']);
    const mail = await this.prisma.devMailbox.findFirst({
      where: { toEmail },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    if (!mail) return null;
    const token = /[?&#]token=([^&\s]+)/.exec(mail.bodyText)?.[1];
    return { subject: mail.subject, text: mail.bodyText, token: token ? decodeURIComponent(token) : null };
  }

  /** Security events are written beside the request, so wait for them before reading. */
  async securityEvents(where: { userId?: string; type?: string } = {}) {
    await this.get(SecurityEventsService).flush();
    return this.prisma.securityEvent.findMany({ where: where as never, orderBy: { occurredAt: 'asc' } });
  }
}

/** Removes the database and the files of this test file. */
export async function cleanUp(): Promise<void> {
  await dropDatabase(databaseName());
  await rm(process.env.STORAGE_LOCAL_DIR!, { recursive: true, force: true });
}

export const databaseName = (): string => new URL(process.env.DATABASE_URL!).pathname.slice(1);
