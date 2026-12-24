import type { RenderJob, Script } from '@platform/contracts';
import { screenplayFromText } from '@platform/contracts/dist/script-text';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { json, type Call } from '../../../test/network';
import {
  PROJECT_ID,
  STUDIO_PERMISSIONS,
  falOption,
  job,
  modelOptions,
  page,
  renderStudio,
  shot,
} from '@/features/video-studio/testing';
import {
  EPISODE_ID,
  ME_ID,
  episode,
  filmJob,
  project,
  sceneSummary,
  script,
  stubStudio,
} from '@/features/studio-board/testing';
import { StudioHome } from './StudioHome';

const PERMISSIONS = [...STUDIO_PERMISSIONS, 'studio.project.create' as const];
const taken = { result: {}, takeNo: 1 } as never;

function world(own: (call: Call) => Response | undefined = () => undefined, projects = [project()]) {
  return stubStudio((call) => {
    const answer = own(call);
    if (answer) return answer;
    const { route } = call;
    if (route.startsWith(`GET /api/v1/studio/projects/${PROJECT_ID}/episodes`))
      return json(page([episode({ episodeNumber: 1 })]));
    if (route.startsWith('GET /api/v1/studio/projects')) return json(page(projects));
    if (route.startsWith(`GET /api/v1/studio/episodes/${EPISODE_ID}/scenes`))
      return json({ items: [sceneSummary()] });
    if (route.startsWith(`GET /api/v1/studio/episodes/${EPISODE_ID}/shots`))
      return json({ items: [shot({ id: 'a', selectedTake: taken }), shot({ id: 'b' }), shot({ id: 'c' })] });
    return undefined;
  });
}
afterEach(() => window.history.pushState({}, '', '/'));

