/**
 * «Нарисовать 4 лица» through the real API, queue and ComfyUI adapter. ComfyUI itself is a small HTTP server of this file:
 * nothing is drawn, and nothing leaves this computer.
 */
import { routes, type AiJobItem, type AiRun, type ReferenceKind } from '@platform/contracts';
import {
  BODY_SIZE,
  FACE_SIZE,
  FACES_PER_ROUND,
  actorBodyPrompt,
  actorFacePrompts,
} from '@platform/contracts/dist/casting-faces';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { seedAiRegistry } from '../../prisma/seed/ai-registry';
import { KLEIN_FILES } from '../../src/modules/ai/adapters/comfyui/graphs';
import { AiAdapterRegistry } from '../../src/modules/ai/ai-adapter.registry';
import { TestApp, type SignedIn } from '../harness';

const { ai, characters } = routes;
const KLEIN = 'local-oss.flux2@klein-4b-fp8';
const LOOK = 'Женщина, 30 лет, рыжие волосы, стройная, дерзкая, зелёное платье';
const ASK = { look: LOOK, sex: 'WOMAN', age: 30, name: 'Инга' } as const;

/** One colour, the size that was asked for. */
function png(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const [length, check] = [Buffer.alloc(4), Buffer.alloc(4)];
    length.writeUInt32BE(data.length);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const line = Buffer.alloc(1 + width * 3, 150);
  line[0] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => line)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

type Graph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;

/** Finishes every prompt at once with a picture of the size in its graph. */
class FakeComfy {
  readonly graphs: Graph[] = [];
  uploads = 0;
  private server!: Server;
  private readonly history: Record<string, unknown> = {};

  async start(): Promise<string> {
    const files = {
      UNETLoader: ['unet_name', KLEIN_FILES.unet],
      CLIPLoader: ['clip_name', KLEIN_FILES.textEncoder],
      VAELoader: ['vae_name', KLEIN_FILES.vae],
      LoraLoaderModelOnly: ['lora_name', 'none'],
    } as const;
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const url = new URL(req.url!, 'http://x');
        const json = (value: unknown) =>
          res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(value));
        const loader = url.pathname.replace('/object_info/', '') as keyof typeof files;
        if (url.pathname === '/system_stats') return json({ system: {}, devices: [] });
        if (loader in files) {
          const [input, file] = files[loader];
          return json({ [loader]: { input: { required: { [input]: [[file], {}] } } } });
        }
        if (url.pathname === '/upload/image') {
          this.uploads += 1;
          return json({ name: `ref-${this.uploads}.png`, subfolder: '', type: 'input' });
        }
        if (url.pathname === '/prompt') {
          const { prompt, prompt_id: id } = JSON.parse(Buffer.concat(chunks).toString()) as {
            prompt: Graph;
            prompt_id: string;
          };
          this.graphs.push(prompt);
          const { width, height } = Object.values(prompt).find(({ class_type: type }) =>
            type.startsWith('EmptyFlux2'),
          )!.inputs;
          this.history[id] = {
            prompt: [this.graphs.length, id, prompt, {}, ['save']],
            outputs: {
              save: {
                images: [
                  { filename: `${String(width)}x${String(height)}.png`, subfolder: '', type: 'output' },
                ],
              },
            },
            status: { status_str: 'success', completed: true, messages: [] },
          };
          return json({ prompt_id: id, number: this.graphs.length, node_errors: {} });
        }
        if (url.pathname === '/view') {
          const [width, height] = url.searchParams.get('filename')!.match(/\d+/g)!.map(Number);
          return res.writeHead(200, { 'content-type': 'image/png' }).end(png(width!, height!));
        }
        if (url.pathname === '/queue') return json({ queue_running: [], queue_pending: [] });
        if (url.pathname.startsWith('/history')) {
          const id = decodeURIComponent(url.pathname.slice('/history/'.length));
          return json(id ? (id in this.history ? { [id]: this.history[id] } : {}) : this.history);
        }
        return res.writeHead(200).end();
      });
    });
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
  async stop(): Promise<void> {
    if (!this.server.listening) return;
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }
  prompts = () =>
    this.graphs.map(
      (graph) => Object.values(graph).find(({ class_type: type }) => type === 'CLIPTextEncode')!.inputs.text,
    );
  seeds = () =>
    this.graphs.map(
      (graph) =>
        Object.values(graph).find(({ class_type: type }) => type === 'RandomNoise')!.inputs.noise_seed,
    );
}

