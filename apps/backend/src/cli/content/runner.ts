import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { Prisma } from '@prisma/client';
import { setTimeout as sleep } from 'node:timers/promises';
import { AppConfig } from '../../config/app-config.service';
import { ContextService, systemContext } from '../../kernel/context/request-context';
import { CryptoService } from '../../kernel/crypto/crypto.service';
import { MINUTE } from '../../kernel/util/time';
import { PrismaService } from '../../prisma/prisma.service';
import { ContentCliModule } from './content-cli.module';
import { DEMO_PRODUCER, DEMO_REVIEWER, demoDesk } from './demo-accounts';
import { CLI_NAME, Desk } from './desk';
import { ContentImporter, type ImportResult } from './importer';
import type { ImportManifest } from './manifest';
import { DemoPublisher } from './publisher';

const LOOK_EVERY_MS = 3_000;
/** A render whose worker died is taken over after a few minutes (media.sweep). */
const LONGEST_RENDER_WAIT_MS = 30 * MINUTE;

export interface ImportRequest {
  /** A staff account. Optional for a demo, which has accounts of its own. */
  email?: string | undefined;
  isDemo: boolean;
  log: (line: string) => void;
  /** Between two looks at the encodes. */
  pause?: () => Promise<void>;
}
export interface FolderResult extends ImportResult {
  /** What the demo published. Always empty for real titles. */
  published: string[];
}

/** Refuses before anything is read or written. The application checks the same again from its configuration. */
export function refuseProduction(nodeEnv: string | undefined, what: string): void {
  if (nodeEnv === 'production') throw new Error(`${what} is not made in production`);
}

/**
 * Imports one folder. Real titles stop at READY_FOR_REVIEW. A demo is made by test accounts, with test files, and
 * publishes itself (W1-4).
 */
export async function importFolder(
  app: INestApplicationContext,
  folder: string,
  manifest: ImportManifest,
  { email, isDemo, log, pause = () => sleep(LOOK_EVERY_MS) }: ImportRequest,
): Promise<FolderResult> {
  if (isDemo && app.get(AppConfig).isProduction) throw new Error('A demo is not made in production');
  if (!isDemo && !email) throw new Error('Name the staff account that imports: --as <e-mail>');
  const producer = email ? await Desk.of(app, email) : await demoDesk(app, DEMO_PRODUCER);
  if (isDemo && !producer.actor.isTestAccount)
    throw new Error(`${email} is not a test account. The files of a demo must be test material`);
  const importer = new ContentImporter(producer, {
    pause,
    log,
    // The texts of a demo are its own, and nobody has to read them before they appear.
    reviewState: isDemo ? 'APPROVED' : 'IN_REVIEW',
    // Finished shots of the series shoot replace the clips of a demo as soon as they exist.
    renewsFootage: isDemo,
  });
  const result = await importer.run(folder, manifest);
  await finishRenders(app, result, log, pause);
  if (!isDemo) return { ...result, published: [] };
  const publisher = new DemoPublisher(producer, await demoDesk(app, DEMO_REVIEWER), log);
  const { episodes, changes } = await publisher.publish(manifest, result);
  return {
    ...result,
    episodes,
    published: changes,
    remarks: await importer.remarks(result.seriesId, manifest),
  };
}

/**
 * The timeline pictures and the preview clip of an episode are made after its review state. When this process is the
 * media worker, it stays until they are made, so that closing it interrupts nothing.
 */
async function finishRenders(
  app: INestApplicationContext,
  { episodes }: ImportResult,
  log: (line: string) => void,
  pause: () => Promise<void>,
): Promise<void> {
  if (!app.get(AppConfig).role.consumes.includes('worker-media')) return;
  const prisma = app.get(PrismaService);
  const until = Date.now() + LONGEST_RENDER_WAIT_MS;
  const where = {
    episodeId: { in: episodes.map(({ id }) => id) },
    status: { in: ['QUEUED', 'RUNNING'] },
  } satisfies Prisma.RenderJobWhereInput;
  for (
    let open = await prisma.renderJob.count({ where });
    open > 0;
    open = await prisma.renderJob.count({ where })
  ) {
    if (Date.now() > until) {
      log(`${open} pictures and previews are still being made. A media worker finishes them`);
      return;
    }
    await pause();
  }
}

/** The application without a web server. Every write is in the context of this command. */
export async function withContentApp<T>(work: (app: INestApplicationContext) => Promise<T>): Promise<T> {
  const app = await NestFactory.createApplicationContext(ContentCliModule, { logger: ['error', 'warn'] });
  try {
    const context = systemContext(CLI_NAME, app.get(CryptoService).newId());
    return await app.get(ContextService).run(context, () => work(app));
  } finally {
    await app.close();
  }
}

export interface Arguments {
  positional: string[];
  /** Every value of an option that can be repeated. */
  options: Map<string, string[]>;
  flags: Set<string>;
}

/** `<folder> --as a@b.c --demo`: options take the next word, flags stand alone. */
export function parseArguments(argv: readonly string[], flagNames: readonly string[]): Arguments {
  const parsed: Arguments = { positional: [], options: new Map(), flags: new Set() };
  for (let index = 0; index < argv.length; index++) {
    const word = argv[index]!;
    if (!word.startsWith('--')) {
      parsed.positional.push(word);
      continue;
    }
    const name = word.slice(2);
    if (flagNames.includes(name)) {
      parsed.flags.add(name);
      continue;
    }
    const value = argv[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`--${name} needs a value`);
    parsed.options.set(name, [...(parsed.options.get(name) ?? []), value]);
    index += 1;
  }
  return parsed;
}

export function report({ seriesId, episodes, changes, remarks, published }: FolderResult): string {
  return [
    `Series ${seriesId}`,
    ...episodes.map(
      ({ number, status, problems }) =>
        `  Episode ${number}: ${status}${problems.length > 0 ? `, ${problems.join('; ')}` : ''}`,
    ),
    changes.length + published.length === 0
      ? 'Nothing changed'
      : `${changes.length + published.length} changes`,
    ...remarks.map((remark) => `Note: ${remark}`),
  ].join('\n');
}