describe('StudioHome', () => {
  it('starts with two cards, and every series with its progress and one button (ru)', async () => {
    const calls = world();
    renderStudio(<StudioHome />, { segment: 'ru', permissions: PERMISSIONS });
    expect(screen.getByRole('heading', { level: 1, name: 'Мои сериалы' })).toBeInTheDocument();
    expect(screen.getByTestId('home-clip')).toHaveAttribute('href', '/studio/generate');
    const card = await screen.findByTestId('home-project');
    expect(within(card).getByRole('heading', { name: 'Ранг: Пепел' })).toBeInTheDocument();
    expect(await within(card).findByText('Снято 1 из 3')).toBeInTheDocument();
    // The film is asked for only at the end of the way.
    expect(calls.some(({ route }) => route.includes('/renders?'))).toBe(false);
    expect(within(card).getByRole('link', { name: 'Продолжить: Ранг: Пепел' })).toHaveAttribute(
      'href',
      `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}`,
    );
    expect(screen.queryByText(/подключите HappyWan/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByTestId('home-from-script'));
    expect(await screen.findByTestId('import-dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Пустой проект без сценария' }));
    expect(await screen.findByTestId('projects-new-dialog')).toBeInTheDocument();
  });

  it.each([
    ['RUNNING', 'Клип снимается', 'Смотреть', 'takes'],
    ['SUCCEEDED', 'Клип готов', 'Смотреть', 'takes'],
    ['FAILED_NEEDS_REVIEW', 'Клип не получился', 'Почему', 'list'],
    ['UNKNOWN_NEEDS_RECONCILE', 'Неизвестно, готов ли клип', 'Почему', 'list'],
  ] as const)('says what became of the last clip: %s (ru)', async (status, state, press, show) => {
    const sandbox = project({ id: 'box', title: `sandbox-${ME_ID}`, publishable: false });
    const cancelled = job({ id: 'c', status: 'CANCELLED', taskType: 'VIDEO_GENERATION' });
    const last = job({ id: 'l', status, taskType: 'VIDEO_GENERATION' });
    world(({ route }) => {
      if (route.startsWith('GET /api/v1/studio/projects?') && route.includes('q=sandbox'))
        return json(page([sandbox]));
      if (route.startsWith('GET /api/v1/ai/jobs?'))
        return json(page(route.includes('box') ? [cancelled, last] : []));
      return undefined;
    });
    renderStudio(<StudioHome />, { segment: 'ru', permissions: PERMISSIONS });
    const line = await screen.findByTestId('home-last-clip');
    expect(line).toHaveTextContent(`${state}${press}`);
    expect(line).toHaveAttribute('href', `/studio/generate?show=${show}`);
  });

  it('has no line about a clip before the first one, and creates nothing by looking (ru)', async () => {
    const calls = world();
    renderStudio(<StudioHome />, { segment: 'ru', permissions: PERMISSIONS });
    await screen.findByTestId('home-project');
    await waitFor(() => expect(calls.some(({ route }) => route.includes('q=sandbox'))).toBe(true));
    expect(screen.queryByTestId('home-last-clip')).toBeNull();
    expect(calls.some(({ route }) => route.startsWith('POST'))).toBe(false);
  });

  it('continues with the episode that is not published yet, or on the page of the series (ru)', async () => {
    const other = '0192f0c1-0000-7000-8000-0000000000b7';
    world(
      ({ route }) => {
        if (route.startsWith(`GET /api/v1/studio/projects/${PROJECT_ID}/episodes`))
          return json(
            page([
              episode({ id: 'e1', episodeNumber: 1 }),
              episode({ episodeNumber: 2 }),
              episode({ id: 'e3', episodeNumber: 3 }),
            ]),
          );
        if (route.startsWith(`GET /api/v1/studio/projects/${other}/episodes`)) return json(page([]));
        return undefined;
      },
      [project({ currentEpisodeNumber: 2 }), project({ id: other, title: 'Пустой' })],
    );
    renderStudio(<StudioHome />, { segment: 'ru', permissions: PERMISSIONS });
    const [first, second] = await screen.findAllByTestId('home-project');
    expect(await within(first!).findByText('Серия 2: снято 1 из 3')).toBeInTheDocument();
    expect(within(first!).getByRole('link', { name: /Продолжить/ })).toHaveAttribute(
      'href',
      `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}`,
    );
    expect(await within(second!).findByText('Нужен сценарий')).toBeInTheDocument();
    expect(within(second!).getByRole('link', { name: /Продолжить/ })).toHaveAttribute(
      'href',
      `/studio/p/${other}`,
    );
  });

  describe('once every shot has a take', () => {
    const film = (job: RenderJob | null, own: Script = script()) =>
      world(({ route }) => {
        if (route.startsWith(`GET /api/v1/studio/episodes/${EPISODE_ID}/shots`))
          return json({
            items: [shot({ id: 'a', selectedTake: taken }), shot({ id: 'b', status: 'GENERATED' })],
          });
        if (route === `GET /api/v1/studio/episodes/${EPISODE_ID}/script`) return json(own);
        if (route.startsWith('GET /api/v1/studio/renders?')) return json(page(job ? [job] : []));
        return undefined;
      });
    const board = `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}`;

    it.each([
      ['nothing is joined yet', null, 'К фильму', board],
      ['it is being joined', filmJob({ status: 'RUNNING', outputs: [] }), 'К фильму', board],
      ['it is ready', filmJob(), 'Смотреть фильм', `${board}?film=1`],
      ['other takes were chosen', filmJob({}, { isOutdated: true }), 'К фильму', board],
      ['it failed', filmJob({ status: 'FAILED', outputs: [] }), 'К фильму', board],
    ])('leads to the film, which the board makes: %s (ru)', async (_, job, label, href) => {
      film(job);
      renderStudio(<StudioHome />, { segment: 'ru', permissions: PERMISSIONS });
      const link = await screen.findByRole('link', { name: `${label}: Ранг: Пепел` });
      expect(link).toHaveAttribute('href', href);
      expect(screen.queryByRole('link', { name: /Продолжить/ })).not.toBeInTheDocument();
    });

    it('goes on with the script while a changed one waits (ru)', async () => {
      const content = screenplayFromText('ИНТ. ЗАЛ — НОЧЬ\nДругие слова.', (n) => `Сцена ${n}`);
      const calls = film(filmJob(), script({ draft: { content } as never }));
      renderStudio(<StudioHome />, { segment: 'ru', permissions: PERMISSIONS });
      await waitFor(() => expect(calls.some(({ route }) => route.includes('/renders?'))).toBe(true));
      expect(await screen.findByRole('link', { name: 'Продолжить: Ранг: Пепел' })).toHaveAttribute(
        'href',
        board,
      );
    });

    it('offers nothing to join to somebody who only reads (ru)', async () => {
      const calls = film(null);
      renderStudio(<StudioHome />, { segment: 'ru', permissions: ['studio.project.read'] });
      await waitFor(() => expect(calls.some(({ route }) => route.includes('/renders?'))).toBe(true));
      expect(await screen.findByRole('link', { name: 'Продолжить: Ранг: Пепел' })).toBeInTheDocument();
    });
  });

  it.each([
    [
      'who may enter the key',
      ['platform.integration.manage' as const],
      'Чтобы снимать, подключите HappyWan',
      true,
    ],
    ['who may not', [], 'Чтобы снимать, попросите владельца подключить HappyWan', false],
  ] as const)('says that a seller is missing to a person %s (ru)', async (_who, more, text, hasLink) => {
    world(({ route }) =>
      route.startsWith('GET /api/v1/ai/models')
        ? json(modelOptions([falOption({ eligible: false, exclusionReasons: ['PROVIDER_NOT_CONFIGURED'] })]))
        : undefined,
    );
    renderStudio(<StudioHome />, { segment: 'ru', permissions: [...PERMISSIONS, ...more] });
    expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Подключить' })?.getAttribute('href') ?? null).toBe(
      hasLink ? '/admin/settings?tab=integrations' : null,
    );
  });

  it('keeps the table behind «Таблицей» (ru)', async () => {
    window.history.pushState({}, '', '/studio?view=table');
    world();
    renderStudio(<StudioHome />, { segment: 'ru', permissions: PERMISSIONS });
    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Карточками' })).toBeInTheDocument();
    expect(screen.getByTestId('projects-new')).toBeInTheDocument();
  });

  it('offers only what a person may do (ru)', async () => {
    world(undefined, []);
    renderStudio(<StudioHome />, { segment: 'ru', permissions: ['studio.project.read'] });
    expect(await screen.findByText('Здесь появятся ваши сериалы')).toBeInTheDocument();
    expect(screen.queryByTestId('home-from-script')).not.toBeInTheDocument();
    expect(screen.queryByTestId('home-clip')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('home-table')).toBeInTheDocument());
  });
});
