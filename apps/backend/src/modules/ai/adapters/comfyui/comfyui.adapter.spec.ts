/**
 * The ComfyUI adapter against a fake ComfyUI HTTP server on 127.0.0.1 (a random port). No real ComfyUI, no GPU.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ProviderError, type AdapterImageInput, type AdapterJobInput } from '../adapter.types';
import { ComfyUiAdapter, promptIdFor, uploadNameFor, type ComfyUiAdapterOptions } from './comfyui.adapter';
import { KLEIN_FILES, WAN5B_FILES, buildWan5b } from './graphs';

type QueueItem = [number, string, unknown, Record<string, unknown>, string[]];

interface Hit {
  method: string;
  path: string;
  body: string;
}

/** Just enough of ComfyUI's HTTP API for the adapter. */
class FakeComfy {
  server!: Server;
  url = '';
  hits: Hit[] = [];
  promptMode: 'accept' | 'node_errors' | 'hang' | 'server_error' = 'accept';
  running: QueueItem[] = [];
  pending: QueueItem[] = [];
  history: Record<string, unknown> = {};
  /** Path prefixes that never answer (a ComfyUI busy sampling or swapping). */
  hang: string[] = [];
  files: Record<string, string[]> = {
    UNETLoader: [KLEIN_FILES.unet, WAN5B_FILES.unet],
    CLIPLoader: [KLEIN_FILES.textEncoder, WAN5B_FILES.textEncoder],
    VAELoader: [KLEIN_FILES.vae, WAN5B_FILES.vae],
    LoraLoaderModelOnly: [WAN5B_FILES.loraFew, WAN5B_FILES.loraCfg],
  };
  private number = 0;

