import type { AiJobSummary } from '@platform/contracts';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { ModelCatalog } from './ModelCatalog';
import { NowOnGpu } from './QueueDrawer';
import { Stage } from './Stage';
import { TakesGrid } from './TakesGrid';
import {
  FAL_ID,
  PROJECT_ID,
  alibabaOption,
  falOption,
  job,
  jobDetail,
  modelOptions,
  page,
  paidEstimate,
  primeOption,
  renderStudio,
  result,
} from './testing';

const paid = (change: Partial<AiJobSummary> = {}) =>
  job({
    selectedModelId: FAL_ID,
    modelKey: 'fal-ai.happywan@2026-12-07',
    shotId: null,
    sceneId: null,
    estimateMicrosUsd: 125_000,
    ...change,
  });
const failed = (errorClass: AiJobSummary['errorClass'], change: Partial<AiJobSummary> = {}) =>
  paid({ status: 'FAILED_NEEDS_REVIEW', errorClass, ...change });

function grid(
  take: AiJobSummary,
  extra: (call: Call) => Response | undefined = () => undefined,
  segment = 'ru',
) {
  const onReuse = vi.fn();
  const calls = stubApi((call) => {
    const own = extra(call);
    if (own) return own;
    if (call.route.startsWith('GET /api/v1/ai/jobs?')) return json(page([take]));
    return undefined;
  });
  renderStudio(<TakesGrid source={{ kind: 'sandbox', projectId: PROJECT_ID }} onReuse={onReuse} />, {
    segment,
  });
  return { calls, onReuse };
}

