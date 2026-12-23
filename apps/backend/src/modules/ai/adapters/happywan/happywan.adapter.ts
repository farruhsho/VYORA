/**
 * HappyWan, a paid cloud video model, at the two sellers the founder allowed (D-045). This class holds what both have in
 * common; `fal.adapter.ts` and `alibaba.adapter.ts` speak the two protocols.
 *
 * Rules of both:
 *  - the key comes from the integration vault at the moment of the call, never from the browser and never into a message;
 *  - a submission that may have arrived is never sent again: neither seller has an idempotency key or a search by our id;
 *  - the result address is signed, so it is not stored: `poll` returns `task:<id>`, and `readOutput` asks for the address
 *    again and fetches it from the documented result hosts only;
 *  - nothing is chosen for the person: a setting the model does not know is refused before a price is shown.
 */
import type { AiTaskType } from '@prisma/client';
import {
  HAPPYWAN,
  HAPPYWAN_MESSAGES_RU,
  HAPPYWAN_SIZES,
  happyWanProblems,
  isHappyWanAspectRatio,
  isHappyWanResolution,
  stripPresetMarkers,
  type HappyWanAspectRatio,
  type HappyWanResolution,
} from '@platform/contracts/dist/video-studio';
import { UnsafeUrlError } from '../../../../kernel/http-client/safe-http.client';
import {
  ForeignHostError,
  ProviderError,
  type AdapterConfigured,
  type AdapterEstimate,
  type AdapterJobInput,
  type AiAdapter,
  type AiAdapterOutputReader,
  type CancelOutcome,
  type CloudVideoAsk,
  type LintFinding,
  type PaidSeller,
  type PollResult,
  type ProviderFile,
  type ProviderTestResult,
  type SubmitContext,
  type SubmitResult,
} from '../adapter.types';
import { picturesAsDataUris, type PictureTools } from './pictures';
import type { SellerClient } from './seller-http';

/** The connected account. `region` is the region of its price list. */
export interface SellerAccount {
  region: string;
  apiKey: string;
}
export type AccountState<A extends SellerAccount> = { ok: true; account: A } | { ok: false; reason: string };

/** A take as a seller gets it. Pictures are data URIs. */
export interface HappyWanRequest {
  model: string;
  prompt: string;
  firstFrame: string | null;
  lastFrame: string | null;
  references: string[];
  resolution: HappyWanResolution;
  /** `adaptive` with a first or last frame: the seller asks for it, and the frame decides. */
  aspectRatio: HappyWanAspectRatio | 'adaptive';
  seconds: number;
  audio: boolean;
}

/** What a seller says about a task. */
export type SellerTask =
  | { state: 'RUNNING'; stage: string }
  | { state: 'DONE'; url: string; outputMs: number | null; billedMs: number | null }
  | { state: 'FAILED'; error: ProviderError }
  | { state: 'CANCELLED' }
  | { state: 'NOT_FOUND' };

export type FetchVault = (key: string) => Promise<Readonly<Record<string, string>> | null>;

export interface HappyWanDeps {
  vault: { get: FetchVault };
  http: SellerClient;
  tools: PictureTools;
  timeouts?: Partial<SellerTimeouts>;
}

export interface SellerTimeouts {
  /** The submission carries the pictures, so a slow line needs time. After it the answer counts as lost. */
  submitMs: number;
  statusMs: number;
  downloadMs: number;
}
const TIMEOUTS: SellerTimeouts = { submitMs: 180_000, statusMs: 30_000, downloadMs: 5 * 60_000 };

/** The seller asks for a check every 15 seconds. */
const POLL_AFTER_MS = 15_000;
/** 45 seconds of 1080p with sound stay far below this. */
const MAX_RESULT_BYTES = 300 * 1024 ** 2;
const TASK_PREFIX = 'task:';

