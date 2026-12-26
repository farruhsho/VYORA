import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json } from '../../../test/network';
import {
  STUDIO_PERMISSIONS,
  falOption,
  job,
  modelOptions,
  option,
  page,
  renderStudio,
} from '@/features/video-studio/testing';
import { ModelsPage } from './ModelsPage';
import { QueuePage } from './QueuePage';
import { stubStudio } from './testing';

describe('QueuePage', () => {
  it('shows what runs on the GPU, the single-GPU line and the job table (ru)', async () => {
    const running = job({
      status: 'RUNNING',
      startedAt: new Date(Date.now() - 30_000).toISOString(),
      label: 'Сцена 1 · шот 1.1',
      attemptCount: 1,
    });
    const queued = job({ status: 'QUEUED', label: 'Сцена 1 · шот 1.2' });
    stubStudio(({ route }) =>
      route.startsWith('GET /api/v1/ai/jobs?') ? json(page([running, queued])) : undefined,
    );
    renderStudio(<QueuePage />, { segment: 'ru' });
    expect(screen.getByRole('heading', { name: 'Очередь', level: 1 })).toBeInTheDocument();
    const now = await screen.findByTestId('studio-now-on-gpu');
    expect(await within(now).findByText('Сцена 1 · шот 1.1')).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Задания генерации' });
    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(2);
    expect(screen.queryByTestId('queue-platform')).not.toBeInTheDocument();
  });

  it('says that the free models are not connected only when nothing else makes the takes (ru)', async () => {
    const show = (models: ReturnType<typeof option>[]) => {
      stubStudio(({ route }) =>
        route.startsWith('GET /api/v1/ai/models') ? json(modelOptions(models)) : undefined,
      );
      return renderStudio(<QueuePage />, { segment: 'ru' });
    };
    const local = show([option()]);
    expect(await screen.findByTestId('studio-gpu-chip')).toBeInTheDocument();
    local.unmount();
    show([falOption()]);
    await waitFor(() => expect(screen.queryByTestId('studio-gpu-chip')).not.toBeInTheDocument());
  });

  it('adds the platform counts for people who manage the queue (ru)', async () => {
    stubStudio(({ route }) =>
      route === 'GET /api/v1/admin/ai/queue'
        ? json({
            paused: false,
            pausedProviderIds: [],
            counts: [
              { status: 'QUEUED', count: 3 },
              { status: 'RUNNING', count: 1 },
              { status: 'FAILED_NEEDS_REVIEW', count: 2 },
            ],
            oldestQueuedAt: null,
            deadLetterCount: 0,
            history: [],
            providers: [],
          })
        : undefined,
    );
    renderStudio(<QueuePage />, { segment: 'ru', permissions: [...STUDIO_PERMISSIONS, 'ai.queue.manage'] });
    expect(await screen.findByText('ждут: 3 · идут: 1 · требуют проверки: 2')).toBeInTheDocument();
  });
});

describe('ModelsPage', () => {
  it('renders the studio catalogue and the admin catalogue with their own titles (ru)', async () => {
    stubStudio(() => undefined);
    const { unmount } = renderStudio(<ModelsPage />, { segment: 'ru' });
    expect(screen.getByRole('heading', { name: 'Модели', level: 1 })).toBeInTheDocument();
    expect(screen.getByTestId('studio-models-page')).toBeInTheDocument();
    unmount();
    stubStudio(({ route }) => (route.startsWith('GET /api/v1/admin/ai/') ? json(page([])) : undefined));
    renderStudio(<ModelsPage admin />, { segment: 'ru', permissions: ['ai.registry.read'] });
    expect(screen.getByRole('heading', { name: 'Модели ИИ', level: 1 })).toBeInTheDocument();
    expect(screen.getByText(/только чтение/)).toBeInTheDocument();
  });
});
