import { writeFile } from 'node:fs/promises';
import {
  ForeignHostError,
  ProviderError,
  type AdapterImageInput,
  type AdapterJobInput,
  type ProviderFile,
} from '../adapter.types';
import { ALIBABA_HAPPYWAN_KEY, ALIBABA_HAPPYWAN_PRIME_KEY, AlibabaAdapter } from './alibaba.adapter';
import { FAL_HAPPYWAN_KEY, FalAdapter } from './fal.adapter';
import { FAKE_ALIBABA_KEY, FAKE_FAL_KEY, FakeSellers, type SellerReply } from './fake-sellers.fixture-spec';
import { sizeOf } from './pictures';

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 1)]);
const JPEG_URI = `data:image/jpeg;base64,${JPEG.toString('base64')}`;
const FAL_TASK = '0b1c2d3e-1111-4222-8333-444455556666';
const ALI_TASK = '9f8e7d6c-1111-4222-8333-444455556666';
const ALI_HOST = 'llm-example12.ap-southeast-1.maas.aliyuncs.com';

/** `width` null: the media library does not know the size. */
const picture = (
  bytes: Buffer = JPEG,
  width: number | null = 1080,
  height: number | null = width,
): AdapterImageInput => ({
  assetId: 'asset',
  sha256: '',
  width,
  height,
  bytes: async () => bytes,
});
/** Only the header: what our code reads of a JPEG or a PNG to know its size. */
const jpegOf = (width: number, height: number): Buffer => {
  const size = Buffer.alloc(4);
  size.writeUInt16BE(height, 0);
  size.writeUInt16BE(width, 2);
  const comment = Buffer.from([0xff, 0xfe, 0x00, 0x06, 1, 2, 3, 4]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    comment,
    Buffer.from([0xff, 0xff, 0xc2, 0x00, 0x0b, 0x08]),
    size,
    Buffer.alloc(8),
  ]);
};
const pngOf = (width: number, height: number): Buffer => {
  const header = Buffer.alloc(24);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).copy(header);
  header.write('IHDR', 12, 'latin1');
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return header;
};

function take(
  extra: Partial<AdapterJobInput> = {},
  ask: Partial<AdapterJobInput['cloud']> = {},
): AdapterJobInput {
  return {
    taskType: 'VIDEO_GENERATION',
    modelKey: FAL_HAPPYWAN_KEY,
    recipe: {},
    prompt: 'A detective walks through the rain',
    negativePrompt: null,
    startImage: null,
    endImage: null,
    refs: [],
    cloud: {
      resolution: '480p',
      durationSec: 5,
      aspectRatio: '9:16',
      fps: null,
      audio: true,
      region: 'global',
      ...ask,
    },
    width: 480,
    height: 854,
    frames: 120,
    seed: 1,
    ...extra,
  };
}

const failure = async (promise: Promise<unknown>): Promise<ProviderError> => {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(ProviderError);
  return error as ProviderError;
};
const fileOf = (id: string): ProviderFile => ({
  url: `task:${id}`,
  kind: 'VIDEO',
  seed: null,
  width: 0,
  height: 0,
  durationMs: null,
  fileName: 'happywan.mp4',
});