export abstract class HappyWanAdapter<A extends SellerAccount>
  implements AiAdapter, AiAdapterOutputReader, PaidSeller
{
  abstract readonly key: string;
  readonly taskTypes: AiTaskType[] = ['VIDEO_GENERATION'];
  readonly idempotentSubmit = false;

  protected readonly timeouts: SellerTimeouts;

  constructor(protected readonly deps: HappyWanDeps) {
    this.timeouts = { ...TIMEOUTS, ...deps.timeouts };
  }

  /** Registry key of a model and its name at the seller. Models that are not here stay without an adapter. */
  protected abstract readonly models: Readonly<Record<string, string>>;
  /** The connected account from the vault, checked. */
  protected abstract account(): Promise<AccountState<A>>;
  /** Sends one take and returns the id of its task. */
  protected abstract send(account: A, request: HappyWanRequest): Promise<string>;
  protected abstract task(account: A, id: string): Promise<SellerTask>;
  protected abstract stop(account: A, id: string): Promise<CancelOutcome>;
  /** Checks the key without a generation and without a cost. */
  protected abstract checkKey(account: A): Promise<void>;
  protected abstract isResultHost(host: string, account: A): boolean;

  runsModel(modelKey: string): boolean {
    return Object.hasOwn(this.models, modelKey);
  }

  async configured(): Promise<AdapterConfigured> {
    const state = await this.account();
    return state.ok ? { ok: true } : { ok: false, reason: state.reason };
  }

  async priceRegion(): Promise<string | null> {
    const state = await this.account();
    return state.ok ? state.account.region : null;
  }

  sizeOf(ask: CloudVideoAsk): { width: number; height: number } {
    const ratio = ask.aspectRatio ?? HAPPYWAN.defaultAspectRatio;
    if (!isHappyWanResolution(ask.resolution) || !isHappyWanAspectRatio(ratio))
      return { width: 0, height: 0 };
    const [width, height] = HAPPYWAN_SIZES[ask.resolution][ratio];
    return { width, height };
  }

  /** Asks for a task that does not exist. The seller tells a wrong key from a right one, and nothing is generated. */
  async test(): Promise<ProviderTestResult> {
    const details = { missingFiles: [], lockOwner: null };
    const state = await this.account();
    if (!state.ok) return { ok: false, latencyMs: null, message: state.reason, details };
    const started = Date.now();
    try {
      await this.checkKey(state.account);
      return { ok: true, latencyMs: Date.now() - started, details };
    } catch (error) {
      const message =
        error instanceof ProviderError
          ? (error.userText ?? error.message)
          : 'Продавец не ответил на проверку';
      return { ok: false, latencyMs: Date.now() - started, message, details };
    }
  }

  estimate(input: AdapterJobInput): AdapterEstimate {
    const findings = problemsOf(input);
    return {
      costMicrosUsd: 0n,
      etaSec: null,
      warnings: findings.filter(({ severity }) => severity === 'warn'),
      errors: findings.filter(({ severity }) => severity === 'error'),
    };
  }

  async submit(input: AdapterJobInput, ctx?: Partial<SubmitContext>): Promise<SubmitResult> {
    const account = await this.connected();
    const model = this.models[input.modelKey];
    const errors = problemsOf(input).filter(({ severity }) => severity === 'error');
    if (!model || !input.cloud || errors.length > 0) {
      throw new ProviderError(
        'INVALID_INPUT',
        errors.map(({ ruleId }) => ruleId).join(', ') || `Unknown model ${input.modelKey}`,
        { userText: `${errors[0]?.message ?? 'Модель неизвестна'}. Ничего не отправлено, деньги не списаны` },
      );
    }
    // The price that was confirmed belongs to a region. Another region is another price.
    if (input.cloud.region !== account.region) {
      throw new ProviderError(
        'INVALID_INPUT',
        `Priced for ${input.cloud.region}, connected ${account.region}`,
        {
          userText: 'Регион аккаунта изменился после подтверждения цены. Ничего не отправлено',
        },
      );
    }
    const first = input.startImage ?? null;
    const last = input.endImage ?? null;
    const uris = await picturesAsDataUris(
      [...(first ? [first] : []), ...(last ? [last] : []), ...input.refs],
      this.deps.tools,
    );
    const frames = uris.splice(0, (first ? 1 : 0) + (last ? 1 : 0));
    // Preparing pictures can take minutes. Whoever cancelled or switched off in the meantime must not pay for it.
    await ctx?.beforeSend?.();
    const id = await this.send(account, {
      model,
      prompt: stripPresetMarkers(input.prompt),
      firstFrame: first ? frames[0]! : null,
      lastFrame: last ? frames[frames.length - 1]! : null,
      references: uris,
      resolution: input.cloud.resolution as HappyWanResolution,
      aspectRatio:
        first || last
          ? 'adaptive'
          : ((input.cloud.aspectRatio ?? HAPPYWAN.defaultAspectRatio) as HappyWanAspectRatio),
      seconds: input.cloud.durationSec!,
      audio: input.cloud.audio,
    });
    return { kind: 'ACCEPTED', providerRequestId: id, pollAfterMs: POLL_AFTER_MS };
  }

  async poll(providerRequestId: string): Promise<PollResult> {
    const task = await this.task(await this.connected(), providerRequestId);
    if (task.state === 'RUNNING') return { state: 'RUNNING', progress: { stage: task.stage } };
    if (task.state !== 'DONE') return task;
    return {
      state: 'DONE',
      files: [
        {
          url: `${TASK_PREFIX}${providerRequestId}`,
          kind: 'VIDEO',
          seed: null,
          width: 0,
          height: 0,
          durationMs: task.outputMs,
          fileName: 'happywan.mp4',
        },
      ],
      meta: { seller: this.key, ...(task.billedMs ? { billedMs: task.billedMs } : {}) },
    };
  }

  async cancel(providerRequestId: string): Promise<CancelOutcome> {
    return this.stop(await this.connected(), providerRequestId);
  }

  /** The address is asked for at this moment: it is signed and lives only for a while. */
  async readOutput(file: ProviderFile): Promise<Buffer> {
    if (!file.url.startsWith(TASK_PREFIX)) throw new Error('This is not a task of this seller');
    const account = await this.connected();
    const task = await this.task(account, file.url.slice(TASK_PREFIX.length));
    if (task.state !== 'DONE') throw new Error(`The seller has no result for this task (${task.state})`);
    const host = this.resultHost(task.url, account);
    try {
      const response = await this.deps.http.request(task.url, {
        allowedHosts: [host],
        timeoutMs: this.timeouts.downloadMs,
        maxBytes: MAX_RESULT_BYTES,
      });
      if (response.status !== 200) throw new Error(`${host} answered ${response.status} for the result`);
      return response.body;
    } catch (error) {
      // A redirect to another machine is as foreign as a foreign address.
      if (error instanceof UnsafeUrlError && error.reason === 'the host is not on the list') {
        throw new ForeignHostError(`${host} (redirect)`);
      }
      throw error;
    }
  }

  private resultHost(address: string, account: A): string {
    let url: URL;
    try {
      url = new URL(address);
    } catch {
      throw new ForeignHostError('no valid address');
    }
    const host = url.hostname.toLowerCase();
    const plain = url.protocol === 'https:' && url.port === '' && !url.username && !url.password;
    if (!plain || !this.isResultHost(host, account)) throw new ForeignHostError(host || 'no host');
    return host;
  }

  private async connected(): Promise<A> {
    const state = await this.account();
    if (state.ok) return state.account;
    throw new ProviderError('AUTH', 'The integration is not configured', {
      userText: `${state.reason}. Ничего не отправлено, деньги не списаны`,
    });
  }
}