describe('Four free faces of an actor (embedded Postgres, a fake ComfyUI)', () => {
  const comfy = new FakeComfy();
  let app: TestApp;
  let creator: SignedIn;
  let folder: string;
  let lock: string;
  let projectId: string;
  let characterId: string;
  let modelId: string;

  const item = (input: AiJobItem['input']): AiJobItem => ({
    taskType: 'IMAGE_GENERATION',
    target: { projectId, characterId },
    input: { text: LOOK, ...input },
    modelId,
  });
  const faces = (round = 0): AiJobItem[] =>
    actorFacePrompts({ ...ASK, round }).map((prompt) =>
      item({ prompt, settings: { resolution: FACE_SIZE, aspectRatio: '2:3', count: 1 } }),
    );
  const priced = async (items: AiJobItem[]) => {
    const run = await creator.client.call(ai.createJobs, { body: { items, costCapMicrosUsd: 1 } });
    if (run.outcome !== 'ESTIMATE') throw new Error('expected an estimate');
    return run.estimate;
  };
  const order = async (items: AiJobItem[], key: string = randomUUID()) => {
    const { estimateToken, totalMicrosUsd } = await priced(items);
    expect(totalMicrosUsd).toBe(0);
    const run = await creator.client.call(ai.createJobs, {
      body: { items, costCapMicrosUsd: 1, estimateToken: estimateToken! },
      idempotencyKey: key,
    });
    return (run as Extract<AiRun, { outcome: 'STARTED' }>).jobs;
  };
  const settle = async () => {
    for (let step = 0; step < 8; step++) {
      expect(
        (await app.jobs.drain(['ai.dispatch', 'ai.poll', 'ai.import', 'ai.reconcile', 'events.handle']))
          .failed,
      ).toEqual([]);
      app.clock.advance(16_000);
    }
  };
  const read = (jobId: string) => creator.client.call(ai.getJob, { params: { jobId } });

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'faces-'));
    lock = join(folder, 'GPU_LOCK.txt');
    process.env.COMFYUI_URL = await comfy.start();
    process.env.COMFYUI_GPU_LOCK_PATH = lock;
    app = await TestApp.start();
    await seedAiRegistry(app.prisma, { devMock: false });
    modelId = (await app.prisma.aiModel.findUniqueOrThrow({ where: { key: KLEIN } })).id;
    creator = await app.make.staff('creator');
    projectId = (
      await app.prisma.productionProject.create({
        data: { title: 'Пепел', originalLanguageCode: 'ru', ownerId: creator.user.id },
      })
    ).id;
    characterId = (
      await creator.client.call(characters.createCharacter, {
        params: { projectId },
        body: { name: ASK.name, description: LOOK, ageYears: 30, role: 'LEAD' },
      })
    ).id;
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await comfy.stop();
    delete process.env.COMFYUI_URL;
    delete process.env.COMFYUI_GPU_LOCK_PATH;
    await rm(folder, { recursive: true, force: true });
  });

  it('draws four different pictures without a price, and they can be found again by the actor', async () => {
    const { items: options } = await creator.client.call(ai.listModelOptions, {
      query: { taskType: 'IMAGE_GENERATION', projectId },
    });
    expect(options.find((option) => option.modelId === modelId)).toMatchObject({
      eligible: true,
      estimateMicrosUsd: 0,
      capabilities: { selfHosted: true },
    });

    const items = faces();
    const key = randomUUID();
    const jobs = await order(items, key);
    expect(jobs).toHaveLength(FACES_PER_ROUND);
    expect(new Set(jobs.map(({ queuedAt }) => queuedAt)).size).toBe(1);
    // The second press with the same key: the same four.
    expect((await order(items, key)).map(({ id }) => id)).toEqual(jobs.map(({ id }) => id));

    await settle();
    const list = await creator.client.call(ai.listJobs, {
      query: { projectId, characterId, taskType: ['IMAGE_GENERATION'], limit: 40 },
    });
    expect(list.items.map(({ id }) => id).sort()).toEqual(jobs.map(({ id }) => id).sort());
    expect(
      list.items.map(({ status, modelKey, actualCostMicrosUsd }) => [status, modelKey, actualCostMicrosUsd]),
    ).toEqual(Array.from({ length: FACES_PER_ROUND }, () => ['SUCCEEDED', KLEIN, 0]));
    expect([...comfy.prompts()].sort()).toEqual(items.map(({ input }) => input.prompt).sort());
    expect(new Set(comfy.seeds()).size).toBe(FACES_PER_ROUND);
    for (const { id } of jobs) {
      const [result] = (await read(id)).results;
      expect(result!.asset).toMatchObject({
        kind: 'IMAGE',
        status: 'READY',
        width: 832,
        height: 1216,
        projectId,
      });
      expect(result!.asset!.thumbnailUrl).toEqual(expect.any(String));
    }
  }, 120_000);

  it('draws the full height from the chosen face, which is his photo then', async () => {
    const { items: jobs } = await creator.client.call(ai.listJobs, { query: { projectId, characterId } });
    const { asset } = (await read(jobs[0]!.id)).results[0]!;
    const added = await creator.client.call(characters.addReference, {
      params: { characterId },
      body: { assetId: asset!.id, kind: 'FACE_FRONT', isPrimary: true },
    });
    expect(added.asset.id).toBe(asset!.id);

    const before = comfy.graphs.length;
    const body = item({
      prompt: actorBodyPrompt(ASK),
      settings: { resolution: BODY_SIZE, aspectRatio: '9:16', count: 1 },
      references: [{ assetId: asset!.id, kind: 'FACE_FRONT' as ReferenceKind }],
    });
    const [first] = await order([body, body]);
    await settle();
    expect(comfy.uploads).toBeGreaterThan(0);
    const graphs = comfy.graphs.slice(before);
    expect(graphs).toHaveLength(2);
    for (const graph of graphs)
      expect(Object.values(graph).map(({ class_type: type }) => type)).toEqual(
        expect.arrayContaining(['LoadImage', 'ReferenceLatent']),
      );
    const job = await read(first!.id);
    expect(job.results[0]!.asset).toMatchObject({ status: 'READY', width: 1088, height: 1920 });
    expect(job.input).toMatchObject({ references: [{ assetId: asset!.id }] });
  }, 120_000);

  it('reads his own line too: the English words cannot hide what he asked for', async () => {
    for (const [text, rule] of [
      ['Девочка 12 лет', 'MINORS'],
      ['Копия Анджелины Джоли', 'REAL_PERSON'],
      ['похож на брэда питта', 'REAL_PERSON'],
      ['похожа на Анну Иванову', 'LIKENESS'],
      ['Женщина в чёрном кружевном белье', 'NUDITY'],
    ] as const) {
      const { estimateToken, blockers } = await priced([
        { ...faces()[0]!, input: { ...faces()[0]!.input, text } },
      ]);
      expect(estimateToken).toBeNull();
      expect(blockers[0]).toMatchObject({ code: 'PROMPT_BLOCKED', found: { rule } });
    }
  });

  it('waits while the video card is busy, says who has it, and can be cancelled', async () => {
    await writeFile(lock, 'GPU in use by: lab pid=1 host=elsewhere lock=x, started 2026-12-24 10:00.');
    try {
      const before = comfy.graphs.length;
      const jobs = await order(faces(1));
      await app.jobs.drain(['ai.dispatch']);
      const waiting = await Promise.all(jobs.map(({ id }) => read(id)));
      expect(waiting.every(({ status }) => status === 'QUEUED')).toBe(true);
      const told = waiting.find(({ errorClass }) => errorClass !== null);
      expect(told).toMatchObject({ errorClass: 'PROVIDER_CAPACITY', attemptCount: 0 });
      expect(told!.errorMessage).toContain('GPU занята');
      for (const { id } of [...jobs].reverse())
        expect((await creator.client.call(ai.cancelJob, { params: { jobId: id }, body: {} })).status).toBe(
          'CANCELLED',
        );
      expect(comfy.graphs).toHaveLength(before);
    } finally {
      await rm(lock, { force: true });
    }
  });

  it('says that ComfyUI went off, first at the pictures that were ordered and then before an order', async () => {
    const jobs = await order(faces(2));
    await comfy.stop();
    await app.jobs.drain(['ai.dispatch']);
    const waiting = await Promise.all(jobs.map(({ id }) => read(id)));
    // The screen reads these two (apps/web, studio-actors/drawing.ts, troubleOf).
    expect(waiting.map(({ status, errorClass }) => [status, errorClass])).toEqual(
      jobs.map(() => ['QUEUED', 'TRANSIENT']),
    );
    expect(waiting[0]!.errorMessage).toContain('ComfyUI not running');
    for (const { id } of [...jobs].reverse())
      await creator.client.call(ai.cancelJob, { params: { jobId: id }, body: {} });

    // The adapter and the registry keep the answer of the program for some seconds.
    const registry = app.get(AiAdapterRegistry);
    registry.forget();
    (Reflect.get(registry.get('comfyui')!, 'configuredCache') as Map<string, unknown>).clear();
    const { items: options } = await creator.client.call(ai.listModelOptions, {
      query: { taskType: 'IMAGE_GENERATION', projectId },
    });
    expect(options.find((option) => option.modelId === modelId)).toMatchObject({
      eligible: false,
      exclusionReasons: ['PROVIDER_NOT_CONFIGURED'],
    });
    const { estimateToken, blockers } = await priced(faces(2));
    expect(estimateToken).toBeNull();
    expect(blockers[0]).toMatchObject({ code: 'INTEGRATION_AWAITING_CONFIGURATION' });
  });
});
