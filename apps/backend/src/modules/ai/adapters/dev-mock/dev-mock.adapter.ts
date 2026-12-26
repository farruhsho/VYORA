import type { AiTaskType } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { MediaTools } from '../../../media/ffmpeg/media-tools';
import {
  ProviderError,
  type AdapterConfigured,
  type AdapterEstimate,
  type AdapterJobInput,
  type AiAdapter,
  type AiAdapterOutputReader,
  type PollResult,
  type ProviderFile,
  type ProviderTestResult,
  type SubmitResult,
} from '../adapter.types';

interface MockRequest {
  jobId: string;
  state: 'DONE' | 'CANCELLED';
  file: ProviderFile;
  modelKey: string;
  steps: number | null;
}

/**
 * Development only (ENABLE_DEV_MOCK_PROVIDERS, never in production; the registry refuses it otherwise). It makes a
 * real, small test pattern with FFmpeg `testsrc` in the asked size, so the whole path (dispatch, poll, import, media
 * checks, takes on screen) runs without a GPU. Every result is `is_test` and shows the red «ТЕСТ» badge. It is not
 * generation and never pretends to be: the picture is the FFmpeg test card.
 */
export class DevMockAdapter implements AiAdapter, AiAdapterOutputReader {
  readonly key = 'dev-mock';
  readonly taskTypes: AiTaskType[] = ['VIDEO_GENERATION', 'IMAGE_GENERATION'];
  /** Like ComfyUI: a lost answer must be reconciled, not resent. */
  readonly idempotentSubmit = false;

  private readonly dir = join(tmpdir(), 'dastovia-dev-mock', randomUUID());
  private readonly requests = new Map<string, MockRequest>();
  private readonly submits = new Map<string, number>();

  constructor(private readonly tools: Pick<MediaTools, 'ffmpeg'>) {}

  async configured(): Promise<AdapterConfigured> {
    return { ok: true };
  }

  async test(): Promise<ProviderTestResult> {
    return { ok: true, latencyMs: 0, message: 'dev-mock', details: { missingFiles: [], lockOwner: null } };
  }

  estimate(input: AdapterJobInput): AdapterEstimate {
    return { costMicrosUsd: 0n, etaSec: input.frames ? 2 : 1, warnings: [], errors: [] };
  }

  async submit(input: AdapterJobInput, ctx: { attemptKey: string; jobId: string }): Promise<SubmitResult> {
    this.submits.set(ctx.jobId, (this.submits.get(ctx.jobId) ?? 0) + 1);
    if (input.width % 2 !== 0 || input.height % 2 !== 0 || input.width < 16 || input.height < 16) {
      throw new ProviderError('INVALID_INPUT', `Size ${input.width}x${input.height} is not even`);
    }
    await mkdir(this.dir, { recursive: true });
    const id = randomUUID();
    const isVideo = input.frames !== null;
    const fileName = `${id}.${isVideo ? 'mp4' : 'png'}`;
    const path = join(this.dir, fileName);
    const size = `${input.width}x${input.height}`;
    const durationSec = isVideo ? input.frames! / 24 : 0;
    const args = isVideo
      ? [
          '-v',
          'error',
          '-f',
          'lavfi',
          '-i',
          `testsrc=size=${size}:rate=24`,
          '-frames:v',
          String(input.frames),
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-pix_fmt',
          'yuv420p',
          '-movflags',
          '+faststart',
          path,
        ]
      : ['-v', 'error', '-f', 'lavfi', '-i', `testsrc=size=${size}`, '-frames:v', '1', path];
    try {
      await this.tools.ffmpeg(args, { signal: AbortSignal.timeout(60_000), timeoutMs: 60_000 });
    } catch (error) {
      throw new ProviderError(
        'TRANSIENT',
        `FFmpeg failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.requests.set(id, {
      jobId: ctx.jobId,
      state: 'DONE',
      modelKey: input.modelKey,
      steps: input.steps ?? null,
      file: {
        url: pathToFileURL(path).toString(),
        kind: isVideo ? 'VIDEO' : 'IMAGE',
        seed: input.seed,
        width: input.width,
        height: input.height,
        durationMs: isVideo ? Math.round(durationSec * 1000) : null,
        fileName,
      },
    });
    return { kind: 'ACCEPTED', providerRequestId: id, pollAfterMs: 1_000 };
  }

  async poll(providerRequestId: string): Promise<PollResult> {
    const request = this.requests.get(providerRequestId);
    if (!request) return { state: 'NOT_FOUND' };
    if (request.state === 'CANCELLED') {
      return { state: 'FAILED', error: new ProviderError('INVALID_INPUT', 'Cancelled') };
    }
    return {
      state: 'DONE',
      files: [request.file],
      meta: {
        graphHash: 'dev-mock-testsrc',
        modelKeys: [request.modelKey],
        steps: request.steps,
        devMock: true,
      },
    };
  }

  async cancel(providerRequestId: string): Promise<void> {
    const request = this.requests.get(providerRequestId);
    if (request) request.state = 'CANCELLED';
  }

  async findByJob(jobId: string): Promise<{ providerRequestId: string } | null> {
    for (const [id, request] of this.requests) if (request.jobId === jobId) return { providerRequestId: id };
    return null;
  }

  async cleanup(outputs: ProviderFile[]): Promise<void> {
    for (const file of outputs) await rm(this.pathOf(file), { force: true });
  }

  async readOutput(file: ProviderFile): Promise<Buffer> {
    return readFile(this.pathOf(file));
  }

  /** How often a job was sent. For tests: a reconcile must never send it again. */
  submissions(jobId: string): number {
    return this.submits.get(jobId) ?? 0;
  }

  async dispose(): Promise<void> {
    await rm(this.dir, { recursive: true, force: true });
  }

  /** Only files of this adapter's own directory. */
  private pathOf(file: ProviderFile): string {
    const path = resolve(fileURLToPath(file.url));
    const inside = relative(this.dir, path);
    if (inside === '' || inside.startsWith('..') || inside.includes(`..${sep}`)) {
      throw new Error('The file is not one of the dev-mock outputs');
    }
    return path;
  }
}
