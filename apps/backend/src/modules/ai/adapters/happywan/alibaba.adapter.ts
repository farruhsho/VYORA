/**
 * HappyWan at Alibaba Cloud Model Studio (D-045). Authority: the page «HappyWan video generation API reference», read on
 * 2026-12-23 (docs/design/VIDEO_STUDIO_SPEC.md section 9.10 has the addresses).
 *
 *  - HappyWan answers only on the domain of the workspace, https://{WorkspaceId}.{region}.maas.aliyuncs.com, and the key,
 *    the workspace and the region must belong together.
 *  - Asynchronous only (`X-DashScope-Async: enable`). The task and its video live 24 hours. Failed tasks are free.
 *  - A task that is waiting can be cancelled, a running one cannot.
 */
import { randomUUID } from 'node:crypto';
import { ProviderError, type CancelOutcome } from '../adapter.types';
import {
  HappyWanAdapter,
  safeText,
  type AccountState,
  type HappyWanRequest,
  type SellerAccount,
  type SellerTask,
} from './happywan.adapter';
import { callSeller, millisecondsOf, recordOf, textOf, type SellerAnswer } from './seller-http';

export const ALIBABA_ADAPTER_KEY = 'alibaba';
export const ALIBABA_HAPPYWAN_KEY = 'alibaba.happywan@2026-12-07';
export const ALIBABA_HAPPYWAN_PRIME_KEY = 'alibaba.happywan@prime-2026-12-07';

/** The regions we have a price for. A new one needs its price in the registry first. */
export const ALIBABA_REGIONS = {
  'ap-southeast-1': 'Сингапур',
  'ap-northeast-1': 'Токио',
  'eu-central-1': 'Франкфурт',
} as const;
export type AlibabaRegion = keyof typeof ALIBABA_REGIONS;
export const isAlibabaRegion = (value: string): value is AlibabaRegion =>
  Object.hasOwn(ALIBABA_REGIONS, value);

/** One label of a host name and nothing else, so it cannot change the address it is put into. */
export const WORKSPACE_ID = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
/** A key of Model Studio. The keys of the coding plans (`sk-sp-`) do not work here. */
export const ALIBABA_API_KEY = /^sk-(?!sp-)[\x21-\x7e]{8,500}$/;

/**
 * Result hosts named in the documentation. All are in mainland China: for Singapore, Tokyo and Frankfurt no page names
 * one, so the same bucket name in the region of the account is allowed as well, and nothing wider.
 */
const RESULT_HOSTS = new Set([
  'dashscope-result-bj.oss-cn-beijing.aliyuncs.com',
  'dashscope-result.oss-cn-beijing.aliyuncs.com',
  'dashscope-result-sh.oss-cn-shanghai.aliyuncs.com',
  'dashscope-result-bj.oss-accelerate.aliyuncs.com',
  'dashscope-result-sh.oss-accelerate.aliyuncs.com',
  'dashscope-a717.oss-accelerate.aliyuncs.com',
]);
const RESULT_BUCKET = /^dashscope-result(-[a-z]{2,4})?$/;

const TASK_ID = /^[A-Za-z0-9-]{8,100}$/;

const AUTH_CODES =
  /^(InvalidApiKey|AccessDenied|Model\.AccessDenied|Workspace\.AccessDenied|Endpoint\.AccessDenied|ModelNotFound|WorkSpaceNotFound|isv\.OUT_OF_SERVICE)/i;
const MONEY_CODES = /^(Arrearage|AllocationQuota\.FreeTierOnly)/i;
const CONTENT_CODES =
  /^(DataInspectionFailed|data_inspection_failed|IPInfringementSuspect|CustomRoleBlocked|FaqRuleBlocked)/i;
const BUSY_CODES = /^(Throttling|LimitRequests|RateQuota)/i;
/** Also `InternalError.Algo.InvalidParameter`. */
const INPUT_CODES = /InvalidParameter/i;
const SERVER_CODES = /^(InternalError|RequestTimeOut|ServiceUnavailable|SystemError|ModelServiceFailed)/i;

interface AlibabaAccount extends SellerAccount {
  region: AlibabaRegion;
  workspaceId: string;
}

