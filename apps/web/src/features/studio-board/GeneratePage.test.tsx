import type { Shot } from '@platform/contracts';
import { HEADERS } from '@platform/contracts/dist/common';
import { useState } from 'react';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { json, type Call } from '../../../test/network';
import {
  PROJECT_ID,
  SCENE_ID,
  SHOT_ID,
  STUDIO_PERMISSIONS,
  falOption,
  job,
  jobDetail,
  modelOptions,
  page,
  paidEstimate,
  renderStudio,
  result,
  shot,
} from '@/features/video-studio/testing';
import { GeneratePage } from './GeneratePage';
import { EPISODE_ID, ME_ID, episode, project, scene, sceneSummary, script, stubStudio } from './testing';

const SANDBOX_ID = '0192f0c1-0000-7000-8000-0000000000a9';
const SANDBOX_TITLE = `sandbox-${ME_ID}`;
const CREATE = [...STUDIO_PERMISSIONS, 'studio.project.create' as const];

afterEach(() => {
  window.history.pushState({}, '', '/');
  sessionStorage.clear();
  localStorage.clear();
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
    expect(screen.getByRole('heading', { level: 1, name: 'Снять клип' })).toBeVisible();
    // What happens with the clip is said behind «?».
    const help = screen.getByTestId('app-help');
    expect(screen.getByTestId('app-help-text')).not.toBeVisible();
    fireEvent.click(help);
    expect(screen.getByTestId('app-help-text')).toHaveTextContent('к зрителям он не попадёт');
    await screen.findByTestId('studio-workspace');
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
    expect(screen.getByRole('heading', { level: 1, name: 'Make a clip' })).toBeVisible();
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
    expect(await screen.findByText(/Попросите владельца/)).toBeInTheDocument();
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
    // To the board itself: the panel of this shot would ask to pay for it once more.
    expect(context).toHaveAttribute('href', `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}`);
    expect(screen.getByRole('link', { name: 'Снять отдельный клип' })).toHaveAttribute(
      'href',
      '/studio/generate',
    );
    expect(((await screen.findByTestId('studio-prompt')) as HTMLTextAreaElement).value).toBe(
      'Она смотрит вниз.',
    );
  });

  /** The server keeps the shot, and prices and makes a take from what it keeps. */
  function shotServer(own: (call: Call) => Response | undefined = () => undefined) {
    const server = { shot: shot({ prompt: 'The first text.' }) as Shot };
    const calls = stubStudio((call) => {
      const answer = own(call);
      if (answer) return answer;
      const { route, body } = call;
      if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([falOption()]));
      if (route === `GET /api/v1/studio/shots/${SHOT_ID}`) return json(server.shot);
      if (route === `PUT /api/v1/studio/shots/${SHOT_ID}/prompt`) {
        server.shot = { ...server.shot, prompt: (body as { prompt: string }).prompt };
        return json(server.shot);
      }
      if (route === `POST /api/v1/studio/shots/${SHOT_ID}/generate`)
        return json({ outcome: 'ESTIMATE', estimate: paidEstimate() });
      if (route === `GET /api/v1/studio/scenes/${SCENE_ID}`) return json(scene());
      if (route === `GET /api/v1/studio/projects/${PROJECT_ID}`) return json(project());
      if (route.startsWith(`GET /api/v1/studio/projects/${PROJECT_ID}/episodes`))
        return json(page([episode()]));
      if (route.startsWith(`GET /api/v1/studio/projects/${PROJECT_ID}/characters`)) return json(page([]));
      if (route === 'POST /api/v1/ai/estimates') return json(paidEstimate());
      return undefined;
    });
    return { server, calls };
  }
  const prompt = async () => (await screen.findByTestId('studio-prompt')) as HTMLTextAreaElement;

  it('comes back to the last words of a shot, and prices exactly the words on the screen', async () => {
    window.history.pushState({}, '', `/studio/generate?shot=${SHOT_ID}`);
    const { server, calls } = shotServer();
    /** Leaves the page and comes back with the same memory, as the links of the app do. */
    function Pages() {
      const [here, setHere] = useState(true);
      return (
        <>
          <button onClick={() => setHere(!here)}>go</button>
          {here && <GeneratePage />}
        </>
      );
    }
    renderStudio(<Pages />);
    const go = () => fireEvent.click(screen.getByRole('button', { name: 'go' }));
    fireEvent.change(await prompt(), { target: { value: 'The second text.' } });
    // Left before the autosave: the form saves on its way out.
    go();
    await waitFor(() => expect(server.shot.prompt).toContain('The second text.'));
    go();
    await waitFor(async () => expect((await prompt()).value).toBe('The second text.'));

    // Back to the first words, which an old copy of the page would take for saved.
    fireEvent.change(await prompt(), { target: { value: 'The first text.' } });
    const create = screen.getByTestId('studio-generate');
    await waitFor(() => expect(create).toBeEnabled());
    fireEvent.click(create);
    await screen.findByTestId('studio-cost-dialog');
    const writes = calls.filter(({ route }) => !route.startsWith('GET ') && route.includes(SHOT_ID));
    expect(writes.at(-1)!.route).toBe(`POST /api/v1/studio/shots/${SHOT_ID}/generate`);
    expect(writes.at(-2)).toMatchObject({
      route: `PUT /api/v1/studio/shots/${SHOT_ID}/prompt`,
      body: { prompt: 'The first text.' },
    });
  });

  it('saves the words again before a take, also when they look saved', async () => {
    window.history.pushState({}, '', `/studio/generate?shot=${SHOT_ID}`);
    const { server, calls } = shotServer();
    renderStudio(<GeneratePage />);
    expect((await prompt()).value).toBe('The first text.');
    // Somebody else, or another window, changed the shot meanwhile.
    server.shot = { ...server.shot, prompt: 'Other words.' };
    const create = screen.getByTestId('studio-generate');
    await waitFor(() => expect(create).toBeEnabled());
    fireEvent.click(create);
    await screen.findByTestId('studio-cost-dialog');
    expect(server.shot.prompt).toBe('The first text.');
    const put = calls.findIndex(({ route }) => route.startsWith('PUT '));
    expect(put).toBeGreaterThan(-1);
    expect(put).toBeLessThan(calls.findIndex(({ route }) => route.endsWith('/generate')));
  });

  it('opens on the newest take when the board sends somebody to choose one, and leads on (ru)', async () => {
    window.history.pushState({}, '', `/studio/generate?shot=${SHOT_ID}&show=takes`);
    const summary = job({ status: 'SUCCEEDED', shotId: SHOT_ID });
    let isChosen = false;
    let others = [shot({ id: 'next', shotNumber: 3 })];
    const chosen = () => result({ jobId: summary.id, isSelected: isChosen });
    shotServer(({ route }) => {
      if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([summary]));
      if (route === `GET /api/v1/ai/jobs/${summary.id}`) return json(jobDetail(summary, [chosen()]));
      if (route.endsWith('/select')) {
        isChosen = true;
        return json(shot({ status: 'SELECTED' }));
      }
      if (route === `GET /api/v1/studio/episodes/${EPISODE_ID}/script`) return json(script());
      if (route === `GET /api/v1/studio/episodes/${EPISODE_ID}/scenes`)
        return json({ items: [sceneSummary()] });
      if (route.startsWith(`GET /api/v1/studio/episodes/${EPISODE_ID}/shots`))
        return json({ items: [shot({ status: 'GENERATED' }), ...others] });
      return undefined;
    });
    const first = renderStudio(<GeneratePage />, { segment: 'ru' });
    await screen.findByTestId('studio-panes');
    const stage = screen.getByRole('region', { name: 'Просмотр' });
    expect(stage).not.toHaveClass('max-md:hidden');
    expect(screen.getByRole('region', { name: 'Съёмка' })).toHaveClass('max-md:hidden');
    fireEvent.click(await within(stage).findByRole('button', { name: 'Выбрать этот дубль' }));
    expect(await within(stage).findByRole('link', { name: 'Дальше: шот 1.3' })).toHaveAttribute(
      'href',
      '/studio/generate?shot=next',
    );
    // Among the takes a button says that they open.
    fireEvent.click(screen.getByRole('tab', { name: /^Дубли/ }));
    expect(stage).toHaveClass('max-md:hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Смотреть дубль' }));
    expect(stage).not.toHaveClass('max-md:hidden');
    first.unmount();

    // The last shot leads to the board.
    others = [];
    renderStudio(<GeneratePage />, { segment: 'ru' });
    expect(await screen.findByRole('link', { name: 'К доске' })).toHaveAttribute(
      'href',
      `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}`,
    );
  });
});