/** The rules of the contracts package, with their Russian text. */
function problemsOf(input: AdapterJobInput): LintFinding[] {
  const ask = input.cloud;
  const images = [input.startImage, input.endImage ?? null, ...input.refs].flatMap((image) =>
    image?.width && image.height ? [{ width: image.width, height: image.height }] : [],
  );
  const prompt = stripPresetMarkers(input.prompt);
  return happyWanProblems({
    prompt,
    negativePrompt: input.negativePrompt,
    seedAsked: ask?.seedAsked ?? false,
    resolution: ask?.resolution ?? null,
    durationSec: ask?.durationSec ?? null,
    aspectRatio: ask?.aspectRatio ?? null,
    fps: ask?.fps ?? null,
    firstFrame: input.startImage !== null,
    lastFrame: Boolean(input.endImage),
    referenceImages: input.refs.length,
    images,
  }).map((finding) => ({ ...finding, message: HAPPYWAN_MESSAGES_RU[finding.ruleId] }));
}

/** The message of a seller for our log: short, on one line, and without the key if the seller repeats it. */
export function safeText(value: unknown, apiKey: string): string {
  const text = typeof value === 'string' ? value : '';
  return text
    .split(apiKey)
    .join('[key]')
    .replace(/\bsk-[\w-]{6,}/g, '[key]')
    .replace(/\s+/g, ' ')
    .slice(0, 500);
}
