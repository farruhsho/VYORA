import type { Shot } from '@platform/contracts';
import { HEADERS } from '@platform/contracts/dist/common';
import { screenplayFromText } from '@platform/contracts/dist/script-text';
import { useState } from 'react';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { apiError, json, type Call } from '../../../test/network';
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
import { PHONE } from '@/lib/utils/useMediaQuery';
import { GeneratePage } from './GeneratePage';
import {
  EPISODE_ID,
  ME_ID,
  episode,
  project,
  scene,
  sceneSummary,
  script,
  scriptVersion,
  stubStudio,
} from './testing';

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
      expect(localStorage.getItem(`video-studio.draft.${ME_ID}.${SANDBOX_ID}`)).toContain('A long prompt.'),
    );
    first.unmount();
    renderStudio(<GeneratePage />, { permissions: CREATE });
    expect(((await screen.findByTestId('studio-prompt')) as HTMLTextAreaElement).value).toBe(
      'A long prompt.',
    );
  });

  it('opens the import of a series with the script that was pasted for a clip (ru)', async () => {
    stubStudio(({ route }) => {
      if (route.startsWith('GET /api/v1/studio/projects?'))
        return json(page([project({ id: SANDBOX_ID, title: SANDBOX_TITLE, publishable: false })]));
      if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([falOption()]));
      return undefined;
    });
    renderStudio(<GeneratePage />, { segment: 'ru', permissions: [...CREATE, 'studio.project.edit'] });
    const pasted = 'ИНТ. КУХНЯ — НОЧЬ\n\nВера стоит у окна.\n\nИНТ. КОРИДОР — НОЧЬ\n\nВера открывает дверь.';
    fireEvent.change(await screen.findByTestId('studio-prompt'), { target: { value: pasted } });
    fireEvent.click(await screen.findByTestId('studio-clip-script', {}, { timeout: 5000 }));
    const dialog = within(await screen.findByTestId('import-dialog', {}, { timeout: 5000 }));
    expect(dialog.getByTestId('import-text')).toHaveValue(pasted);
    expect(dialog.getByTestId('import-found')).toHaveTextContent('2 сцены');
    // The text is still in the form, so nothing has to be asked.
    fireEvent.click(await dialog.findByRole('button', { name: 'Отмена' }));
    await waitFor(() => expect(screen.queryByTestId('import-dialog')).toBeNull());
    expect(screen.getByTestId('studio-prompt')).toHaveValue(pasted);
  }, 15_000);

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

  describe('a clip of its own that is being made', () => {
    const old = job({ id: 'old', status: 'SUCCEEDED', taskType: 'VIDEO_GENERATION' });
    const paid = { taskType: 'VIDEO_GENERATION' as const, modelKey: 'fal-ai.happywan@2026-12-07' };
    /** The list of takes, newest first. */
    const world = (takes: { now: ReturnType<typeof job>[] }) =>
      stubStudio(({ route }) => {
        if (route.startsWith('GET /api/v1/studio/projects?'))
          return json(page([project({ id: SANDBOX_ID, title: SANDBOX_TITLE, publishable: false })]));
        if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page(takes.now));
        const one = takes.now.find(({ id }) => route === `GET /api/v1/ai/jobs/${id}`);
        return one
          ? json(jobDetail(one, one.status === 'SUCCEEDED' ? [result({ jobId: one.id })] : []))
          : undefined;
      });
    /** The part of the page. The viewer in it has the same name. */
    const stage = () => screen.getAllByRole('region', { name: 'Просмотр' })[0]!;

    it('is what the page opens on, in the place where it will play (ru)', async () => {
      const running = job({ id: 'new', status: 'RUNNING', ...paid });
      world({ now: [running, old] });
      renderStudio(<GeneratePage />, { segment: 'ru', permissions: CREATE });
      expect(await screen.findByTestId('studio-stage-running')).toHaveTextContent('Дубль 2');
      expect(stage()).not.toHaveClass('max-md:hidden');
      expect(screen.getByRole('region', { name: 'Съёмка' })).toHaveClass('max-md:hidden');
      // No yellow button leads to an older film meanwhile.
      fireEvent.click(screen.getByRole('tab', { name: /^Дубли/ }));
      expect(screen.queryByRole('button', { name: 'Смотреть дубль' })).toBeNull();
    });

    it('is not in the way of the form once it is there', async () => {
      world({ now: [old] });
      renderStudio(<GeneratePage />, { segment: 'ru', permissions: CREATE });
      await screen.findByTestId('studio-stage');
      expect(stage()).toHaveClass('max-md:hidden');
    });

    it('comes back to the form with the Back button of a phone', async () => {
      const wide = window.matchMedia;
      window.matchMedia = ((query: string) => ({
        ...wide(query),
        matches: query === PHONE,
      })) as typeof wide;
      try {
        window.history.pushState({}, '', '/studio/generate');
        world({ now: [job({ id: 'new', status: 'RUNNING', ...paid }), old] });
        renderStudio(<GeneratePage />, { segment: 'ru', permissions: CREATE });
        await screen.findByTestId('studio-stage-running');
        await new Promise((resolve) => setTimeout(resolve, 50));
        act(() => window.history.back());
        await waitFor(() => expect(stage()).toHaveClass('max-md:hidden'));
        expect(screen.getByRole('region', { name: 'Съёмка' })).not.toHaveClass('max-md:hidden');
        expect(window.location.pathname).toBe('/studio/generate');
      } finally {
        window.matchMedia = wide;
      }
    });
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
      if (route === `GET /api/v1/studio/episodes/${EPISODE_ID}/script`) return json(script());
      if (route === `GET /api/v1/studio/projects/${PROJECT_ID}`) return json(project());
      if (route.startsWith(`GET /api/v1/studio/projects/${PROJECT_ID}/episodes`))
        return json(page([episode()]));
      return undefined;
    });
    renderStudio(<GeneratePage />, { segment: 'ru' });
    const context = await screen.findByTestId('generate-context');
    await waitFor(() => expect(context).toHaveTextContent('Ранг: Пепел› Эп. 1'));
    // The number of the shot is the heading, so a long name of the series cannot push it away.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Шот 1\.2$/);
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
      if (route === `GET /api/v1/studio/episodes/${EPISODE_ID}/script`) return json(script());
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

    // The last shot leads to the film, which stands on the board.
    others = [];
    renderStudio(<GeneratePage />, { segment: 'ru' });
    expect(await screen.findByRole('link', { name: 'К фильму' })).toHaveAttribute(
      'href',
      `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}`,
    );
  });

  it('locks a shot while a changed script waits, and leads to where it goes on (ru)', async () => {
    window.history.pushState({}, '', `/studio/generate?shot=${SHOT_ID}`);
    const board = `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}`;
    const content = screenplayFromText('ИНТ. ЗАЛ — НОЧЬ\nДругие слова.', (n) => `Сцена ${n}`);
    let own = script({ draft: { content } as never });
    const failed = job({ status: 'FAILED_NEEDS_REVIEW', shotId: SHOT_ID });
    const { calls } = shotServer(({ route }) => {
      if (route === `GET /api/v1/studio/episodes/${EPISODE_ID}/script`) return json(own);
      return route.startsWith('GET /api/v1/ai/jobs?') ? json(page([failed])) : undefined;
    });
    const isMain = (name: string, href: string) => {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('href', href);
      expect(link).toHaveClass('bg-(--vy-button-primary-bg)', 'min-h-(--vy-button-height-md)');
    };
    const first = renderStudio(<GeneratePage />, { segment: 'ru' });
    expect(await screen.findByText('Сценарий изменён')).toBeInTheDocument();
    isMain('Открыть сценарий', `${board}?script=1`);
    // The words stay on the screen, nothing in the form can be pressed, and there is no button with a price.
    expect((await prompt()).value).toBe('The first text.');
    expect(screen.getByTestId('studio-composer')).toBeDisabled();
    expect(screen.queryByTestId('studio-generate')).not.toBeInTheDocument();
    // A failed take is not paid for again either.
    fireEvent.click(screen.getByRole('tab', { name: /^Дубли/ }));
    expect(await screen.findByTestId('studio-takes')).toHaveTextContent('Дубли шота 1.2');
    expect(await screen.findByTestId('studio-take-card')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Повторить' })).not.toBeInTheDocument();
    expect(calls.some(({ route }) => /\/(generate|retry)$/.test(route))).toBe(false);
    first.unmount();

    // The new words wait for their check.
    own = script({ current: scriptVersion({ version: 2, status: 'IN_REVIEW' }) });
    const second = renderStudio(<GeneratePage />, { segment: 'ru' });
    await screen.findByText('Сценарий изменён');
    isMain('К проверке', board);
    second.unmount();

    // Without a lock the same take can be started once more.
    own = script();
    renderStudio(<GeneratePage />, { segment: 'ru' });
    expect(await screen.findByRole('button', { name: 'Повторить' })).toBeInTheDocument();
    expect(screen.queryByText('Сценарий изменён')).not.toBeInTheDocument();
  });

  it('shows no form with a price before the script is known, and asks for it again (ru)', async () => {
    window.history.pushState({}, '', `/studio/generate?shot=${SHOT_ID}`);
    let isDown = true;
    shotServer(({ route }) =>
      isDown && route === `GET /api/v1/studio/episodes/${EPISODE_ID}/script`
        ? apiError('INTERNAL', 500)
        : undefined,
    );
    renderStudio(<GeneratePage />, { segment: 'ru' });
    const again = await screen.findByRole('button', { name: 'Попробовать ещё раз' });
    expect(screen.queryByTestId('studio-composer')).not.toBeInTheDocument();
    isDown = false;
    fireEvent.click(again);
    expect((await prompt()).value).toBe('The first text.');
  });
});