describe('HappyWan at its two sellers (a server on this machine plays both)', () => {
  let sellers: FakeSellers;
  const falFields: Record<string, string> = { api_key: FAKE_FAL_KEY };
  let aliFields: Record<string, string>;
  let falVault: Record<string, string> | null;
  let ffmpegRuns: string[][];
  /** What the picture tool makes. */
  let made: Buffer;

  const deps = (key: string) => ({
    vault: {
      get: async (asked: string) => {
        expect(asked).toBe(key);
        return key === 'fal-ai' ? falVault : aliFields;
      },
    },
    http: sellers,
    tools: {
      ffmpeg: async (args: readonly string[]) => {
        ffmpegRuns.push([...args]);
        await writeFile(args[args.length - 1]!, made);
        return { stdout: Buffer.alloc(0), log: '' };
      },
    },
  });
  const fal = () => new FalAdapter(deps('fal-ai') as ConstructorParameters<typeof FalAdapter>[0]);
  const ali = () =>
    new AlibabaAdapter(deps('alibaba-model-studio') as ConstructorParameters<typeof AlibabaAdapter>[0]);
  const aliTake = (extra: Partial<AdapterJobInput> = {}, ask: Partial<AdapterJobInput['cloud']> = {}) =>
    take({ modelKey: ALIBABA_HAPPYWAN_KEY, ...extra }, { region: 'ap-southeast-1', ...ask });

  beforeAll(async () => {
    sellers = await FakeSellers.open();
  });
  afterAll(() => sellers.close());
  beforeEach(() => {
    sellers.reset();
    ffmpegRuns = [];
    made = JPEG;
    falVault = { ...falFields };
    aliFields = { region: 'ap-southeast-1', workspace_id: 'llm-Example12', api_key: FAKE_ALIBABA_KEY };
  });

  describe('fal.ai', () => {
    const queued = (): SellerReply => ({ json: { request_id: FAL_TASK, status: 'IN_QUEUE' } });

    it('waits for its key and says so', async () => {
      falVault = null;
      expect(await fal().configured()).toEqual({ ok: false, reason: expect.stringContaining('fal.ai') });
      expect(await fal().priceRegion()).toBeNull();
      expect((await fal().test()).ok).toBe(false);
      expect((await failure(fal().submit(take()))).code).toBe('AUTH');
      expect(sellers.requests).toEqual([]);
      falVault = { ...falFields };
      expect(await fal().configured()).toEqual({ ok: true });
      expect(await fal().priceRegion()).toBe('global');
      expect(sellers.requests).toEqual([]);
    });

    it('always sends resolution, ratio, duration and sound, and keeps the safety check on', async () => {
      sellers.answer = queued;
      const result = await fal().submit(take());
      expect(result).toMatchObject({ kind: 'ACCEPTED', providerRequestId: FAL_TASK });
      expect(sellers.requests).toHaveLength(1);
      const [request] = sellers.requests;
      expect(request).toMatchObject({
        method: 'POST',
        host: 'queue.fal.run',
        path: '/alibaba/happy-wan/text-to-video',
        json: {
          prompt: 'A detective walks through the rain',
          resolution: '480p',
          aspect_ratio: '9:16',
          duration: 5,
          audio: true,
          enable_safety_checker: true,
        },
      });
      expect(request!.headers.authorization).toBe(`Key ${FAKE_FAL_KEY}`);
    });

    it('sends frames and references as data URIs, each to its own endpoint', async () => {
      sellers.answer = queued;
      await fal().submit(take({ startImage: picture() }));
      await fal().submit(take({ startImage: picture(), endImage: picture() }));
      await fal().submit(take({ refs: [picture(), picture()] }, { audio: false }));
      expect(sellers.requests.map(({ path }) => path.split('/').pop())).toEqual([
        'image-to-video',
        'image-to-video',
        'reference-to-video',
      ]);
      const [first, both, refs] = sellers.requests.map(({ json }) => json!);
      expect(first).toMatchObject({ start_image_url: JPEG_URI, aspect_ratio: 'adaptive' });
      expect(first).not.toHaveProperty('end_image_url');
      expect(both).toMatchObject({ start_image_url: JPEG_URI, end_image_url: JPEG_URI });
      expect(refs).toMatchObject({
        reference_image_urls: [JPEG_URI, JPEG_URI],
        aspect_ratio: '9:16',
        audio: false,
      });
    });

    it('makes a large picture smaller before it is sent', async () => {
      sellers.answer = queued;
      await fal().submit(take({ startImage: picture(Buffer.concat([JPEG, Buffer.alloc(2_000_000)])) }));
      expect(ffmpegRuns).toHaveLength(1);
      expect(sellers.requests[0]!.json).toMatchObject({ start_image_url: JPEG_URI });
    });

    it('sends no picture outside the limits of the model', async () => {
      sellers.answer = queued;
      expect(sizeOf(jpegOf(900, 7200))).toEqual({ width: 900, height: 7200 });
      expect(sizeOf(pngOf(9000, 6000))).toEqual({ width: 9000, height: 6000 });
      expect(sizeOf(JPEG)).toBeNull();
      expect(sizeOf(Buffer.from('RIFF____WEBP'))).toBeNull();

      // Small as a file, too many pixels: it is made smaller instead of being refused.
      await fal().submit(take({ startImage: picture(pngOf(9000, 6000), 9000, 6000) }));
      expect(ffmpegRuns).toHaveLength(1);
      expect(sellers.requests[0]!.json).toMatchObject({ start_image_url: JPEG_URI });

      // A narrow picture keeps 240 pixels: no step goes below 1920 for a ratio of 8:1.
      ffmpegRuns = [];
      made = Buffer.concat([jpegOf(240, 1920), Buffer.alloc(2_000_000)]);
      const large = Buffer.concat([jpegOf(900, 7200), Buffer.alloc(2_000_000)]);
      expect((await failure(fal().submit(take({ refs: [picture(large, 900, 7200)] })))).code).toBe(
        'TRANSIENT',
      );
      expect(ffmpegRuns.map((args) => /min\((\d+),iw\)/.exec(args.join(' '))![1])).toEqual(
        Array(4).fill('1920'),
      );

      // Too narrow after all, or a size that only the file itself knows: refused before it can be billed.
      sellers.reset();
      made = jpegOf(192, 1920);
      const narrow = Buffer.concat([JPEG, Buffer.alloc(2_000_000)]);
      for (const bytes of [narrow, jpegOf(900, 9000), pngOf(200, 200)]) {
        const error = await failure(fal().submit(take({ startImage: picture(bytes, null) })));
        expect(error).toMatchObject({ code: 'INVALID_INPUT', mayBeCharged: false });
        expect(error.userText).toMatch(/^Картинка \d+x\d+ слишком .*деньги не списаны$/);
      }
      expect(sellers.requests).toEqual([]);
    });

    it('asks once more after the pictures are ready, and sends nothing when the answer is no', async () => {
      sellers.answer = queued;
      const large = picture(Buffer.concat([JPEG, Buffer.alloc(2_000_000)]));
      const seen: number[][] = [];
      const beforeSend = async () => {
        seen.push([ffmpegRuns.length, sellers.requests.length]);
      };
      await fal().submit(take({ startImage: large }), { beforeSend });
      expect(seen).toEqual([[1, 0]]);
      expect(sellers.requests).toHaveLength(1);
      const stop = async () => Promise.reject(new Error('cancelled'));
      await expect(ali().submit(aliTake(), { beforeSend: stop })).rejects.toThrow('cancelled');
      await expect(fal().submit(take(), { beforeSend: stop })).rejects.toThrow('cancelled');
      expect(sellers.requests).toHaveLength(1);
    });

    it('refuses what the model cannot do before anything is sent', async () => {
      const refused: [Partial<AdapterJobInput>, Partial<AdapterJobInput['cloud']>, string][] = [
        [{}, { resolution: '704x1280' }, 'cloud-resolution'],
        [{}, { durationSec: 3.04 }, 'cloud-duration'],
        [{}, { durationSec: 46 }, 'cloud-duration'],
        [{}, { durationSec: 1 }, 'cloud-duration'],
        [{}, { aspectRatio: '4:5' }, 'cloud-ratio'],
        [{ startImage: picture(), refs: [picture()] }, {}, 'cloud-frames-and-refs'],
        [{ endImage: picture() }, {}, 'cloud-last-frame-alone'],
        [{ startImage: picture(JPEG, 120) }, {}, 'cloud-image-size'],
        [{ refs: [picture(), picture(JPEG, 900, 9000)] }, {}, 'cloud-image-ratio'],
      ];
      for (const [extra, ask, rule] of refused) {
        expect(
          fal()
            .estimate(take(extra, ask))
            .errors.map(({ ruleId }) => ruleId),
        ).toEqual([rule]);
        const error = await failure(fal().submit(take(extra, ask)));
        expect([rule, error.code, error.mayBeCharged]).toEqual([rule, 'INVALID_INPUT', false]);
      }
      // The price was confirmed for another price list.
      expect((await failure(fal().submit(take({}, { region: 'eu-central-1' })))).code).toBe('INVALID_INPUT');
      expect(sellers.requests).toEqual([]);
    });

    it('tells a wrong key, an empty account, a full queue and a broken server apart', async () => {
      const cases: [SellerReply, string][] = [
        [{ status: 401, json: { detail: `Invalid key ${FAKE_FAL_KEY}` } }, 'AUTH'],
        [{ status: 403, json: { detail: 'User is locked. Reason: Exhausted balance.' } }, 'NO_MONEY'],
        [{ status: 402, json: { detail: 'Payment required' } }, 'NO_MONEY'],
        [{ status: 403, json: { detail: 'The key has no access to this model' } }, 'AUTH'],
        [{ status: 429, json: { detail: 'Too many requests' } }, 'PROVIDER_CAPACITY'],
        [{ status: 500, json: { detail: [{ type: 'internal_server_error', msg: 'x' }] } }, 'TRANSIENT'],
        // Not in the format of the seller: a machine on the way answered, and the request may have passed it.
        [{ status: 502, body: '<html>Bad gateway</html>' }, 'UNKNOWN_STATE'],
      ];
      for (const [reply, code] of cases) {
        sellers.answer = () => reply;
        const error = await failure(fal().submit(take()));
        expect([reply.status, error.code]).toEqual([reply.status, code]);
        expect(error.mayBeCharged).toBe(false);
        expect(error.mayHaveBeenAccepted).toBe(code === 'UNKNOWN_STATE');
        // The seller repeated the key. It does not reach our log or the screen.
        expect(`${error.message} ${error.userText ?? ''}`).not.toContain(FAKE_FAL_KEY);
      }
      // The check of a key is read on the integration page, so it does not send anybody there.
      sellers.answer = () => ({ status: 401, json: { detail: 'Invalid key' } });
      const { ok, message } = await fal().test();
      expect([ok, message]).toEqual([false, expect.stringContaining('fal.ai не принял ключ')]);
      expect(message).not.toContain('Интеграции');
    });

    it('says that a refusal with 422 may have cost money', async () => {
      const content: SellerReply = {
        status: 422,
        json: { detail: [{ type: 'content_policy_violation', msg: 'Not allowed', loc: ['body', 'prompt'] }] },
      };
      sellers.answer = () => content;
      expect(await failure(fal().submit(take()))).toMatchObject({
        code: 'CONTENT_REJECTED',
        mayBeCharged: true,
        userText: expect.stringContaining('полная цена'),
      });
      sellers.answer = () => ({ status: 422, json: { detail: [{ type: 'image_too_small', msg: 'x' }] } });
      expect(await failure(fal().submit(take()))).toMatchObject({
        code: 'INVALID_INPUT',
        mayBeCharged: true,
      });
      // The same after it ran.
      sellers.answer = ({ path }) =>
        path.endsWith('/status') ? { json: { status: 'COMPLETED', error: 'refused' } } : content;
      expect(await fal().poll(FAL_TASK)).toMatchObject({
        state: 'FAILED',
        error: { code: 'CONTENT_REJECTED', mayBeCharged: true },
      });
    });

    it('never counts a lost answer as «not sent»', async () => {
      sellers.patienceMs = 150;
      sellers.answer = () => 'HANG';
      expect(await failure(fal().submit(take()))).toMatchObject({
        code: 'UNKNOWN_STATE',
        mayHaveBeenAccepted: true,
      });
      sellers.reset();
      sellers.answer = () => 'RESET';
      expect((await failure(fal().submit(take()))).mayHaveBeenAccepted).toBe(true);
      sellers.answer = () => ({ json: { status: 'IN_QUEUE' } });
      expect((await failure(fal().submit(take()))).mayHaveBeenAccepted).toBe(true);
      sellers.answer = () => ({ status: 307, headers: { location: 'https://evil.example/take' } });
      expect((await failure(fal().submit(take()))).mayHaveBeenAccepted).toBe(true);
      expect(sellers.requests.every(({ host }) => host === 'queue.fal.run')).toBe(true);
      // Nobody listened: this one was not sent.
      sellers.isDown = true;
      expect(await failure(fal().submit(take()))).toMatchObject({
        code: 'TRANSIENT',
        mayHaveBeenAccepted: false,
      });
    });

    it('follows a task to its result and reads the billed seconds', async () => {
      const states = ['IN_QUEUE', 'IN_PROGRESS', 'COMPLETED'];
      sellers.answer = ({ path }) =>
        path.endsWith('/status')
          ? { json: { status: states.shift(), response_url: 'https://evil.example/x' } }
          : { json: { video: { url: 'https://v3b.fal.media/files/b/x.mp4' }, duration: 5.04, seed: 7 } };
      expect(await fal().poll(FAL_TASK)).toEqual({ state: 'RUNNING', progress: { stage: 'IN_QUEUE' } });
      expect(await fal().poll(FAL_TASK)).toEqual({ state: 'RUNNING', progress: { stage: 'IN_PROGRESS' } });
      const done = await fal().poll(FAL_TASK);
      expect(done).toMatchObject({
        state: 'DONE',
        // The signed address is not kept, only our reference.
        files: [{ url: `task:${FAL_TASK}`, kind: 'VIDEO', seed: null, durationMs: 5040 }],
        meta: { billedMs: 5040 },
      });
      expect(sellers.requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
        `GET /alibaba/happy-wan/requests/${FAL_TASK}/status`,
        `GET /alibaba/happy-wan/requests/${FAL_TASK}/status`,
        `GET /alibaba/happy-wan/requests/${FAL_TASK}/status`,
        `GET /alibaba/happy-wan/requests/${FAL_TASK}`,
      ]);
    });

    it('keeps asking when the key or the line fails, and knows a task that is gone', async () => {
      sellers.answer = () => ({ status: 401, json: { detail: 'x' } });
      expect((await failure(fal().poll(FAL_TASK))).code).toBe('AUTH');
      sellers.answer = () => ({ status: 404, json: { detail: 'Request not found' } });
      expect(await fal().poll(FAL_TASK)).toEqual({ state: 'NOT_FOUND' });
      sellers.answer = ({ path }) =>
        path.endsWith('/status')
          ? { json: { status: 'COMPLETED', error: 'boom', error_type: 'internal_error' } }
          : { status: 500, json: { detail: 'boom' } };
      expect(await fal().poll(FAL_TASK)).toMatchObject({
        state: 'FAILED',
        error: { code: 'TRANSIENT', mayBeCharged: false },
      });
    });

    it('fetches the result only from the documented hosts of fal', async () => {
      let address = 'https://v3b.fal.media/files/b/x.mp4?sig=1';
      const video = Buffer.from('the video');
      sellers.answer = ({ path, host }) => {
        if (host.endsWith('fal.media')) return { body: video };
        return path.endsWith('/status')
          ? { json: { status: 'COMPLETED' } }
          : { json: { video: { url: address }, duration: 5 } };
      };
      expect(await fal().readOutput(fileOf(FAL_TASK))).toEqual(video);
      const wrong = [
        'https://evil.example/x.mp4',
        'https://v3b.fal.media.evil.example/x.mp4',
        'http://v3b.fal.media/x.mp4',
        'https://v3b.fal.media:8443/x.mp4',
        'https://user:pass@v3b.fal.media/x.mp4',
        'https://169.254.169.254/latest/meta-data',
        'https://queue.fal.run/x.mp4',
        'not an address',
      ];
      for (address of wrong) {
        sellers.requests.length = 0;
        const error = await fal()
          .readOutput(fileOf(FAL_TASK))
          .then(
            () => null,
            (caught: unknown) => caught,
          );
        expect([address, error instanceof ForeignHostError]).toEqual([address, true]);
        expect(sellers.requests.every(({ host }) => host === 'queue.fal.run')).toBe(true);
      }
      // A documented host that sends us elsewhere is as foreign.
      address = 'https://v3b.fal.media/files/b/x.mp4';
      const answer = sellers.answer;
      sellers.answer = (request) =>
        request.host.endsWith('fal.media')
          ? { status: 302, headers: { location: 'https://evil.example/x.mp4' } }
          : answer(request);
      await expect(fal().readOutput(fileOf(FAL_TASK))).rejects.toBeInstanceOf(ForeignHostError);
    });

    it('tells whether a cancellation came in time', async () => {
      const outcomes: [number, string][] = [
        [200, 'STOPPED'],
        [202, 'TOO_LATE'],
        [400, 'TOO_LATE'],
      ];
      for (const [status, outcome] of outcomes) {
        sellers.answer = () => ({ status, json: { status: 'x' } });
        expect([status, await fal().cancel(FAL_TASK)]).toEqual([status, outcome]);
      }
      expect(sellers.requests[0]).toMatchObject({
        method: 'PUT',
        path: `/alibaba/happy-wan/requests/${FAL_TASK}/cancel`,
      });
      // Not known: perhaps not yet. That is no answer, and the caller asks again.
      sellers.answer = () => ({ status: 404, json: { detail: 'Request not found' } });
      await expect(fal().cancel(FAL_TASK)).rejects.toBeInstanceOf(ProviderError);
    });

    it('checks the key without a generation', async () => {
      sellers.answer = () => ({ status: 404, json: { detail: 'Request not found' } });
      expect((await fal().test()).ok).toBe(true);
      sellers.answer = () => ({ status: 401, json: { detail: 'Invalid key' } });
      expect(await fal().test()).toMatchObject({ ok: false, message: expect.stringContaining('ключ') });
      sellers.isDown = true;
      expect((await fal().test()).ok).toBe(false);
      expect(sellers.requests.every(({ method, path }) => method === 'GET' && path.endsWith('/status'))).toBe(
        true,
      );
      expect(sellers.submissions()).toEqual([]);
    });
  });

  describe('Alibaba Model Studio', () => {
    const accepted = (): SellerReply => ({ json: { output: { task_status: 'PENDING', task_id: ALI_TASK } } });
    const task = (output: object, usage: object = {}): SellerReply => ({
      json: { request_id: 'r', output: { task_id: ALI_TASK, ...output }, usage },
    });
    const id = `ap-southeast-1:${ALI_TASK}`;

    it('needs a region, a workspace and a key that fit, and never builds an address from anything else', async () => {
      const wrong: Record<string, string>[] = [
        {},
        { region: '' },
        { region: 'cn-beijing' },
        { region: 'evil.example/' },
        { workspace_id: 'ws.evil.example' },
        { workspace_id: 'ws/../x' },
        { workspace_id: 'ws@evil' },
        { api_key: ['sk', 'sp', 'coding-plan-key'].join('-') },
        { api_key: 'something else' },
      ];
      const good = { ...aliFields };
      for (const change of wrong) {
        aliFields = Object.keys(change).length === 0 ? {} : { ...good, ...change };
        expect([change, (await ali().configured()).ok]).toEqual([change, false]);
        expect((await failure(ali().submit(aliTake()))).code).toBe('AUTH');
      }
      expect(sellers.requests).toEqual([]);
      aliFields = good;
      expect(await ali().configured()).toEqual({ ok: true });
      expect(await ali().priceRegion()).toBe('ap-southeast-1');
    });

    it('sends an asynchronous task to the host of the workspace', async () => {
      sellers.answer = accepted;
      const result = await ali().submit(aliTake({}, { resolution: '720p', durationSec: 45 }));
      expect(result).toMatchObject({ kind: 'ACCEPTED', providerRequestId: id });
      const [request] = sellers.requests;
      expect(request).toMatchObject({
        method: 'POST',
        host: ALI_HOST,
        path: '/api/v1/services/aigc/video-generation/video-synthesis',
        json: {
          model: 'happywan',
          input: { prompt: 'A detective walks through the rain' },
          parameters: {
            reference_task_type: 'auto',
            resolution: '720P',
            ratio: '9:16',
            duration: 45,
            audio: true,
            return_last_frame: false,
            watermark: false,
          },
        },
      });
      expect(request!.headers['x-dashscope-async']).toBe('enable');
      expect(request!.headers.authorization).toBe(`Bearer ${FAKE_ALIBABA_KEY}`);
    });

    it('sends the frames and references of a take, and Prime under its own name', async () => {
      sellers.answer = accepted;
      await ali().submit(
        aliTake({ modelKey: ALIBABA_HAPPYWAN_PRIME_KEY, startImage: picture(), endImage: picture() }),
      );
      await ali().submit(aliTake({ refs: [picture()] }));
      const [frames, refs] = sellers.requests.map(({ json }) => json!);
      expect(frames).toMatchObject({
        model: 'happywan-prime',
        input: {
          media: [
            { type: 'first_frame', url: JPEG_URI },
            { type: 'last_frame', url: JPEG_URI },
          ],
        },
        parameters: { ratio: 'adaptive', reference_task_type: 'auto' },
      });
      expect(refs).toMatchObject({
        input: { media: [{ type: 'reference_image', url: JPEG_URI }] },
        parameters: { ratio: '9:16', reference_task_type: 'reference' },
      });
    });

    it('maps the documented errors, and none of them costs money', async () => {
      const cases: [number, string, string][] = [
        [401, 'InvalidApiKey', 'AUTH'],
        [403, 'AccessDenied.Unpurchased', 'AUTH'],
        [403, 'Workspace.AccessDenied', 'AUTH'],
        [400, 'Arrearage', 'NO_MONEY'],
        [429, 'Throttling.RateQuota', 'PROVIDER_CAPACITY'],
        [400, 'DataInspectionFailed', 'CONTENT_REJECTED'],
        [400, 'InvalidParameter', 'INVALID_INPUT'],
        [500, 'InternalError.Algo.InvalidParameter', 'INVALID_INPUT'],
        [500, 'InternalError', 'TRANSIENT'],
        [500, 'RequestTimeOut', 'UNKNOWN_STATE'],
        [504, '', 'UNKNOWN_STATE'],
      ];
      for (const [status, code, expected] of cases) {
        sellers.answer = () => ({ status, json: { code, message: `about ${FAKE_ALIBABA_KEY}` } });
        const error = await failure(ali().submit(aliTake()));
        expect([code, error.code, error.mayBeCharged]).toEqual([code, expected, false]);
        expect(error.message).not.toContain(FAKE_ALIBABA_KEY);
        expect(error.mayHaveBeenAccepted).toBe(expected === 'UNKNOWN_STATE');
      }
    });

    it('follows a task, and never asks another region for it', async () => {
      sellers.answer = () => task({ task_status: 'RUNNING' });
      expect(await ali().poll(id)).toEqual({ state: 'RUNNING', progress: { stage: 'RUNNING' } });
      sellers.answer = () =>
        task(
          {
            task_status: 'SUCCEEDED',
            video_url: 'https://dashscope-result-sgp.oss-ap-southeast-1.aliyuncs.com/a.mp4?Expires=1',
          },
          { duration: 5, output_video_duration: 5 },
        );
      expect(await ali().poll(id)).toMatchObject({
        state: 'DONE',
        files: [{ url: `task:${id}` }],
        meta: { billedMs: 5000 },
      });
      sellers.answer = () => task({ task_status: 'FAILED', code: 'DataInspectionFailed', message: 'x' });
      expect(await ali().poll(id)).toMatchObject({
        state: 'FAILED',
        error: { code: 'CONTENT_REJECTED', mayBeCharged: false },
      });
      sellers.answer = () => task({ task_status: 'UNKNOWN' });
      expect(await ali().poll(id)).toEqual({ state: 'NOT_FOUND' });
      sellers.answer = () => task({ task_status: 'CANCELED' });
      expect(await ali().poll(id)).toEqual({ state: 'CANCELLED' });
      sellers.requests.length = 0;
      aliFields = { ...aliFields, region: 'eu-central-1' };
      expect((await failure(ali().poll(id))).code).toBe('AUTH');
      expect(sellers.requests).toEqual([]);
    });

    it('fetches the result only from the result buckets of Alibaba', async () => {
      let address = '';
      const video = Buffer.from('the video');
      sellers.answer = ({ host }) =>
        host === ALI_HOST ? task({ task_status: 'SUCCEEDED', video_url: address }) : { body: video };
      for (address of [
        'https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/a.mp4?Expires=1',
        'https://dashscope-result-sgp.oss-ap-southeast-1.aliyuncs.com/a.mp4',
      ]) {
        expect(await ali().readOutput(fileOf(id))).toEqual(video);
      }
      for (address of [
        'https://my-bucket.oss-ap-southeast-1.aliyuncs.com/a.mp4',
        'https://dashscope-result-sgp.oss-eu-central-1.aliyuncs.com/a.mp4',
        'https://dashscope-result-sgp.oss-ap-southeast-1.aliyuncs.com.evil.example/a.mp4',
        'http://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/a.mp4',
        'https://127.0.0.1/a.mp4',
      ]) {
        const error = await ali()
          .readOutput(fileOf(id))
          .then(
            () => null,
            (caught: unknown) => caught,
          );
        expect([address, error instanceof ForeignHostError]).toEqual([address, true]);
      }
    });

    it('cancels a waiting task only', async () => {
      sellers.answer = () => ({ json: { request_id: 'r' } });
      expect(await ali().cancel(id)).toBe('STOPPED');
      expect(sellers.requests[0]).toMatchObject({ method: 'POST', path: `/api/v1/tasks/${ALI_TASK}/cancel` });
      sellers.answer = () => ({ status: 400, json: { code: 'UnsupportedOperation', message: 'running' } });
      expect(await ali().cancel(id)).toBe('TOO_LATE');
      sellers.answer = () => ({ status: 404, json: { code: 'InvalidParameter', message: 'not found' } });
      await expect(ali().cancel(id)).rejects.toBeInstanceOf(ProviderError);
    });

    it('checks the key without a generation', async () => {
      sellers.answer = () => task({ task_status: 'UNKNOWN' });
      expect((await ali().test()).ok).toBe(true);
      sellers.answer = () => ({ status: 401, json: { code: 'InvalidApiKey', message: 'x' } });
      expect((await ali().test()).ok).toBe(false);
      expect(sellers.requests.every(({ method }) => method === 'GET')).toBe(true);
      expect(sellers.submissions()).toEqual([]);
    });
  });
});