  async start(): Promise<void> {
    this.server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve) => this.server.listen(0, '127.0.0.1', resolve));
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  count(method: string, path: string): number {
    return this.hits.filter((h) => h.method === method && h.path === path).length;
  }

  last(method: string, path: string): Hit | undefined {
    return [...this.hits].reverse().find((h) => h.method === method && h.path === path);
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = Buffer.concat(chunks).toString('latin1');
    const url = new URL(req.url ?? '/', 'http://x');
    this.hits.push({ method: req.method ?? 'GET', path: url.pathname, body });
    const json = (status: number, value: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    const route = `${req.method} ${url.pathname}`;
    if (this.hang.some((p) => url.pathname.startsWith(p))) return;
    if (route === 'GET /system_stats') {
      return json(200, {
        system: { comfyui_version: 'fake' },
        devices: [
          {
            name: 'cuda:0 NVIDIA GeForce RTX 4070',
            type: 'cuda',
            vram_total: 8 * 1024 ** 3,
            vram_free: 6 * 1024 ** 3,
          },
        ],
      });
    }
    if (req.method === 'GET' && url.pathname.startsWith('/object_info/')) {
      const loader = url.pathname.slice('/object_info/'.length);
      const input = {
        UNETLoader: 'unet_name',
        CLIPLoader: 'clip_name',
        VAELoader: 'vae_name',
        LoraLoaderModelOnly: 'lora_name',
      }[loader]!;
      // LoraLoaderModelOnly in the v3 COMBO form, the others in the classic list form
      const spec =
        loader === 'LoraLoaderModelOnly'
          ? ['COMBO', { options: this.files[loader] }]
          : [this.files[loader], {}];
      return json(200, { [loader]: { input: { required: { [input]: spec } } } });
    }
    if (route === 'POST /upload/image') {
      const name = /filename="([^"]+)"/.exec(body)?.[1] ?? 'unknown.png';
      return json(200, { name, subfolder: '', type: 'input' });
    }
    if (route === 'POST /prompt') {
      if (this.promptMode === 'hang') return; // never answers: the client times out after sending
      if (this.promptMode === 'server_error') return json(500, { error: 'boom' });
      const data = JSON.parse(body) as {
        prompt: unknown;
        prompt_id?: string;
        client_id: string;
        extra_data: Record<string, unknown>;
      };
      if (this.promptMode === 'node_errors') {
        return json(400, {
          error: { type: 'prompt_outputs_failed_validation', message: 'Prompt outputs failed validation' },
          node_errors: {
            unet: {
              class_type: 'UNETLoader',
              errors: [{ message: 'Value not in list', details: 'unet_name: x' }],
            },
          },
        });
      }
      const id = data.prompt_id ?? `srv-${++this.number}`;
      this.pending.push([
        ++this.number,
        id,
        data.prompt,
        { ...data.extra_data, client_id: data.client_id },
        ['save'],
      ]);
      return json(200, { prompt_id: id, number: this.number, node_errors: {} });
    }
    if (route === 'GET /queue')
      return json(200, { queue_running: this.running, queue_pending: this.pending });
    if (route === 'POST /queue') {
      const del = (JSON.parse(body) as { delete?: string[] }).delete ?? [];
      this.pending = this.pending.filter((i) => !del.includes(i[1]));
      res.writeHead(200).end();
      return;
    }
    if (route === 'POST /interrupt') {
      const id = (JSON.parse(body || '{}') as { prompt_id?: string }).prompt_id;
      const item = this.running.find((i) => i[1] === id);
      this.running = this.running.filter((i) => i[1] !== id);
      if (item)
        this.history[item[1]] = this.entry(item, 'error', [['execution_interrupted', { prompt_id: id }]]);
      res.writeHead(200).end();
      return;
    }
    if (route === 'POST /free') {
      res.writeHead(200).end();
      return;
    }
    if (route === 'GET /history') return json(200, this.history);
    if (req.method === 'GET' && url.pathname.startsWith('/history/')) {
      const id = decodeURIComponent(url.pathname.slice('/history/'.length));
      return json(200, id in this.history ? { [id]: this.history[id] } : {});
    }
    res.writeHead(404).end();
  }

  /** Moves a pending prompt to running. */
  start1(id: string): void {
    const item = this.pending.find((i) => i[1] === id)!;
    this.pending = this.pending.filter((i) => i !== item);
    this.running.push(item);
  }

  /** Finishes a queued or running prompt with a status and outputs. */
  finish(
    id: string,
    status: 'success' | 'error',
    messages: [string, Record<string, unknown>][],
    outputs = {},
  ): void {
    const item = [...this.running, ...this.pending].find((i) => i[1] === id)!;
    this.running = this.running.filter((i) => i[1] !== id);
    this.pending = this.pending.filter((i) => i[1] !== id);
    this.history[id] = this.entry(item, status, messages, outputs);
  }

  private entry(item: QueueItem, status: string, messages: unknown[], outputs = {}) {
    return {
      prompt: item,
      outputs,
      status: { status_str: status, completed: status === 'success', messages },
    };
  }
}

const WAN = 'local-oss.wan@2.2-ti2v-5b-fp16+longlive-4step';
const KLEIN = 'local-oss.flux2@klein-4b-fp8';

