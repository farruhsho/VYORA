/**
 * HappyWan at fal.ai (D-045). Official pages read on 2026-12-23: the three endpoints below, the queue API, the error list,
 * the CDN and the billing questions (docs/design/VIDEO_STUDIO_SPEC.md section 9.10 has the addresses).
 *
 *  - POST https://queue.fal.run/<endpoint> answers with `request_id`; status, result and cancel use owner and app only.
 *  - `resolution`, `aspect_ratio`, `duration` and `audio` are always sent: the default is 1080p at double the price.
 *  - A failure with status 500 or above is free. A refusal with 422 may be charged, so it counts at its full price.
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

export const FAL_ADAPTER_KEY = 'fal-ai';
export const FAL_HAPPYWAN_KEY = 'fal-ai.happywan@2026-12-07';

const HOST = 'queue.fal.run';
const APP = 'alibaba/happy-wan';
/** Where fal keeps results: its CDN pages name these hosts and no other. */
const RESULT_HOSTS = new Set(['v3b.fal.media', 'v3.fal.media', 'fal.media']);
export const FAL_API_KEY = /^[\x21-\x7e]{16,512}$/;
const REQUEST_ID = /^[A-Za-z0-9-]{8,100}$/;

export class FalAdapter extends HappyWanAdapter<SellerAccount> {
  readonly key = FAL_ADAPTER_KEY;
  protected readonly models = { [FAL_HAPPYWAN_KEY]: APP };

  protected async account(): Promise<AccountState<SellerAccount>> {
    const fields = await this.deps.vault.get('fal-ai');
    const apiKey = fields?.api_key?.trim();
    if (!apiKey) return { ok: false, reason: 'задайте ключ fal.ai в разделе «Интеграции»' };
    if (!FAL_API_KEY.test(apiKey))
      return { ok: false, reason: 'ключ fal.ai записан с ошибкой, введите его снова' };
    // One price list for the whole world.
    return { ok: true, account: { region: 'global', apiKey } };
  }

  protected async send(account: SellerAccount, request: HappyWanRequest): Promise<string> {
    const { firstFrame, lastFrame, references } = request;
    const frames = firstFrame !== null || lastFrame !== null;
    const endpoint = frames
      ? 'image-to-video'
      : references.length > 0
        ? 'reference-to-video'
        : 'text-to-video';
    const answer = await callSeller(this.deps.http, {
      method: 'POST',
      url: `https://${HOST}/${APP}/${endpoint}`,
      host: HOST,
      headers: headersOf(account),
      timeoutMs: this.timeouts.submitMs,
      json: {
        prompt: request.prompt,
        ...(firstFrame ? { start_image_url: firstFrame } : {}),
        ...(lastFrame ? { end_image_url: lastFrame } : {}),
        ...(references.length > 0 ? { reference_image_urls: references } : {}),
        resolution: request.resolution,
        aspect_ratio: request.aspectRatio,
        duration: request.seconds,
        audio: request.audio,
        enable_safety_checker: true,
      },
    });
    if (!answer.ok) throw refusal(answer, account, 'submit');
    const id = textOf(answer.json.request_id);
    if (id && REQUEST_ID.test(id)) return id;
    // Accepted, but we do not know what: it may be running.
    throw new ProviderError('UNKNOWN_STATE', 'fal.ai accepted the request without an id', {
      mayHaveBeenAccepted: true,
    });
  }

  protected async task(account: SellerAccount, id: string): Promise<SellerTask> {
    const status = await this.get(account, `${id}/status`);
    if (status.status === 404) return { state: 'NOT_FOUND' };
    if (!status.ok) throw refusal(status, account, 'status');
    const state = textOf(status.json.status);
    if (state === 'IN_QUEUE' || state === 'IN_PROGRESS') return { state: 'RUNNING', stage: state };
    if (state !== 'COMPLETED') throw new ProviderError('TRANSIENT', 'fal.ai gave no known status');

    const failed = textOf(status.json.error) ?? textOf(status.json.error_type);
    const result = await this.get(account, id);
    if (result.status === 404) return { state: 'NOT_FOUND' };
    if (result.ok) {
      const url = textOf(recordOf(result.json.video).url);
      if (url) {
        const milliseconds = millisecondsOf(result.json.duration);
        return { state: 'DONE', url, outputMs: milliseconds, billedMs: milliseconds };
      }
      return {
        state: 'FAILED',
        error: new ProviderError('TRANSIENT', `No video in the result: ${safeText(failed, account.apiKey)}`, {
          mayBeCharged: true,
          userText: 'fal.ai закончил задание без видео. Деньги могли списаться: учтена полная цена',
        }),
      };
    }
    // The key or the line, not the task: ask again later. A server error is the task's own only if its status says so.
    const ofTask = result.status === 422 || (failed !== null && ![401, 403, 429].includes(result.status));
    if (!ofTask) throw refusal(result, account, 'status');
    return { state: 'FAILED', error: refusal(result, account, 'result', failed) };
  }