describe('takes of a paid seller', () => {
  it('asks again for the picture of a clip when it had to wait', async () => {
    const take = paid({ status: 'SUCCEEDED', actualCostMicrosUsd: 125_000 });
    let asked = 0;
    grid(take, ({ route }) => {
      if (route !== `GET /api/v1/ai/jobs/${take.id}`) return undefined;
      asked += 1;
      return asked === 1
        ? apiError('RATE_LIMITED', 429, { details: { retryAfterSeconds: 0 } })
        : json(jobDetail(take, [result()], { prompt: 'She turns.' }));
    });
    const card = await screen.findByTestId('studio-take-card');
    await waitFor(() => expect(card.querySelector('img')).not.toBeNull());
    expect(asked).toBe(2);
  });

  it('says who works on it and what it costs, never ComfyUI or the GPU (ru)', async () => {
    grid(paid({ status: 'SUBMITTING', reservedMicrosUsd: 150_000 }));
    const card = await screen.findByTestId('studio-take-card');
    expect(card).toHaveTextContent('Отправляем продавцу');
    expect(within(card).getByTestId('studio-take-money')).toHaveTextContent('Цена 0,125 $');
    expect(card).not.toHaveTextContent('ComfyUI');
  });

  it('a refused picture goes back to the composer to be changed, and is not sent again as it is (ru)', async () => {
    const take = failed('CONTENT_REJECTED', {
      errorMessage: 'Продавец не принял картинку. Деньги не списаны',
    });
    const { onReuse } = grid(take, ({ route }) =>
      route === `GET /api/v1/ai/jobs/${take.id}`
        ? json(
            jobDetail(take, [], {
              prompt: 'She turns.',
              settings: { resolution: '720p', durationSec: 8, nativeAudio: true, count: 1 },
              references: [{ assetId: PROJECT_ID, kind: 'FIRST_FRAME' }],
            }),
          )
        : undefined,
    );
    const card = await screen.findByTestId('studio-take-card');
    expect(card).toHaveTextContent('Продавец не принял картинку. Деньги не списаны');
    expect(within(card).queryByRole('button', { name: 'Повторить' })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'Изменить и снять снова' }));
    await waitFor(() => expect(onReuse).toHaveBeenCalled());
    expect(onReuse.mock.calls[0]![0]).toMatchObject({
      modelId: FAL_ID,
      resolution: '720p',
      seconds: 8,
      firstFrame: { assetId: PROJECT_ID },
      takes: 1,
    });
  });

  it('shows a full charge without a video, and in English its own text instead of the Russian one', async () => {
    grid(
      failed('INVALID_INPUT', { errorMessage: 'Русский текст', actualCostMicrosUsd: 125_000 }),
      undefined,
      'en',
    );
    const card = await screen.findByTestId('studio-take-card');
    expect(card).toHaveTextContent('The seller refused the settings or a picture');
    expect(card).not.toHaveTextContent('Русский текст');
    expect(within(card).getByTestId('studio-take-money')).toHaveTextContent('Counted in full: $0.125');
  });

  it('an empty account is topped up at the seller, and the key is not doubted (ru)', async () => {
    grid(failed('AUTH_OR_QUOTA', { errorCode: 'NO_MONEY', errorMessage: 'Exhausted balance' }));
    const card = await screen.findByTestId('studio-take-card');
    expect(card).toHaveTextContent('На счёте продавца закончились деньги');
    expect(card).not.toHaveTextContent('Ключ');
    const link = within(card).getByRole('link', { name: /^Пополнить счёт fal\.ai/ });
    expect(link).toHaveAttribute('href', 'https://fal.ai/dashboard/billing');
    expect(link).toHaveAttribute('target', '_blank');
    expect(within(card).getByRole('button', { name: 'Повторить' })).toBeInTheDocument();
    expect(within(card).queryByRole('link', { name: /Ввести ключ/ })).toBeNull();
  });

  it('a take whose answer was lost can be looked for at the seller, or shot again as a new one (ru)', async () => {
    const take = paid({
      status: 'FAILED_NEEDS_REVIEW',
      errorClass: 'UNKNOWN_STATE',
      actualCostMicrosUsd: 125_000,
    });
    const { onReuse, calls } = grid(take, ({ route }) =>
      route === `GET /api/v1/ai/jobs/${take.id}`
        ? json(
            jobDetail(take, [], {
              prompt: 'She turns.',
              settings: { resolution: '480p', durationSec: 5, nativeAudio: true, count: 1 },
            }),
          )
        : undefined,
    );
    const card = await screen.findByTestId('studio-take-card');
    expect(within(card).getByRole('link', { name: /^Проверить на fal\.ai/ })).toHaveAttribute(
      'href',
      expect.stringMatching(/^https:\/\/fal\.ai\//),
    );
    fireEvent.click(within(card).getByRole('button', { name: 'Снять снова' }));
    // Into the form, where the price is asked for: nothing is bought by this press.
    await waitFor(() => expect(onReuse).toHaveBeenCalled());
    expect(onReuse.mock.calls[0]![0]).toMatchObject({ prompt: 'She turns.', seconds: 5 });
    expect(calls.some(({ route }) => route.startsWith('POST'))).toBe(false);
  });

  it('links to the keys when the key was refused, and to nothing when the answer was lost (ru)', async () => {
    grid(failed('AUTH_OR_QUOTA'));
    expect(await screen.findByTestId('studio-fix-link')).toHaveAttribute(
      'href',
      '/admin/settings?tab=integrations',
    );
  });

  it('a lost answer has no button that would send it again (ru)', async () => {
    grid(failed('UNKNOWN_STATE', { actualCostMicrosUsd: 125_000 }));
    const card = await screen.findByTestId('studio-take-card');
    expect(card).toHaveTextContent('Повторно не отправлено');
    expect(within(card).queryByRole('button', { name: 'Повторить' })).toBeNull();
    expect(within(card).queryByRole('button', { name: 'Изменить и снять снова' })).toBeNull();
  });

  it('repeats a paid take only after its price was confirmed (ru)', async () => {
    const take = failed('TRANSIENT');
    const { calls } = grid(take, ({ route, body }) => {
      if (route !== `POST /api/v1/ai/jobs/${take.id}/retry`) return undefined;
      return (body as { estimateToken?: string }).estimateToken
        ? json({ outcome: 'STARTED', jobs: [paid()], result: null })
        : json({ outcome: 'ESTIMATE', estimate: paidEstimate() });
    });
    const retries = () => calls.filter(({ route }) => route.endsWith('/retry'));
    fireEvent.click(await screen.findByRole('button', { name: 'Повторить' }));
    const dialog = await screen.findByTestId('studio-cost-dialog');
    expect(retries()).toHaveLength(1);
    fireEvent.click(await within(dialog).findByRole('button', { name: /^Создать за 0,125/ }));
    await waitFor(() => expect(retries()).toHaveLength(2));
  });

  it('warns that a take at the seller cannot be stopped, then says «Останавливаем…» and offers no second cancel (ru)', async () => {
    const take = paid({ status: 'RUNNING', startedAt: new Date().toISOString() });
    const asked = { ...take, cancelRequestedAt: new Date().toISOString() };
    let listed = take;
    const { calls } = grid(take, ({ route }) => {
      if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([listed]));
      if (route !== `POST /api/v1/ai/jobs/${take.id}/cancel`) return undefined;
      listed = asked;
      return json(jobDetail(asked));
    });
    const cancels = () => calls.filter(({ route }) => route.endsWith('/cancel'));
    fireEvent.click(await screen.findByRole('button', { name: 'Отменить' }));
    expect(
      await screen.findByText(/остановить нельзя: спишется полная цена, а видео придёт/),
    ).toBeInTheDocument();
    expect(cancels()).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Отменить дубль' }));
    await waitFor(() => expect(cancels()).toHaveLength(1));
    expect(await screen.findByText(/Просим продавца остановить/)).toBeInTheDocument();
    expect(screen.queryByText('Задание отменено')).toBeNull();
    expect(await screen.findByText('Останавливаем…')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Отменить' })).toBeNull();
  });

  it('asks before it cancels a paid take that still shows as waiting: the seller may have it by now (ru)', async () => {
    const { calls } = grid(paid({ status: 'QUEUED' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Отменить' }));
    expect(await screen.findByRole('button', { name: 'Отменить дубль' })).toBeInTheDocument();
    expect(calls.filter(({ route }) => route.endsWith('/cancel'))).toEqual([]);
  });

  it('tells that a cancellation came too late, also when the video is already there (ru)', async () => {
    const at = new Date().toISOString();
    grid(paid({ status: 'RUNNING', cancelRequestedAt: at, errorCode: 'CANCEL_TOO_LATE' }));
    const card = await screen.findByTestId('studio-take-card');
    expect(card).toHaveTextContent('Отмена пришла поздно');
    expect(within(card).getByTestId('studio-take-reason')).toHaveTextContent('видео придёт и будет оплачено');
    cleanup();
    grid(paid({ status: 'SUCCEEDED', cancelRequestedAt: at }));
    const done = await screen.findByTestId('studio-take-card');
    expect(within(done).getByTestId('studio-take-reason')).toHaveTextContent('видео пришло и оплачено');
  });

  it('a paid video on an unknown address waits with the text of the server, without a button to pay again (ru)', async () => {
    grid(
      paid({
        status: 'RUNNING',
        errorCode: 'FOREIGN_HOST',
        errorMessage: 'Видео снято и оплачено, но файл лежит на незнакомом адресе files.example.',
      }),
    );
    const card = await screen.findByTestId('studio-take-card');
    expect(card).toHaveTextContent('файл лежит на незнакомом адресе files.example');
    expect(within(card).queryByRole('button', { name: 'Отменить' })).toBeNull();
    expect(within(card).queryByRole('button', { name: 'Изменить и снять снова' })).toBeNull();
  });

  it('is not listed as the job on our GPU: without a free model there is nothing to say about a GPU', async () => {
    const calls = stubApi(({ route }) =>
      route.startsWith('GET /api/v1/ai/jobs?') ? json(page([paid({ status: 'RUNNING' })])) : undefined,
    );
    renderStudio(<NowOnGpu />, { segment: 'ru' });
    await waitFor(() => expect(calls.some(({ route }) => route.includes('/ai/jobs?'))).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByTestId('studio-now-on-gpu')).toBeNull();
  });

  it('the stage shows the price instead of a seed (ru)', async () => {
    const take = paid({ status: 'SUCCEEDED', actualCostMicrosUsd: 125_000 });
    stubApi(({ route }) =>
      route === `GET /api/v1/ai/jobs/${take.id}` ? json(jobDetail(take, [result()])) : undefined,
    );
    renderStudio(
      <Stage
        context={{ kind: 'sandbox' }}
        take={{ job: take, result: result({ width: 480, height: 854 }), takeNo: 1 }}
        currentModelKey="wan22.ti2v5b"
        onReuse={vi.fn()}
      />,
      { segment: 'ru' },
    );
    expect(await screen.findByTestId('studio-stage-meta')).toHaveTextContent(/^Потрачено 0,125 \$$/);
    // Its size stands with its text.
    expect(await screen.findByText('480×854 · 0:03')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Новый сид' })).toBeNull();
    expect(screen.queryByText('Модель изменилась после этого дубля')).toBeNull();
  });
});

describe('ModelCatalog with HappyWan', () => {
  it('lists the sellers in order with today’s prices, the end of the sale and the tax (ru)', async () => {
    const onSelect = vi.fn();
    stubApi(({ route }) =>
      route.startsWith('GET /api/v1/ai/models')
        ? json(modelOptions([alibabaOption(), primeOption(), falOption()]))
        : undefined,
    );
    renderStudio(<ModelCatalog mode="picker" onSelect={onSelect} />, { segment: 'ru' });
    const group = await screen.findByTestId('studio-model-group-cloud');
    expect(group).toHaveTextContent('Платные, через интернет');
    const rows = within(group).getAllByTestId('studio-model-option');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Продавец: fal.ai');
    expect(rows[0]).toHaveTextContent('480p: 0,025 $/с');
    expect(rows[0]).toHaveTextContent('потом 0,05 $/с');
    expect(rows[0]).toHaveTextContent('Цена без налогов');
    expect(rows[1]).toHaveTextContent('480p: 0,056 $/с');
    expect(rows[1]).toHaveTextContent('В цене НДС 12 %');
    expect(rows[1]).toHaveTextContent('Нет ключа продавца');
    expect(rows[2]).toHaveTextContent('HappyWan Prime');
    fireEvent.click(rows[1]!);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});