export class AlibabaAdapter extends HappyWanAdapter<AlibabaAccount> {
  readonly key = ALIBABA_ADAPTER_KEY;
  protected readonly models = {
    [ALIBABA_HAPPYWAN_KEY]: 'happywan',
    [ALIBABA_HAPPYWAN_PRIME_KEY]: 'happywan-prime',
  };

  protected async account(): Promise<AccountState<AlibabaAccount>> {
    const fields = await this.deps.vault.get('alibaba-model-studio');
    const region = fields?.region?.trim() ?? '';
    const workspaceId = fields?.workspace_id?.trim().toLowerCase() ?? '';
    const apiKey = fields?.api_key?.trim() ?? '';
    if (!region || !workspaceId || !apiKey) {
      return {
        ok: false,
        reason: 'задайте регион, Workspace ID и ключ Alibaba Model Studio в разделе «Интеграции»',
      };
    }
    if (!isAlibabaRegion(region)) return { ok: false, reason: 'регион Alibaba не из списка' };
    if (!WORKSPACE_ID.test(workspaceId))
      return { ok: false, reason: 'Workspace ID Alibaba записан с ошибкой' };
    if (!ALIBABA_API_KEY.test(apiKey)) return { ok: false, reason: 'ключ Alibaba записан с ошибкой' };
    return { ok: true, account: { region, workspaceId, apiKey } };
  }

  protected async send(account: AlibabaAccount, request: HappyWanRequest): Promise<string> {
    const { firstFrame, lastFrame, references } = request;
    const media = [
      ...(firstFrame ? [{ type: 'first_frame', url: firstFrame }] : []),
      ...(lastFrame ? [{ type: 'last_frame', url: lastFrame }] : []),
      ...references.map((url) => ({ type: 'reference_image', url })),
    ];
    const host = hostOf(account);
    const answer = await callSeller(this.deps.http, {
      method: 'POST',
      url: `https://${host}/api/v1/services/aigc/video-generation/video-synthesis`,
      host,
      headers: { ...headersOf(account), 'x-dashscope-async': 'enable' },
      timeoutMs: this.timeouts.submitMs,
      json: {
        model: request.model,
        input: { prompt: request.prompt, ...(media.length > 0 ? { media } : {}) },
        parameters: {
          reference_task_type: references.length > 0 ? 'reference' : 'auto',
          resolution: request.resolution.toUpperCase(),
          ratio: request.aspectRatio,
          duration: request.seconds,
          audio: request.audio,
          return_last_frame: false,
          watermark: false,
        },
      },
    });
    if (!answer.ok) throw refusal(answer, account, 'submit');
    const id = textOf(recordOf(answer.json.output).task_id);
    // The region belongs to the task: after a change of the integration the old task is not asked for in the new region.
    if (id && TASK_ID.test(id)) return `${account.region}:${id}`;
    throw new ProviderError('UNKNOWN_STATE', 'Model Studio accepted the request without a task id', {
      mayHaveBeenAccepted: true,
    });
  }

  protected async task(account: AlibabaAccount, id: string): Promise<SellerTask> {
    const answer = await this.call(account, 'GET', taskOf(account, id));
    if (!answer.ok) throw refusal(answer, account, 'status');
    const output = recordOf(answer.json.output);
    switch (textOf(output.task_status)) {
      case 'PENDING':
      case 'RUNNING':
        return { state: 'RUNNING', stage: textOf(output.task_status)! };
      case 'CANCELED':
      case 'CANCELLED':
        return { state: 'CANCELLED' };
      case 'UNKNOWN':
        return { state: 'NOT_FOUND' };
      case 'FAILED':
        return { state: 'FAILED', error: failure(textOf(output.code) ?? '', output.message, 200, account) };
      case 'SUCCEEDED': {
        const usage = recordOf(answer.json.usage);
        const url = textOf(output.video_url);
        if (url) {
          return {
            state: 'DONE',
            url,
            outputMs: millisecondsOf(usage.output_video_duration) ?? millisecondsOf(usage.duration),
            billedMs: millisecondsOf(usage.duration) ?? millisecondsOf(usage.output_video_duration),
          };
        }
        return {
          state: 'FAILED',
          error: new ProviderError('TRANSIENT', 'Model Studio finished without a video', {
            mayBeCharged: true,
            userText: 'Alibaba закончила задание без видео. Деньги могли списаться: учтена полная цена',
          }),
        };
      }
      default:
        throw new ProviderError('TRANSIENT', 'Model Studio gave no known status');
    }
  }