  protected async stop(account: SellerAccount, id: string): Promise<CancelOutcome> {
    const answer = await callSeller(this.deps.http, {
      method: 'PUT',
      url: this.requestUrl(`${id}/cancel`),
      host: HOST,
      headers: headersOf(account),
      timeoutMs: this.timeouts.statusMs,
    });
    // 200: taken out of the queue. 202: it was running and may still finish. 400: finished. 404 is no answer: a task that
    // was sent a second ago may not be known yet, so the next check asks again.
    if (answer.status === 200) return 'STOPPED';
    if ([202, 400].includes(answer.status)) return 'TOO_LATE';
    throw refusal(answer, account, 'status');
  }

  protected async checkKey(account: SellerAccount): Promise<void> {
    const answer = await this.get(account, `${randomUUID()}/status`);
    if (answer.status === 404 || answer.ok) return;
    throw refusal(answer, account, 'status');
  }

  protected isResultHost(host: string): boolean {
    return RESULT_HOSTS.has(host);
  }

  private get(account: SellerAccount, path: string): Promise<SellerAnswer> {
    return callSeller(this.deps.http, {
      method: 'GET',
      url: this.requestUrl(path),
      host: HOST,
      headers: headersOf(account),
      timeoutMs: this.timeouts.statusMs,
    });
  }

  /** Built here from our own parts; the addresses in the answers of the seller are never followed. */
  private requestUrl(path: string): string {
    return `https://${HOST}/${APP}/requests/${path}`;
  }
}

const headersOf = ({ apiKey }: SellerAccount) => ({ authorization: `Key ${apiKey}` });

/** An answer that is not 2xx, in our words. `step` decides what it means for the money. */
function refusal(
  { status, json }: SellerAnswer,
  { apiKey }: SellerAccount,
  step: 'submit' | 'status' | 'result',
  failed: string | null = null,
): ProviderError {
  const details = Array.isArray(json.detail) ? json.detail.map(recordOf) : [];
  const types = details.map(({ type }) => textOf(type)).filter((type) => type !== null);
  const said =
    details.map(({ msg }) => textOf(msg)).find((msg) => msg !== null) ??
    textOf(json.detail) ??
    textOf(json.error) ??
    failed;
  const message = `fal.ai ${status}${types.length > 0 ? ` ${types.join(', ')}` : ''}: ${safeText(said, apiKey)}`;
  const mayBeCharged = status === 422;
  const money = mayBeCharged ? 'fal.ai мог взять за это деньги: учтена полная цена' : 'Деньги не списаны';
  if (types.includes('content_policy_violation')) {
    return new ProviderError('CONTENT_REJECTED', message, {
      mayBeCharged,
      userText: `Проверка содержимого fal.ai отклонила задание. ${money}`,
    });
  }
  if (status === 401) {
    return new ProviderError('AUTH', message, {
      // Also the answer of the key check, which stands on the integration page itself.
      userText:
        'fal.ai не принял ключ: он введён с ошибкой или удалён в кабинете fal.ai. Введите ключ ещё раз. Деньги не списаны',
    });
  }
  // "User is locked. Reason: Exhausted balance." The key is good: a new one would not help.
  if (status === 402 || (status === 403 && /balance|top.?up/i.test(said ?? ''))) {
    return new ProviderError('NO_MONEY', message, {
      userText: 'На счёте fal.ai закончились деньги. Деньги не списаны',
    });
  }
  if (status === 403) {
    return new ProviderError('AUTH', message, {
      userText: 'fal.ai отказал в доступе: у ключа нет нужных прав. Деньги не списаны',
    });
  }
  if (status === 429) {
    return new ProviderError('PROVIDER_CAPACITY', message, {
      retryAfterMs: 30_000,
      userText: 'fal.ai занят другими заданиями, отправим позже. Деньги не списаны',
    });
  }
  if (status >= 500) {
    // An answer in the seller's own format says that the request failed. Anything else comes from a machine on the way,
    // and behind it the request may have been accepted.
    const explained = details.length > 0 || textOf(json.detail) !== null || failed !== null;
    return step === 'submit' && !explained
      ? new ProviderError('UNKNOWN_STATE', message, { mayHaveBeenAccepted: true })
      : new ProviderError('TRANSIENT', message, {
          userText: 'Сбой на стороне fal.ai. Деньги не списаны, задание можно запустить снова',
        });
  }
  return new ProviderError('INVALID_INPUT', message, {
    mayBeCharged,
    userText: `fal.ai не принял настройки задания. ${money}`,
  });
}
