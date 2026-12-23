import { HEADERS } from '@platform/contracts/dist/common';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { json } from '../../../test/network';
import {
  PROJECT_ID,
  SCENE_ID,
  SHOT_ID,
  STUDIO_PERMISSIONS,
  page,
  renderStudio,
  shot,
} from '@/features/video-studio/testing';
import { GeneratePage } from './GeneratePage';
import { EPISODE_ID, ME_ID, episode, project, scene, stubStudio } from './testing';

const SANDBOX_ID = '0192f0c1-0000-7000-8000-0000000000a9';
const SANDBOX_TITLE = `sandbox-${ME_ID}`;
const CREATE = [...STUDIO_PERMISSIONS, 'studio.project.create' as const];

afterEach(() => {
  window.history.pushState({}, '', '/');
  sessionStorage.clear();
});

describe('GeneratePage', () => {
  it('creates the sandbox on first use: reserved title, not publishable (ru)', async () => {
    const calls = stubStudio(({ route }) => {
      if (route.startsWith('GET /api/v1/studio/projects?')) return json(page([]));
      if (route === 'POST /api/v1/studio/projects')
        return json(project({ id: SANDBOX_ID, title: SANDBOX_TITLE, publishable: false }), 201);
      return undefined;
    });
    renderStudio(<GeneratePage />, { segment: 'ru', permissions: CREATE });
    expect(await screen.findByTestId('generate-context')).toHaveTextContent('Песочница — Aida');
    const find = calls.find(({ route }) => route.startsWith('GET /api/v1/studio/projects?'))!;
    const query = new URL(find.route.split(' ')[1]!, 'http://x').searchParams;
    expect(query.get('q')).toBe(SANDBOX_TITLE);
    expect(query.get('ownerId')).toBe(ME_ID);
    const create = calls.find(({ route }) => route === 'POST /api/v1/studio/projects')!;
    expect(create.body).toEqual({ title: SANDBOX_TITLE, originalLanguageCode: 'ru', publishable: false });
    expect(create.headers.get(HEADERS.idempotencyKey)).toBeTruthy();
    // The reserved title is never shown.
    expect(screen.queryByText(SANDBOX_TITLE)).not.toBeInTheDocument();
    await waitFor(() =>
      expect(
        calls.some(({ route }) => route.startsWith(`GET /api/v1/ai/jobs?`) && route.includes(SANDBOX_ID)),
      ).toBe(true),
    );
  });

  it('finds an existing sandbox without creating another', async () => {
    const calls = stubStudio(({ route }) => {
      if (route.startsWith('GET /api/v1/studio/projects?'))
        return json(page([project({ id: SANDBOX_ID, title: SANDBOX_TITLE, publishable: false })]));
      return undefined;
    });
    renderStudio(<GeneratePage />, { permissions: CREATE });
    expect(await screen.findByTestId('generate-context')).toHaveTextContent('Sandbox — Aida');
    await screen.findByTestId('studio-workspace');
    expect(calls.some(({ route }) => route === 'POST /api/v1/studio/projects')).toBe(false);
  });

  it('finds what was typed again after the page was left', async () => {
    stubStudio(({ route }) =>
      route.startsWith('GET /api/v1/studio/projects?')
        ? json(page([project({ id: SANDBOX_ID, title: SANDBOX_TITLE, publishable: false })]))
        : undefined,
    );
    const first = renderStudio(<GeneratePage />, { permissions: CREATE });
    fireEvent.change(await screen.findByTestId('studio-prompt'), { target: { value: 'A long prompt.' } });
    await waitFor(() =>
      expect(sessionStorage.getItem(`video-studio.draft.${ME_ID}.${SANDBOX_ID}`)).toContain('A long prompt.'),
    );
    first.unmount();
    renderStudio(<GeneratePage />, { permissions: CREATE });
    expect(((await screen.findByTestId('studio-prompt')) as HTMLTextAreaElement).value).toBe(
      'A long prompt.',
    );
  });

  it('works on a phone: the three parts are tabs, and only one of them is shown (ru)', async () => {
    stubStudio(({ route }) =>
      route.startsWith('GET /api/v1/studio/projects?')
        ? json(page([project({ id: SANDBOX_ID, title: SANDBOX_TITLE, publishable: false })]))
        : undefined,
    );
    renderStudio(<GeneratePage />, { segment: 'ru', permissions: CREATE });
    const panes = await screen.findByTestId('studio-panes');
    expect(screen.queryByTestId('studio-narrow')).toBeNull();
    const part = (name: string) => screen.getByRole('region', { name });
    expect(part('Съёмка')).not.toHaveClass('max-md:hidden');
    expect(part('Дубли')).toHaveClass('max-md:hidden');
    fireEvent.click(within(panes).getByRole('tab', { name: 'Дубли · 0' }));
    expect(part('Дубли')).not.toHaveClass('max-md:hidden');
    expect(part('Съёмка')).toHaveClass('max-md:hidden');
  });

  it('says why there is no sandbox when the person may not create projects', async () => {
    const calls = stubStudio(({ route }) =>
      route.startsWith('GET /api/v1/studio/projects?') ? json(page([])) : undefined,
    );
    renderStudio(<GeneratePage />, { segment: 'ru' });
    expect(await screen.findByText(/нет права создавать проекты/)).toBeInTheDocument();
    expect(calls.some(({ route }) => route === 'POST /api/v1/studio/projects')).toBe(false);
  });

  it('works on a shot of the board with ?shot= (ru)', async () => {
    window.history.pushState({}, '', `/studio/generate?shot=${SHOT_ID}`);
    stubStudio(({ route }) => {
      if (route === `GET /api/v1/studio/shots/${SHOT_ID}`) return json(shot({ prompt: 'Она смотрит вниз.' }));
      if (route === `GET /api/v1/studio/scenes/${SCENE_ID}`) return json(scene());
      if (route === `GET /api/v1/studio/projects/${PROJECT_ID}`) return json(project());
      if (route.startsWith(`GET /api/v1/studio/projects/${PROJECT_ID}/episodes`))
        return json(page([episode()]));
      return undefined;
    });
    renderStudio(<GeneratePage />, { segment: 'ru' });
    const context = await screen.findByTestId('generate-context');
    await waitFor(() => expect(context).toHaveTextContent('Ранг: Пепел › Эп. 1 › Шот 1.2'));
    expect(context).toHaveAttribute('href', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}?shot=${SHOT_ID}`);
    expect(((await screen.findByTestId('studio-prompt')) as HTMLTextAreaElement).value).toBe(
      'Она смотрит вниз.',
    );
  });
});
