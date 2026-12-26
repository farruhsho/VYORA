import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { json, stubApi } from '../../../test/network';
import { QueueDrawer } from './QueueDrawer';
import { QueueTable } from './QueueTable';
import { job, jobDetail, page, renderStudio } from './testing';

describe('QueueTable', () => {
  it('lists the active jobs with position, context, model, status and author, and cancels in bulk (ru)', async () => {
    const running = job({
      status: 'RUNNING',
      startedAt: new Date(Date.now() - 30_000).toISOString(),
      label: 'Сцена 1 · шот 1.1',
      attemptCount: 1,
    });
    const queued = job({ status: 'QUEUED', label: 'Сцена 1 · шот 1.2' });
    const sandbox = job({ status: 'QUEUED', shotId: null, sceneId: null, isTest: true });
    let jobs = [running, queued, sandbox];
    const calls = stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page(jobs));
      const cancel = /^POST \/api\/v1\/ai\/jobs\/(.+)\/cancel$/.exec(route);
      if (cancel) {
        jobs = jobs.map((entry) =>
          entry.id === cancel[1] ? { ...entry, status: 'CANCELLED' as const } : entry,
        );
        return json(jobDetail(jobs.find((entry) => entry.id === cancel[1])!));
      }
      return undefined;
    });
    renderStudio(<QueueTable />, { segment: 'ru' });
    const table = await screen.findByRole('table', { name: 'Задания генерации' });
    expect(calls[0]!.route).toContain(
      'status=QUEUED%2CSUBMITTING%2CRUNNING%2CPENDING_APPROVAL%2CBLOCKED_BUDGET',
    );
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('Сцена 1 · шот 1.1');
    expect(rows[0]).toHaveTextContent('Генерация…');
    expect(rows[0]).toHaveTextContent(/Попытка 1 из 3/);
    expect(rows[0]).toHaveTextContent('wan22.ti2v5b');
    expect(rows[0]).toHaveTextContent('Aida');
    expect(rows[1]).toHaveTextContent('В очереди · позиция 2');
    expect(rows[2]).toHaveTextContent('Отдельный клип');
    expect(rows[2]).toHaveTextContent('ТЕСТ');

    fireEvent.click(within(rows[1]!).getByRole('checkbox'));
    fireEvent.click(within(rows[2]!).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Отменить выбранные' }));
    await waitFor(() => expect(calls.filter(({ route }) => route.endsWith('/cancel'))).toHaveLength(2));
    expect(await screen.findByText('Отменено 2 задания')).toBeInTheDocument();
  });

  it('explains a failed paid take in its own words, and a cancel that only asks the seller (ru)', async () => {
    const paid = { modelKey: 'fal-ai.happywan@2026-12-07', shotId: null, sceneId: null };
    const failed = job({
      ...paid,
      status: 'FAILED_NEEDS_REVIEW',
      errorClass: 'INVALID_INPUT',
      errorCode: 'PRICE_CHANGED',
      errorMessage: 'Цена изменилась, пока дубль ждал. Деньги не списаны.',
    });
    const running = job({ ...paid, status: 'RUNNING', startedAt: new Date().toISOString() });
    stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([running, failed]));
      return route === `POST /api/v1/ai/jobs/${running.id}/cancel` ? json(jobDetail(running)) : undefined;
    });
    renderStudio(<QueueTable />, { segment: 'ru' });
    const rows = within(await screen.findByRole('table'))
      .getAllByRole('row')
      .slice(1);
    // The long state is no badge: the words of the server say it in full.
    expect(rows[1]).not.toHaveTextContent('Цена изменилась или подтверждение устарело');
    expect(rows[1]).toHaveTextContent('Цена изменилась, пока дубль ждал. Деньги не списаны.');
    expect(rows[1]).not.toHaveTextContent('Продавец не принял настройки');
    expect(within(rows[1]!).getByRole('button', { name: 'Повторить' })).toBeInTheDocument();
    fireEvent.click(within(rows[0]!).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Отменить выбранные' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Отменить дубль' }));
    expect(await screen.findByText('Попросили остановить 1 задание')).toBeInTheDocument();
  });

  it('shows cards in the narrow drawer of a laptop, and a long state as a sentence below its badge', async () => {
    const lost = job({
      modelKey: 'fal-ai.happywan@2026-12-07',
      shotId: null,
      sceneId: null,
      status: 'UNKNOWN_NEEDS_RECONCILE',
    });
    stubApi(({ route }) => (route.startsWith('GET /api/v1/ai/jobs?') ? json(page([lost])) : undefined));
    renderStudio(<QueueTable cards />, { segment: 'ru' });
    const card = await screen.findByTestId('studio-queue-card');
    expect(screen.queryByRole('table')).toBeNull();
    expect(within(card).getByTestId('studio-queue-reason')).toHaveTextContent(
      'Ответ продавца потерялся. Проверяем задание, второй раз не отправляем',
    );
  });

  it('filters by «Требуют проверки» and offers no retry for an unknown state', async () => {
    const unknown = job({ status: 'UNKNOWN_NEEDS_RECONCILE' });
    const calls = stubApi(({ route }) =>
      route.startsWith('GET /api/v1/ai/jobs?') ? json(page([unknown])) : undefined,
    );
    renderStudio(<QueueTable />);
    await screen.findByRole('table');
    fireEvent.click(screen.getByRole('button', { name: 'Need a check' }));
    await waitFor(() =>
      expect(calls.map(({ route }) => route).join()).toContain(
        'status=UNKNOWN_NEEDS_RECONCILE%2CFAILED_NEEDS_REVIEW',
      ),
    );
    const row = (await screen.findAllByRole('row'))[1]!;
    expect(row).toHaveTextContent('Status unknown: checking with ComfyUI, not sent again');
    expect(within(row).queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('tells two takes of the sandbox apart by their words and their time, as cards on a phone (ru)', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const own = { shotId: null, sceneId: null, status: 'SUCCEEDED' as const };
    const [first, second] = [
      job({ ...own, queuedAt: '2026-12-20T10:05:00.000Z' }),
      job({ ...own, queuedAt: '2026-12-20T10:07:00.000Z' }),
    ];
    stubApi(({ route }) => {
      if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([first, second]));
      if (route === `GET /api/v1/ai/jobs/${first.id}`)
        return json(jobDetail(first, [], { prompt: 'A cat on a roof.' }));
      if (route === `GET /api/v1/ai/jobs/${second.id}`)
        // The clip was filmed shot by shot: the list shows what he typed, not the text that was made of it.
        return json(
          jobDetail(second, [], {
            prompt: 'A live-action film scene, 2 shots with hard cuts.',
            settings: { onePrompt: { text: 'A ship at dawn.', how: 'shots', plan: null } },
          }),
        );
      return undefined;
    });
    renderStudio(<QueueTable initialFilter="done" />, { segment: 'ru' });
    const cards = await screen.findAllByTestId('studio-queue-card');
    await waitFor(() => expect(cards[0]).toHaveTextContent('A cat on a roof.'));
    await waitFor(() => expect(cards[1]).toHaveTextContent('A ship at dawn.'));
    expect(cards[1]).not.toHaveTextContent('live-action');
    const times = cards.map((card) => card.querySelector('time')!.textContent);
    expect(times[0]).toMatch(/:05/);
    expect(times[1]).toMatch(/:07/);
    vi.unstubAllGlobals();
  });

  it('the drawer button counts the active jobs and opens «Сейчас на GPU»', async () => {
    const running = job({ status: 'RUNNING', startedAt: new Date().toISOString(), shotId: null });
    stubApi(({ route }) =>
      route.startsWith('GET /api/v1/ai/jobs?') ? json(page([running, job()])) : undefined,
    );
    renderStudio(<QueueDrawer etaPerTakeSec={100} />, { segment: 'ru' });
    const button = await screen.findByTestId('studio-queue-button');
    await waitFor(() => expect(button).toHaveTextContent('2'));
    fireEvent.click(button);
    const now = await screen.findByTestId('studio-now-on-gpu');
    expect(now).toHaveTextContent('Отдельный клип');
    expect(now).toHaveTextContent('Один GPU: задачи выполняются по одной. Всего ≈ 4 мин');
  });
});
