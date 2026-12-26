import type { GenerationJobStatus } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { json, stubApi } from '../../../test/network';
import { TakeCard } from './TakeCard';
import { TakesGrid } from './TakesGrid';
import { PROJECT_ID, SHOT_ID, estimate, job, jobDetail, page, renderStudio, result } from './testing';

const RU: Record<GenerationJobStatus, string> = {
  QUEUED: 'В очереди · позиция 2',
  SUBMITTING: 'Отправка в ComfyUI',
  RUNNING: 'Генерация…',
  SUCCEEDED: 'Дубль 1',
  FAILED_NEEDS_REVIEW: 'Не хватило видеопамяти',
  UNKNOWN_NEEDS_RECONCILE: 'Статус неизвестен — сверяем с ComfyUI, повторно не отправляем',
  PENDING_APPROVAL: 'Нужен бюджет или одобрение',
  BLOCKED_BUDGET: 'Нужен бюджет или одобрение',
  REJECTED_SAFETY: 'Промпт отклонён проверкой: minors',
  CANCELLED: 'Отменено',
};

describe('TakeCard', () => {
  it.each(Object.entries(RU) as [GenerationJobStatus, string][])('shows %s in Russian', (status, text) => {
    stubApi(() => undefined);
    const onRetry = vi.fn();
    const onCancel = vi.fn();
    renderStudio(
      <TakeCard
        job={job({
          status,
          ...(status === 'FAILED_NEEDS_REVIEW' ? { errorClass: 'PROVIDER_CAPACITY' as const } : {}),
          ...(status === 'REJECTED_SAFETY' ? { errorMessage: 'minors' } : {}),
        })}
        result={status === 'SUCCEEDED' ? result() : null}
        takeNo={1}
        position={2}
        onRetry={onRetry}
        onCancel={onCancel}
      />,
      { segment: 'ru' },
    );
    const card = screen.getByTestId('studio-take-card');
    expect(card).toHaveAttribute('data-status', status);
    expect(card).toHaveTextContent(text);
    const retry = within(card).queryByRole('button', { name: 'Повторить' });
    const cancel = within(card).queryByRole('button', { name: 'Отменить' });
    expect(Boolean(retry)).toBe(status === 'FAILED_NEEDS_REVIEW');
    expect(Boolean(cancel)).toBe(
      ['QUEUED', 'SUBMITTING', 'RUNNING', 'PENDING_APPROVAL', 'BLOCKED_BUDGET'].includes(status),
    );
  });

  it('a running take shows elapsed time against the ETA, never a made-up percent', () => {
    stubApi(() => undefined);
    const startedAt = new Date(Date.now() - 72_000).toISOString();
    renderStudio(<TakeCard job={job({ status: 'RUNNING', startedAt })} takeNo={3} etaSec={100} />, {
      segment: 'ru',
    });
    expect(screen.getByTestId('studio-take-elapsed')).toHaveTextContent('1:12 из ~1:40');
    expect(screen.getByTestId('studio-take-card')).not.toHaveTextContent('%');
  });

  it.each([
    ['ru', 'NO_MEMORY', 'Видео готово, сохраняем файл', 'Не хватает памяти. Пробуем ещё раз'],
    ['en', 'NO_MEMORY', 'Your video is ready, saving the file', 'Not enough memory. Trying again'],
    ['en', 'NO_DISK_SPACE', 'Your video is ready, saving the file', 'Not enough disk space. Trying again'],
  ])('says in %s why a paid file is not here yet: %s', (segment, errorCode, state, reason) => {
    stubApi(() => undefined);
    const waiting = job({ status: 'RUNNING', modelKey: 'fal-ai.happywan@2026-12-07', errorCode });
    renderStudio(<TakeCard job={waiting} takeNo={1} onCancel={vi.fn()} />, { segment });
    const card = screen.getByTestId('studio-take-card');
    expect(card).toHaveTextContent(state);
    expect(card).toHaveTextContent(reason);
    // The take is paid for and made: there is nothing left to cancel.
    expect(within(card).queryByRole('button', { name: /^(Отменить|Cancel)$/ })).not.toBeInTheDocument();
  });

  it('without a small picture shows the first moment of the clip, and loads no more than that', async () => {
    const summary = job({ status: 'SUCCEEDED' });
    const bare = result({ jobId: summary.id, asset: { ...result().asset, thumbnailUrl: null } as never });
    const calls = stubApi(({ route }) =>
      route.startsWith('POST /api/v1/media/assets/')
        ? json({ url: 'https://media.example.test/take.mp4?sig=1', expiresAt: '2026-12-20T11:00:00.000Z' })
        : undefined,
    );
    renderStudio(<TakeCard job={summary} result={bare} takeNo={1} />, { segment: 'ru' });
    const still = await screen.findByTestId('studio-take-still');
    expect(still).toHaveAttribute('src', 'https://media.example.test/take.mp4?sig=1#t=0.1');
    expect(still).toHaveAttribute('preload', 'metadata');
    expect(still).not.toHaveAttribute('autoplay');
    // A clip that this browser cannot open leaves the word.
    fireEvent.error(still);
    expect(screen.queryByTestId('studio-take-still')).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it('with a small picture asks for no video before the mouse is over the card', () => {
    const calls = stubApi(() => undefined);
    renderStudio(<TakeCard job={job({ status: 'SUCCEEDED' })} result={result()} takeNo={1} />);
    expect(screen.queryByTestId('studio-take-still')).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('marks test output and the main take', () => {
    stubApi(() => undefined);
    renderStudio(
      <TakeCard
        job={job({ status: 'SUCCEEDED', isTest: true })}
        result={result({ isSelected: true })}
        takeNo={2}
      />,
      { segment: 'ru' },
    );
    const card = screen.getByTestId('studio-take-card');
    expect(card).toHaveTextContent('ТЕСТ');
    expect(card).toHaveTextContent('Основной');
    expect(card).toHaveTextContent('сид 2');
  });

  it('the reconcile card has no retry, even with a retry handler', () => {
    stubApi(() => undefined);
    renderStudio(<TakeCard job={job({ status: 'UNKNOWN_NEEDS_RECONCILE' })} takeNo={1} onRetry={vi.fn()} />);
    expect(screen.getByTestId('studio-take-card')).toHaveTextContent(
      'Status unknown: checking with ComfyUI, not sent again',
    );
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });
});

describe('TakesGrid', () => {
  it('polls while a job is unfinished, then shows the finished take and stops', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const running = job({ status: 'RUNNING', startedAt: new Date().toISOString() });
      let status: GenerationJobStatus = 'RUNNING';
      const take = result({ jobId: running.id });
      const calls = stubApi(({ route }) => {
        if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([{ ...running, status }]));
        if (route === `GET /api/v1/ai/jobs/${running.id}`)
          return json(jobDetail({ ...running, status: 'SUCCEEDED' }, [take]));
        return undefined;
      });
      renderStudio(<TakesGrid source={{ kind: 'shot', shotId: SHOT_ID, label: '1.2' }} />, { segment: 'ru' });
      expect(await screen.findByText('Дубли шота 1.2 · 1')).toBeInTheDocument();
      expect(screen.getByTestId('studio-take-card')).toHaveAttribute('data-status', 'RUNNING');
      const lists = () => calls.filter(({ route }) => route.startsWith('GET /api/v1/ai/jobs?')).length;
      expect(lists()).toBe(1);
      expect(calls[0]!.route).toContain(`shotId=${SHOT_ID}`);

      status = 'SUCCEEDED';
      await vi.advanceTimersByTimeAsync(3100);
      await waitFor(() =>
        expect(screen.getByTestId('studio-take-card')).toHaveAttribute('data-status', 'SUCCEEDED'),
      );
      expect(await screen.findByText('Дубль готов')).toBeInTheDocument();
      const after = lists();
      await vi.advanceTimersByTimeAsync(9000);
      expect(lists()).toBe(after);
    } finally {
      vi.useRealTimers();
    }
  });

  describe('the message «Дубль готов»', () => {
    beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => void vi.useRealTimers());

    /** One take is ready, the other one ends when the test says so. */
    async function shooting(isNewestShown: boolean) {
      const running = job({ status: 'RUNNING', startedAt: new Date().toISOString() });
      const older = job({ status: 'SUCCEEDED', queuedAt: '2026-12-20T08:00:00.000Z' });
      let status: GenerationJobStatus = 'RUNNING';
      stubApi(({ route }) => {
        if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([{ ...running, status }, older]));
        for (const own of [running, older])
          if (route === `GET /api/v1/ai/jobs/${own.id}`)
            return json(
              jobDetail({ ...own, status: 'SUCCEEDED' }, [result({ id: `r-${own.id}`, jobId: own.id })]),
            );
        return undefined;
      });
      const onOpen = vi.fn();
      const view = renderStudio(
        <TakesGrid
          source={{ kind: 'shot', shotId: SHOT_ID, label: '1.2' }}
          onOpen={onOpen}
          isNewestShown={isNewestShown}
        />,
        { segment: 'ru' },
      );
      await screen.findByText('Дубли шота 1.2 · 2');
      status = 'SUCCEEDED';
      await vi.advanceTimersByTimeAsync(3100);
      const openTake = async (n: number) =>
        fireEvent.click(await screen.findByRole('button', { name: `Открыть дубль ${n}` }));
      return { view, onOpen, running, openTake };
    }

    it('goes away when that take is opened, and not with another one', async () => {
      const { onOpen, running, openTake } = await shooting(false);
      expect(await screen.findByTestId('app-toast')).toHaveTextContent('Дубль готов');
      await openTake(1);
      expect(screen.getByTestId('app-toast')).toBeInTheDocument();
      await openTake(2);
      expect(onOpen).toHaveBeenLastCalledWith(
        expect.objectContaining({ job: expect.objectContaining({ id: running.id }) }),
      );
      await waitFor(() => expect(screen.queryByTestId('app-toast')).not.toBeInTheDocument());
    });

    it('is only spoken when the take opened by itself: nothing covers the title', async () => {
      await shooting(true);
      const words = await screen.findByText('Дубль готов');
      expect(words.closest('[role=status]')).toHaveClass('sr-only');
      expect(screen.queryByTestId('app-toast')).not.toBeInTheDocument();
    });

    it('goes away with the list, because its button would lead nowhere', async () => {
      const { view } = await shooting(false);
      await screen.findByTestId('app-toast');
      view.rerender(<p>Доска</p>);
      await waitFor(() => expect(screen.queryByText('Дубль готов')).not.toBeInTheDocument());
    });
  });

  it('retries a failed take in two steps and never offers it for an unknown state', async () => {
    const failed = job({ status: 'FAILED_NEEDS_REVIEW', errorClass: 'TRANSIENT', shotId: null });
    const unknown = job({ status: 'UNKNOWN_NEEDS_RECONCILE', shotId: null });
    const calls = stubApi(({ route, body }) => {
      if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([failed, unknown]));
      if (route === `POST /api/v1/ai/jobs/${failed.id}/retry`) {
        return (body as { estimateToken?: string }).estimateToken
          ? json({ outcome: 'STARTED', jobs: [job()], result: null })
          : json({ outcome: 'ESTIMATE', estimate: estimate() });
      }
      return undefined;
    });
    renderStudio(<TakesGrid source={{ kind: 'sandbox', projectId: PROJECT_ID }} />);
    expect(await screen.findByText('My clips · 2')).toBeInTheDocument();
    expect(calls[0]!.route).toContain(`projectId=${PROJECT_ID}`);
    const cards = screen.getAllByTestId('studio-take-card');
    const reconcile = cards.find((card) => card.dataset.status === 'UNKNOWN_NEEDS_RECONCILE')!;
    expect(within(reconcile).queryByRole('button', { name: 'Retry' })).toBeNull();
    const broken = cards.find((card) => card.dataset.status === 'FAILED_NEEDS_REVIEW')!;
    expect(broken).toHaveTextContent('ComfyUI unavailable');
    fireEvent.click(within(broken).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(calls.filter(({ route }) => route.endsWith('/retry'))).toHaveLength(2));
    const [first, second] = calls.filter(({ route }) => route.endsWith('/retry'));
    expect(first!.headers.get('Idempotency-Key')).not.toBe(second!.headers.get('Idempotency-Key'));
    expect(second!.body).toMatchObject({ estimateToken: 'estimate-token-0123456789abcdef' });
  });
});
