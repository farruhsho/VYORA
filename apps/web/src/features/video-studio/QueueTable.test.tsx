import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json, stubApi } from '../../../test/network';
import { QueueDrawer } from './QueueDrawer';
import { QueueTable } from './QueueTable';
import { job, page, renderStudio } from './testing';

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
        return json({});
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
    expect(rows[2]).toHaveTextContent('Песочница');
    expect(rows[2]).toHaveTextContent('ТЕСТ');

    fireEvent.click(within(rows[1]!).getByRole('checkbox'));
    fireEvent.click(within(rows[2]!).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Отменить выбранные' }));
    await waitFor(() => expect(calls.filter(({ route }) => route.endsWith('/cancel'))).toHaveLength(2));
    expect(await screen.findByText('Отменено 2 задания')).toBeInTheDocument();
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
      expect(calls.at(-1)!.route).toContain('status=UNKNOWN_NEEDS_RECONCILE%2CFAILED_NEEDS_REVIEW'),
    );
    const row = (await screen.findAllByRole('row'))[1]!;
    expect(row).toHaveTextContent('Status unknown: checking with ComfyUI, not sent again');
    expect(within(row).queryByRole('button', { name: 'Retry' })).toBeNull();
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
    expect(now).toHaveTextContent('Песочница');
    expect(now).toHaveTextContent('Один GPU: задачи выполняются по одной. Всего ≈ 4 мин');
  });
});