const image = (assetId: string): AdapterImageInput => ({
  assetId,
  sha256: '0123456789abcdef'.repeat(4),
  bytes: () => Promise.resolve(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
});

const take = (over: Partial<AdapterJobInput> = {}): AdapterJobInput => ({
  taskType: 'VIDEO_GENERATION',
  modelKey: WAN,
  recipe: { steps: 4, cfg: 1, shift: 5 },
  prompt:
    'She looks up at the light. ⟦cam⟧The camera holds still.⟦/cam⟧ Cinematic film scene, realistic physics, natural motion.',
  negativePrompt: null,
  startImage: image('asset_key_1'),
  refs: [],
  width: 704,
  height: 1280,
  frames: 73,
  seed: 2,
  ...over,
});

const ctx = (jobId = 'job_1', n = 1) => ({ jobId, attemptKey: `${jobId}:${n}` });

async function caught(p: Promise<unknown>): Promise<ProviderError> {
  try {
    await p;
  } catch (error) {
    expect(error).toBeInstanceOf(ProviderError);
    return error as ProviderError;
  }
  throw new Error('expected a ProviderError');
}

const FAST = { statusMs: 2_000, submitMs: 300, uploadMs: 2_000, probeMs: 2_000, controlMs: 2_000 };

describe('ComfyUiAdapter', () => {
  let comfy: FakeComfy;
  let dir: string;
  const adapter = (over: Partial<ComfyUiAdapterOptions> = {}) =>
    new ComfyUiAdapter({
      baseUrl: comfy.url,
      timeouts: FAST,
      cancelSettleMs: 2_000,
      configuredTtlMs: 0,
      sleep: () => Promise.resolve(),
      ...over,
    });

  beforeEach(async () => {
    comfy = new FakeComfy();
    await comfy.start();
    dir = mkdtempSync(join(tmpdir(), 'comfy-lock-'));
  });

  afterEach(async () => {
    await comfy.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  it('submit: uploads the start frame as dst_<assetId>_<sha8>.png and queues the graph with the job id (accepted)', async () => {
    const a = adapter();
    const result = await a.submit(take(), ctx());
    expect(result).toEqual({
      kind: 'ACCEPTED',
      providerRequestId: promptIdFor('job_1:1'),
      pollAfterMs: 5_000,
    });

    expect(comfy.last('POST', '/upload/image')!.body).toContain('filename="dst_asset_key_1_01234567.png"');
    expect(comfy.last('POST', '/upload/image')!.body).toMatch(/name="overwrite"\r\n\r\nfalse/);
    const sent = JSON.parse(comfy.last('POST', '/prompt')!.body) as {
      prompt: Record<string, { class_type: string; inputs: Record<string, unknown> }>;
      client_id: string;
      prompt_id: string;
      extra_data: Record<string, unknown>;
    };
    expect(sent.client_id).toBe('job_1:1');
    expect(sent.extra_data.dastovia_job).toBe('job_1');
    expect(sent.prompt.img!.inputs.image).toBe(uploadNameFor(image('asset_key_1')));
    // preset markers never reach the model
    expect(sent.prompt.pos!.inputs.text).toBe(
      'She looks up at the light. The camera holds still. Cinematic film scene, realistic physics, natural motion.',
    );
    expect(sent.prompt.save!.class_type).toBe('SaveVideo');
    expect(sent.prompt.ks!.inputs).toMatchObject({ seed: 2, steps: 4, cfg: 1 });
  });

  it('submit: a klein key uploads its refs and builds the klein graph', async () => {
    await adapter().submit(
      take({
        taskType: 'IMAGE_GENERATION',
        modelKey: KLEIN,
        startImage: null,
        refs: [image('r1'), image('r2')],
        frames: null,
        width: 1088,
        height: 1920,
      }),
      ctx('job_k'),
    );
    expect(comfy.count('POST', '/upload/image')).toBe(2);
    const sent = JSON.parse(comfy.last('POST', '/prompt')!.body) as {
      prompt: Record<string, { class_type: string }>;
    };
    expect(sent.prompt.ref1!.class_type).toBe('ReferenceLatent');
    expect(sent.prompt.save!.class_type).toBe('SaveImage');
  });

  it('submit: invalid input is refused before anything is sent', async () => {
    const e = await caught(adapter().submit(take({ width: 700, frames: 72 }), ctx()));
    expect(e.code).toBe('INVALID_INPUT');
    expect(e.mayHaveBeenAccepted).toBe(false);
    expect(comfy.hits).toEqual([]);
  });

  it('submit: node_errors → INVALID_INPUT, not accepted', async () => {
    comfy.promptMode = 'node_errors';
    const e = await caught(adapter().submit(take(), ctx()));
    expect(e.code).toBe('INVALID_INPUT');
    expect(e.mayHaveBeenAccepted).toBe(false);
    expect(e.message).toContain('Ошибка графа ComfyUI');
    expect(e.message).toContain('UNETLoader unet: Value not in list');
  });

  it('submit: connection refused → TRANSIENT, not accepted', async () => {
    const url = comfy.url;
    await comfy.stop();
    const a = new ComfyUiAdapter({ baseUrl: url, timeouts: FAST });
    const e = await caught(a.submit(take({ startImage: null, prompt: 'An empty hall at night.' }), ctx()));
    expect(e.code).toBe('TRANSIENT');
    expect(e.mayHaveBeenAccepted).toBe(false);
    const up = await caught(a.submit(take(), ctx()));
    expect(up.code).toBe('TRANSIENT');
    await comfy.start(); // afterEach stops it again
  });

  it('submit: a timeout after sending → UNKNOWN_STATE and /prompt is never sent a second time', async () => {
    comfy.promptMode = 'hang';
    const e = await caught(adapter().submit(take(), ctx()));
    expect(e.code).toBe('UNKNOWN_STATE');
    expect(e.mayHaveBeenAccepted).toBe(true);
    await new Promise((r) => setTimeout(r, 400));
    expect(comfy.count('POST', '/prompt')).toBe(1);
  });

  it('submit: a 500 from /prompt is UNKNOWN_STATE (it may be queued)', async () => {
    comfy.promptMode = 'server_error';
    const e = await caught(adapter().submit(take(), ctx()));
    expect(e.code).toBe('UNKNOWN_STATE');
    expect(e.mayHaveBeenAccepted).toBe(true);
    expect(comfy.count('POST', '/prompt')).toBe(1);
  });

  it('poll: queued and running → RUNNING; finished → DONE with /view urls and facts; gone → NOT_FOUND', async () => {
    const a = adapter();
    const { providerRequestId: id } = await a.submit(take({ frames: 97 }), ctx());
    expect(await a.poll(id)).toEqual({ state: 'RUNNING', progress: { stage: 'queued' } });
    comfy.start1(id);
    expect(await a.poll(id)).toEqual({ state: 'RUNNING', progress: { stage: 'running' } });
    comfy.finish(
      id,
      'success',
      [
        ['execution_start', { timestamp: 1_000 }],
        ['execution_success', { timestamp: 208_000 }],
      ],
      {
        save: {
          images: [{ filename: 'take_00001_.mp4', subfolder: 'dastovia', type: 'output' }],
          animated: [true],
        },
      },
    );
    const done = await a.poll(id);
    expect(done.state).toBe('DONE');
    if (done.state !== 'DONE') return;
    expect(done.files).toEqual([
      {
        url: `${comfy.url}/view?filename=take_00001_.mp4&subfolder=dastovia&type=output`,
        kind: 'VIDEO',
        seed: 2,
        width: 704,
        height: 1280,
        durationMs: 4042,
        fileName: 'take_00001_.mp4',
      },
    ]);
    expect(done.meta).toMatchObject({ frames: 97, steps: 4, cfg: 1, shift: 5, executionMs: 207_000 });
    expect(done.meta.graphHash).toMatch(/^[0-9a-f]{64}$/);
    expect(await a.poll('no-such-prompt')).toEqual({ state: 'NOT_FOUND' });
  });

  it('poll: an out-of-memory execution error → PROVIDER_CAPACITY; another error → INVALID_INPUT', async () => {
    const a = adapter();
    const { providerRequestId: id } = await a.submit(take(), ctx());
    comfy.finish(id, 'error', [
      ['execution_start', {}],
      [
        'execution_error',
        {
          node_type: 'KSampler',
          exception_type: 'torch.OutOfMemoryError',
          exception_message: 'CUDA out of memory. Tried to allocate 2.00 GiB',
        },
      ],
    ]);
    const oom = await a.poll(id);
    expect(oom.state).toBe('FAILED');
    if (oom.state === 'FAILED') {
      expect(oom.error.code).toBe('PROVIDER_CAPACITY');
      expect(oom.error.message).toContain('Не хватило видеопамяти');
    }
    const { providerRequestId: id2 } = await a.submit(take(), ctx('job_2'));
    comfy.finish(id2, 'error', [
      [
        'execution_error',
        { node_type: 'LoadImage', exception_type: 'FileNotFoundError', exception_message: 'no file' },
      ],
    ]);
    const bad = await a.poll(id2);
    expect(bad.state === 'FAILED' && bad.error.code).toBe('INVALID_INPUT');
    expect(bad.state === 'FAILED' && bad.error.message).toContain('Ошибка графа ComfyUI (LoadImage)');
  });

  it('poll: ComfyUI unreachable → TRANSIENT thrown (the poller tries later), never NOT_FOUND', async () => {
    const a = adapter();
    const { providerRequestId: id } = await a.submit(take(), ctx());
    await comfy.stop();
    const e = await caught(a.poll(id));
    expect(e.code).toBe('TRANSIENT');
    await comfy.start();
  });

  it('cancel: a pending prompt is deleted from the queue, nothing is interrupted', async () => {
    const a = adapter();
    const { providerRequestId: id } = await a.submit(take(), ctx());
    await a.cancel(id);
    expect(JSON.parse(comfy.last('POST', '/queue')!.body)).toEqual({ delete: [id] });
    expect(comfy.count('POST', '/interrupt')).toBe(0);
    expect(comfy.pending).toEqual([]);
  });

  it('cancel: a running prompt is interrupted by its id', async () => {
    const a = adapter();
    const { providerRequestId: id } = await a.submit(take(), ctx());
    comfy.start1(id);
    await a.cancel(id);
    expect(JSON.parse(comfy.last('POST', '/interrupt')!.body)).toEqual({ prompt_id: id });
    expect(comfy.count('POST', '/queue')).toBe(0);
    expect(comfy.running).toEqual([]);
  });

  it('poll after an interrupt (status_str error + execution_interrupted) → TRANSIENT, not a graph error', async () => {
    const a = adapter();
    const { providerRequestId: id } = await a.submit(take(), ctx());
    comfy.start1(id);
    await a.cancel(id);
    const r = await a.poll(id);
    expect(r.state).toBe('FAILED');
    const error = (r as { error: ProviderError }).error;
    expect(error.code).toBe('TRANSIENT');
    expect(error.message).not.toContain('Ошибка графа');

    // an owner's stop in the ComfyUI UI, recorded the same way, while the prompt was running
    const { providerRequestId: id2 } = await a.submit(take(), ctx('job_2'));
    comfy.start1(id2);
    comfy.finish(id2, 'error', [
      ['execution_start', { prompt_id: id2 }],
      ['execution_interrupted', { prompt_id: id2, node_type: 'KSampler' }],
    ]);
    const r2 = await a.poll(id2);
    expect((r2 as { error: ProviderError }).error.code).toBe('TRANSIENT');
  });

  it('findByJob: finds the prompt of a job in the queue or the history, never resubmits', async () => {
    const a = adapter();
    const { providerRequestId: id } = await a.submit(take(), ctx('job_q'));
    expect(await a.findByJob('job_q')).toEqual({ providerRequestId: id });
    comfy.finish(id, 'success', [], {});
    expect(await a.findByJob('job_q')).toEqual({ providerRequestId: id });
    expect(await a.findByJob('job_other')).toBeNull();
    expect(comfy.count('POST', '/prompt')).toBe(1);
  });

  it('findByJob: a lost answer (timeout after send) is found by the job id', async () => {
    comfy.promptMode = 'hang';
    const a = adapter();
    await caught(a.submit(take(), ctx('job_lost')));
    // ComfyUI did queue it, the answer was lost
    comfy.pending.push([1, promptIdFor('job_lost:1'), {}, { dastovia_job: 'job_lost' }, []]);
    expect(await a.findByJob('job_lost')).toEqual({ providerRequestId: promptIdFor('job_lost:1') });
    expect(comfy.count('POST', '/prompt')).toBe(1);
  });

  describe('GPU lock', () => {
    const lockFile = () => join(dir, 'GPU_LOCK.txt');

    it('a foreign lock → PROVIDER_CAPACITY «GPU занята», the file is untouched and nothing is sent', async () => {
      const text =
        'GPU in use by: vyora-lab tools pid=4242 host=lab lock=abc, started 2026-12-20 12:08.\nDo not stop ComfyUI.\n';
      writeFileSync(lockFile(), text, 'utf8');
      const e = await caught(adapter({ gpuLockPath: lockFile() }).submit(take(), ctx()));
      expect(e.code).toBe('PROVIDER_CAPACITY');
      expect(e.mayHaveBeenAccepted).toBe(false);
      expect(e.retryAfterMs).toBeGreaterThan(0);
      expect(e.message).toBe('GPU занята: vyora-lab tools pid=4242 host=lab lock=abc');
      expect(readFileSync(lockFile(), 'utf8')).toBe(text);
      expect(comfy.count('POST', '/prompt')).toBe(0);
      expect(comfy.count('POST', '/upload/image')).toBe(0);
    });

    it('our lock: taken on submit in the lab format, released once the prompt has left the queue', async () => {
      const a = adapter({ gpuLockPath: lockFile() });
      const { providerRequestId: id } = await a.submit(take(), ctx());
      const text = readFileSync(lockFile(), 'utf8');
      expect(text).toMatch(
        /^GPU in use by: dastovia-backend pid=\d+ host=\S+ lock=[0-9a-f]{12}, started \d{4}-\d\d-\d\d \d\d:\d\d\./,
      );
      expect((await a.test()).details.lockOwner).toMatch(/^dastovia-backend pid=/);
      // a second take while the first is queued shares the lock
      const { providerRequestId: id2 } = await a.submit(take(), ctx('job_2'));
      comfy.finish(id, 'success', [], {
        save: { images: [{ filename: 'a.mp4', subfolder: 'dastovia', type: 'output' }] },
      });
      await a.poll(id);
      expect(existsSync(lockFile())).toBe(true);
      await a.cancel(id2);
      expect(existsSync(lockFile())).toBe(false);
    });

    it('is released when the submit is refused, kept while the answer is lost', async () => {
      comfy.promptMode = 'node_errors';
      const a = adapter({ gpuLockPath: lockFile() });
      await caught(a.submit(take(), ctx()));
      expect(existsSync(lockFile())).toBe(false);
      comfy.promptMode = 'hang';
      await caught(a.submit(take(), ctx('job_lost')));
      expect(existsSync(lockFile())).toBe(true);
      expect(await a.findByJob('job_lost')).toBeNull();
      expect(existsSync(lockFile())).toBe(false);
    });

    it('is not used for a remote ComfyUI or without COMFYUI_GPU_LOCK_PATH', async () => {
      writeFileSync(lockFile(), 'GPU in use by: someone else\n', 'utf8');
      const remote = new ComfyUiAdapter({
        baseUrl: comfy.url.replace('127.0.0.1', 'localhost'),
        timeouts: FAST,
      });
      await remote.submit(take(), ctx('job_a')); // no lock path: not checked
      // a non-local host never takes the lock (resolution is not needed: estimate only)
      const far = new ComfyUiAdapter({ baseUrl: 'http://gpu-box.internal:8188', gpuLockPath: lockFile() });
      expect(far.estimate(take()).errors).toEqual([]);
      expect(readFileSync(lockFile(), 'utf8')).toBe('GPU in use by: someone else\n');
    });
  });

  describe('test() and configured()', () => {
    it('reports devices, VRAM and no missing files when everything is there', async () => {
      const r = await adapter().test();
      expect(r.ok).toBe(true);
      expect(r.latencyMs).not.toBeNull();
      expect(r.details).toEqual({
        devices: ['cuda:0 NVIDIA GeForce RTX 4070'],
        vramFreeMb: 6144,
        vramTotalMb: 8192,
        missingFiles: [],
        lockOwner: null,
      });
      expect(await adapter().configured()).toEqual({ ok: true });
    });

    it('lists missing model files and reports «awaiting files»', async () => {
      comfy.files.UNETLoader = [KLEIN_FILES.unet];
      comfy.files.LoraLoaderModelOnly = [];
      const r = await adapter().test();
      expect(r.ok).toBe(false);
      expect(r.details.missingFiles).toEqual([WAN5B_FILES.unet, WAN5B_FILES.loraFew, WAN5B_FILES.loraCfg]);
      expect(await adapter().configured()).toEqual({
        ok: false,
        reason: `awaiting files: ${WAN5B_FILES.unet}, ${WAN5B_FILES.loraFew}, ${WAN5B_FILES.loraCfg}`,
      });
    });

    it('configured(model) asks only for the files of that model: stills work after the 5B weights are gone', async () => {
      comfy.files.UNETLoader = [KLEIN_FILES.unet];
      comfy.files.LoraLoaderModelOnly = [];
      let t = 1_000_000;
      const a = adapter({ now: () => t, configuredTtlMs: 15_000 });
      const objectInfoHits = () => comfy.hits.filter((h) => h.path.startsWith('/object_info/')).length;
      expect(await a.configured(KLEIN)).toEqual({ ok: true });
      expect(await a.configured(WAN)).toEqual({
        ok: false,
        reason: `awaiting files: ${WAN5B_FILES.unet}, ${WAN5B_FILES.loraFew}, ${WAN5B_FILES.loraCfg}`,
      });
      expect(objectInfoHits()).toBe(4); // one list answers for both models

      t += 60_000; // the list with gaps is read again, so files copied meanwhile are found
      expect(await a.configured(KLEIN)).toEqual({ ok: true });
      expect(objectInfoHits()).toBe(4);
      comfy.files.UNETLoader = [KLEIN_FILES.unet, WAN5B_FILES.unet];
      comfy.files.LoraLoaderModelOnly = [WAN5B_FILES.loraFew, WAN5B_FILES.loraCfg];
      expect(await a.configured(WAN)).toEqual({ ok: true });
      expect(objectInfoHits()).toBe(8);

      // A render of one model that was ready does not make a model ready that never was.
      const b = adapter();
      comfy.files.UNETLoader = [KLEIN_FILES.unet];
      expect(await b.configured(KLEIN)).toEqual({ ok: true });
      await b.submit(
        take({ taskType: 'IMAGE_GENERATION', modelKey: KLEIN, startImage: null, frames: null }),
        ctx(),
      );
      expect((await b.configured(WAN)).ok).toBe(false);
    });

    it('configured() probes /object_info with the short probe timeout, not the 240 s status timeout', async () => {
      comfy.hang = ['/object_info/'];
      const a = adapter({ timeouts: { ...FAST, statusMs: 60_000, probeMs: 200 } });
      const started = Date.now();
      const r = await a.configured();
      expect(Date.now() - started).toBeLessThan(5_000);
      expect(r.ok).toBe(false);
      expect((r as { reason: string }).reason).toMatch(/^ComfyUI \/object_info failed/);
    });

    it('configured() caches a complete file list and stays ready while ComfyUI is busy after a success', async () => {
      let t = 1_000_000;
      const a = adapter({ timeouts: { ...FAST, probeMs: 200 }, now: () => t });
      expect(await a.configured()).toEqual({ ok: true });
      const objectInfoHits = () => comfy.hits.filter((h) => h.path.startsWith('/object_info/')).length;
      expect(objectInfoHits()).toBe(4);

      t += 60_000;
      expect(await a.configured()).toEqual({ ok: true });
      expect(objectInfoHits()).toBe(4); // the complete list is reused

      comfy.hang = ['/system_stats', '/object_info/']; // sampling or swapping: probes time out
      t += 60_000;
      expect(await a.configured()).toEqual({ ok: true });

      t += 31 * 60_000; // no good answer for longer than the grace: it is reported
      const late = await a.configured();
      expect(late.ok).toBe(false);
      expect((late as { reason: string }).reason).toMatch(/^ComfyUI not answering at /);
    });

    it('configured() does not probe while a prompt of ours is in flight, and reports a stopped ComfyUI', async () => {
      const a = adapter();
      expect(await a.configured()).toEqual({ ok: true });
      const { providerRequestId: id } = await a.submit(take(), ctx());
      const before = comfy.hits.length;
      expect(await a.configured()).toEqual({ ok: true });
      expect(comfy.hits.length).toBe(before);

      comfy.finish(id, 'error', [['execution_error', { exception_message: 'x' }]]);
      await a.poll(id); // the prompt has left the queue
      const url = comfy.url;
      await comfy.stop();
      await a.configured(); // the first call may still meet the closed keep-alive socket
      expect(await a.configured()).toEqual({ ok: false, reason: `ComfyUI not running at ${url}` });
      await comfy.start();
    });

    it('without COMFYUI_URL or with ComfyUI stopped it says so', async () => {
      expect(await new ComfyUiAdapter({ baseUrl: null }).configured()).toEqual({
        ok: false,
        reason: 'set COMFYUI_URL',
      });
      const url = comfy.url;
      await comfy.stop();
      const r = await new ComfyUiAdapter({ baseUrl: url, timeouts: FAST }).test();
      expect(r.ok).toBe(false);
      expect(r.message).toBe(`ComfyUI not running at ${url}`);
      await comfy.start();
    });
  });

  it('estimate: $0, ETA from the measured timings, lint warnings and recipe errors', () => {
    const a = new ComfyUiAdapter({ baseUrl: null });
    expect(a.estimate(take())).toEqual({ costMicrosUsd: 0n, etaSec: 100, warnings: [], errors: [] });
    expect(a.estimate(take({ frames: 97 })).etaSec).toBe(207);
    expect(a.estimate(take({ width: 480, height: 832 })).etaSec).toBe(50);
    const key = take({
      taskType: 'IMAGE_GENERATION',
      modelKey: KLEIN,
      startImage: null,
      refs: [image('r')],
      frames: null,
      width: 1088,
      height: 1920,
    });
    expect(a.estimate(key).etaSec).toBe(13);
    const warned = a.estimate(take({ prompt: 'Tears run down her cheeks.', frames: 97 }));
    expect(warned.warnings.map((w) => w.ruleId)).toEqual(['tears-cheek', 'frames-long']);
    expect(a.estimate(take({ frames: 72 })).errors.map((w) => w.ruleId)).toEqual(['frames-4k1']);
    expect(a.estimate(take({ modelKey: 'kling.video@3' })).etaSec).toBeNull();
    // registry timings in the recipe win over the defaults
    expect(a.estimate(take({ recipe: { timings: { etaSec: [{ frames: 73, sec: 88 }] } } })).etaSec).toBe(88);
  });

  it('cleanup asks ComfyUI to unload models and free memory', async () => {
    await adapter().cleanup([]);
    expect(JSON.parse(comfy.last('POST', '/free')!.body)).toEqual({ unload_models: true, free_memory: true });
  });

  it('promptIdFor is a canonical lowercase UUID, stable per attempt', () => {
    const id = promptIdFor('job_1:1');
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(promptIdFor('job_1:1')).toBe(id);
    expect(promptIdFor('job_1:2')).not.toBe(id);
    // the graph the adapter sends is the pure builder's graph
    expect(buildWan5b({ prompt: 'p', startImage: null, seed: 1 }).graph.save!.class_type).toBe('SaveVideo');
  });
});