  protected async stop(account: AlibabaAccount, id: string): Promise<CancelOutcome> {
    const answer = await this.call(account, 'POST', `${taskOf(account, id)}/cancel`);
    if (answer.ok) return 'STOPPED';
    const code = textOf(answer.json.code) ?? '';
    // A 404 is no answer: a task that was sent a second ago may not be known yet, so the next check asks again.
    if (/^UnsupportedOperation/i.test(code)) return 'TOO_LATE';
    throw refusal(answer, account, 'status');
  }

  protected async checkKey(account: AlibabaAccount): Promise<void> {
    const answer = await this.call(account, 'GET', randomUUID());
    if (answer.ok || answer.status === 404) return;
    throw refusal(answer, account, 'status');
  }

  protected isResultHost(host: string, { region }: AlibabaAccount): boolean {
    if (RESULT_HOSTS.has(host)) return true;
    const suffix = `.oss-${region}.aliyuncs.com`;
    return host.endsWith(suffix) && RESULT_BUCKET.test(host.slice(0, -suffix.length));
  }

  private call(account: AlibabaAccount, method: 'GET' | 'POST', task: string): Promise<SellerAnswer> {
    const host = hostOf(account);
    return callSeller(this.deps.http, {
      method,
      url: `https://${host}/api/v1/tasks/${task}`,
      host,
      headers: headersOf(account),
      timeoutMs: this.timeouts.statusMs,
    });
  }
}

const hostOf = ({ workspaceId, region }: AlibabaAccount) => `${workspaceId}.${region}.maas.aliyuncs.com`;
const headersOf = ({ apiKey }: AlibabaAccount) => ({ authorization: `Bearer ${apiKey}` });

/** `region:task`, as `send` returns it. */
function taskOf(account: AlibabaAccount, id: string): string {
  const [region, task] = id.split(':');
  if (!task || !TASK_ID.test(task)) throw new Error('This is not a task of Model Studio');
  if (region !== account.region) {
    throw new ProviderError('AUTH', `The task is in ${region}, the integration in ${account.region}`);
  }
  return task;
}

function refusal(
  { status, json }: SellerAnswer,
  account: AlibabaAccount,
  step: 'submit' | 'status',
): ProviderError {
  const code = textOf(json.code) ?? '';
  // A server error without a code comes from a machine on the way, and a timeout may come after the task was made: in
  // both cases it may have been accepted.
  if (step === 'submit' && status >= 500 && (!code || /time.?out/i.test(code))) {
    return new ProviderError('UNKNOWN_STATE', `Model Studio ${status}`, { mayHaveBeenAccepted: true });
  }
  return failure(code, json.message, status, account);
}

/** An error code of Model Studio in our words. Failed requests and failed tasks are free there. */
function failure(code: string, said: unknown, status: number, { apiKey }: AlibabaAccount): ProviderError {
  const message = `Model Studio ${status} ${code}: ${safeText(said, apiKey)}`;
  if (CONTENT_CODES.test(code)) {
    return new ProviderError('CONTENT_REJECTED', message, {
      userText: 'Проверка содержимого Alibaba отклонила задание. Деньги не списаны',
    });
  }
  if (MONEY_CODES.test(code)) {
    return new ProviderError('NO_MONEY', message, {
      userText: 'На счёте Alibaba Cloud нет денег или закончился бесплатный объём. Деньги не списаны',
    });
  }
  if (AUTH_CODES.test(code) || status === 401 || status === 403) {
    return new ProviderError('AUTH', message, {
      userText:
        'Alibaba не приняла ключ, Workspace ID или регион: они должны быть из одного места. Деньги не списаны',
    });
  }
  if (BUSY_CODES.test(code) || status === 429) {
    return new ProviderError('PROVIDER_CAPACITY', message, {
      retryAfterMs: 30_000,
      userText: 'Alibaba занята другими заданиями. Деньги не списаны',
    });
  }
  if (!INPUT_CODES.test(code) && (SERVER_CODES.test(code) || status >= 500)) {
    return new ProviderError('TRANSIENT', message, {
      userText: 'Сбой на стороне Alibaba. Деньги не списаны, задание можно запустить снова',
    });
  }
  return new ProviderError('INVALID_INPUT', message, {
    userText: 'Alibaba не приняла настройки задания. Деньги не списаны',
  });
}
