import { HEADERS } from '@platform/contracts/dist/common';
import { scenesOfScript, screenplayFromText, withShotsByRule } from '@platform/contracts/dist/script-text';
import type { Script } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json } from '../../../test/network';
import { PROJECT_ID, STUDIO_PERMISSIONS, page, renderStudio } from '@/features/video-studio/testing';
import {
  EPISODE_ID,
  VERSION_ID,
  episode,
  gate,
  project,
  script,
  scriptVersion,
  stubStudio,
} from '@/features/studio-board/testing';
import { ProjectPage } from './ProjectPage';

const BASE = '/api/v1/studio';

describe('ProjectPage', () => {
  it('lists episodes with their script state and creates the next episode (ru)', async () => {
    let episodes = [episode()];
    const calls = stubStudio(({ route }) => {
      if (route === `GET ${BASE}/projects/${PROJECT_ID}`) return json(project());
      if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)) return json(page(episodes));
      if (route === `POST ${BASE}/projects/${PROJECT_ID}/episodes`) {
        episodes = [
          ...episodes,
          episode({ id: '0192f0c1-0000-7000-8000-0000000000e8', episodeNumber: 2, scriptStatus: null }),
        ];
        return json(page(episodes.slice(1)), 201);
      }
      if (/^GET \/api\/v1\/studio\/episodes\/.+\/shots/.test(route)) return json({ items: [] });
      return undefined;
    });
    renderStudio(<ProjectPage projectId={PROJECT_ID} />, { segment: 'ru' });
    expect(await screen.findByRole('heading', { name: 'Ранг: Пепел' })).toBeInTheDocument();
    const first = screen.getByTestId('project-episode');
    expect(first).toHaveTextContent('Эпизод 1');
    expect(first).toHaveTextContent('Сценарий: Утверждён');
    expect(within(first).getByRole('link', { name: 'Открыть доску' })).toHaveAttribute(
      'href',
      `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}`,
    );

    expect(screen.getByTestId('path-actors')).toHaveAttribute('href', `/studio/p/${PROJECT_ID}/actors`);
    expect(screen.getByTestId('path-shoot')).toHaveAttribute(
      'href',
      `/studio/p/${PROJECT_ID}/episodes/${EPISODE_ID}`,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Эпизод из сценария' }));
    expect(await screen.findByRole('dialog', { name: 'Эпизод 2 из сценария' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));

    fireEvent.click(screen.getByRole('button', { name: 'Пустой эпизод' }));
    expect(await screen.findByText('Эпизод 2 создан')).toBeInTheDocument();
    const create = calls.find(({ route }) => route === `POST ${BASE}/projects/${PROJECT_ID}/episodes`)!;
    expect(create.body).toEqual({ episodes: [{ episodeNumber: 2 }] });
    expect(create.headers.get(HEADERS.idempotencyKey)).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTestId('project-episode')).toHaveLength(2));
  });

  it('opens the import of a script from the path of the series (ru)', async () => {
    window.history.pushState({}, '', `/studio/p/${PROJECT_ID}?script=1`);
    stubStudio(({ route }) => {
      if (route === `GET ${BASE}/projects/${PROJECT_ID}`) return json(project());
      if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)) return json(page([]));
      return undefined;
    });
    renderStudio(<ProjectPage projectId={PROJECT_ID} />, { segment: 'ru' });
    expect(await screen.findByRole('dialog', { name: 'Эпизод 1 из сценария' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    window.history.pushState({}, '', '/');
  });

  it('runs the G1 flow: save the draft, freeze the version, approve the script (ru)', async () => {
    const draftEpisode = episode({
      scriptStatus: null,
      scriptVersion: null,
      gates: [gate({ gate: 'G1_SCRIPT' })],
    });
    let current: Script = script({ current: null, approvedVersion: null });
    const calls = stubStudio(({ route, body }) => {
      if (route === `GET ${BASE}/projects/${PROJECT_ID}`) return json(project());
      if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)) return json(page([draftEpisode]));
      if (/^GET \/api\/v1\/studio\/episodes\/.+\/shots/.test(route)) return json({ items: [] });
      if (route === `GET ${BASE}/episodes/${EPISODE_ID}/script`) return json(current);
      if (route === `PUT ${BASE}/episodes/${EPISODE_ID}/script/draft`) {
        const { content } = body as { content: NonNullable<Script['draft']>['content'] };
        current = {
          ...current,
          draft: { content, revision: 1766224800000, updatedBy: null, updatedAt: '2026-12-20T10:00:00.000Z' },
        };
        return json({
          content,
          revision: 1766224800000,
          updatedBy: null,
          updatedAt: '2026-12-20T10:00:00.000Z',
          runtimeEstimateSec: 12,
          checks: [],
        });
      }
      if (route === `POST ${BASE}/episodes/${EPISODE_ID}/script/versions`) {
        const version = scriptVersion({
          status: 'IN_REVIEW',
          gate: gate({ gate: 'G1_SCRIPT', state: 'IN_REVIEW' }),
        });
        current = { ...current, draft: null, current: version };
        return json(version, 201);
      }
      if (route === `POST ${BASE}/gate-decisions`) {
        current = { ...current, approvedVersion: 1, current: scriptVersion() };
        return json({ id: 'decision' }, 201);
      }
      return undefined;
    });
    renderStudio(<ProjectPage projectId={PROJECT_ID} />, {
      segment: 'ru',
      permissions: [...STUDIO_PERMISSIONS, 'studio.gate.decide'],
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Сценарий' }));
    const sheet = await screen.findByTestId('script-sheet');
    const text = await within(sheet).findByTestId('script-text');
    expect(within(sheet).getByText('Ещё не отправлен на проверку')).toBeInTheDocument();
    // One next step at a time.
    const steps = () =>
      ['script-save', 'script-freeze', 'script-approve'].filter((id) => within(sheet).queryByTestId(id));
    expect(steps()).toEqual(['script-save']);

    fireEvent.change(text, {
      target: { value: 'ИНТ. КРЫША — НОЧЬ\nОна подходит к краю.\nЛЕНА: Не иди за мной.' },
    });
    fireEvent.click(within(sheet).getByTestId('script-save'));
    expect(await screen.findByText('Сценарий сохранён')).toBeInTheDocument();
    const save = calls.find(({ route }) => route.endsWith('/script/draft'))!;
    expect(save.body).toEqual({
      revision: 0,
      content: {
        scenes: [
          {
            id: 's1',
            heading: { setting: 'INT', locationId: null, locationName: 'КРЫША', timeOfDay: 'НОЧЬ' },
            blocks: [
              { id: 'b1', type: 'ACTION', text: 'Она подходит к краю.' },
              { id: 'b2', type: 'DIALOGUE', characterId: null, speaker: 'ЛЕНА', text: 'Не иди за мной.' },
              // The shot by rule goes along; the field keeps showing his two lines alone.
              { id: 'b3', type: 'ACTION', text: expect.stringContaining('"Не иди за мной."') },
            ],
            estimatedDurationSec: 5,
          },
        ],
      },
    });

    await waitFor(() => expect(within(sheet).getByTestId('script-freeze')).toBeEnabled());
    expect(text).toHaveValue('ИНТ. КРЫША — НОЧЬ\nОна подходит к краю.\nЛЕНА: Не иди за мной.');
    expect(steps()).toEqual(['script-freeze']);
    fireEvent.click(within(sheet).getByTestId('script-freeze'));
    // Toasts queue one after another; the line above the text shows the state at once.
    expect(await within(sheet).findByText('Сценарий: Ждёт утверждения')).toBeInTheDocument();
    const freeze = calls.find(({ route }) => route.endsWith('/script/versions'))!;
    expect(freeze.body).toEqual({ revision: 1766224800000 });
    expect(freeze.headers.get(HEADERS.idempotencyKey)).toBeTruthy();

    await waitFor(() => expect(within(sheet).getByTestId('script-approve')).toBeEnabled());
    expect(steps()).toEqual(['script-approve']);
    fireEvent.click(within(sheet).getByTestId('script-approve'));
    await waitFor(() =>
      expect(calls.some(({ route }) => route === `POST ${BASE}/gate-decisions`)).toBe(true),
    );
    expect(await within(sheet).findByText('Сценарий: Утверждён')).toBeInTheDocument();
    const decision = calls.find(({ route }) => route === `POST ${BASE}/gate-decisions`)!;
    expect(decision.body).toEqual({
      gate: 'G1_SCRIPT',
      artifactId: VERSION_ID,
      artifactVersion: 1,
      decision: 'APPROVED',
    });
  });

  it.each([
    ['a producer', [], 'Попросите коллегу с правом утверждать.'],
    ['the owner', ['platform.settings.edit' as const], 'Правило изменится для всей студии'],
  ] as const)(
    'explains a refused self-approval to %s, and the notes of the check (ru)',
    async (_who, more, help) => {
      const check = { severity: 'WARNING' as const, sceneId: null, blockId: null };
      const pending = script({
        approvedVersion: null,
        current: scriptVersion({
          status: 'IN_REVIEW',
          gate: gate({ gate: 'G1_SCRIPT', state: 'IN_REVIEW' }),
          checks: [
            {
              ...check,
              id: 'a',
              kind: 'UNKNOWN_CHARACTER',
              message: '"ЛЕНА" speaks but is not a character',
            },
            {
              ...check,
              id: 'b',
              kind: 'RUNTIME',
              message: 'server words',
              params: { runtimeSec: 12, targetSec: 60 },
            },
          ] as never,
        }),
      });
      stubStudio(({ route }) => {
        if (route === `GET ${BASE}/projects/${PROJECT_ID}`) return json(project());
        if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)) return json(page([episode()]));
        if (/^GET \/api\/v1\/studio\/episodes\/.+\/shots/.test(route)) return json({ items: [] });
        if (route === `GET ${BASE}/episodes/${EPISODE_ID}/script`) return json(pending);
        if (route === `POST ${BASE}/gate-decisions`)
          return json({ error: { code: 'SELF_APPROVAL_FORBIDDEN', message: 'x' } }, 403);
        return undefined;
      });
      renderStudio(<ProjectPage projectId={PROJECT_ID} />, {
        segment: 'ru',
        permissions: [...STUDIO_PERMISSIONS, 'studio.gate.decide', ...more],
      });
      fireEvent.click(await screen.findByRole('button', { name: 'Сценарий' }));
      const sheet = await screen.findByTestId('script-sheet');
      expect(await within(sheet).findByTestId('script-text')).toHaveValue(
        'НАТ. КРЫША — НОЧЬ\nОна подходит к краю.',
      );
      expect(sheet).toHaveTextContent('ЛЕНА говорит, но такого персонажа в проекте нет');
      expect(sheet).toHaveTextContent('Сценарий займёт примерно 12 с, а цель проекта — 60 с');
      fireEvent.click(within(sheet).getByTestId('script-approve'));
      expect(await within(sheet).findByText('Этот сценарий писали вы')).toBeInTheDocument();
      const advice = within(sheet).getByTestId('studio-self-approval');
      expect(advice).toHaveTextContent(help);
      expect(within(advice).queryAllByRole('button')).toHaveLength(more.length);
    },
  );

  it('takes the text of a file after a yes, and names a shot without a prompt (ru)', async () => {
    const own = script({
      current: scriptVersion({
        content: screenplayFromText('ИНТ. ЗАЛ\nШОТ 01 · 5 с', (n) => `Сцена ${n}`),
      }),
    });
    stubStudio(({ route }) => {
      if (route === `GET ${BASE}/projects/${PROJECT_ID}`) return json(project());
      if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)) return json(page([episode()]));
      if (/^GET \/api\/v1\/studio\/episodes\/.+\/shots/.test(route)) return json({ items: [] });
      if (route === `GET ${BASE}/episodes/${EPISODE_ID}/script`) return json(own);
      return undefined;
    });
    renderStudio(<ProjectPage projectId={PROJECT_ID} />, { segment: 'ru' });
    fireEvent.click(await screen.findByRole('button', { name: 'Сценарий' }));
    const sheet = await screen.findByTestId('script-sheet');
    expect(await within(sheet).findByTestId('script-remarks')).toHaveTextContent(
      'Шот 01: нет текста для съёмки',
    );
    const choose = (text: string, name: string) =>
      fireEvent.change(within(sheet).getByTestId('script-file'), {
        target: { files: [new File([text], name)] },
      });
    choose('%PDF-1.7', 'a.pdf');
    expect(await within(sheet).findByText(/PDF не подходит/)).toBeInTheDocument();
    choose('ИНТ. КРЫША — НОЧЬ\nОна ждёт.', 'roof.txt');
    const question = await screen.findByRole('dialog', { name: 'Заменить текст сценария?' });
    expect(within(sheet).getByTestId('script-text')).toHaveValue('ИНТ. ЗАЛ\nШОТ 01 · 5 с');
    fireEvent.click(within(question).getByRole('button', { name: 'Заменить' }));
    expect(within(sheet).getByTestId('script-text')).toHaveValue('ИНТ. КРЫША — НОЧЬ\nОна ждёт.');
  });

  it('shows every line once, and a corrected line reaches its shot (ru)', async () => {
    const words = 'ИНТ. ЛИФТ — НОЧЬ\nДверь закрывается.\n\nДЕНИС: Вам какой?';
    const calls = stubStudio(({ route }) => {
      if (route === `GET ${BASE}/projects/${PROJECT_ID}`) return json(project());
      if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)) return json(page([episode()]));
      if (/^GET \/api\/v1\/studio\/episodes\/.+\/shots/.test(route)) return json({ items: [] });
      if (route === `GET ${BASE}/episodes/${EPISODE_ID}/script`)
        return json(
          script({
            current: scriptVersion({
              content: withShotsByRule(screenplayFromText(words, (n) => `Сцена ${n}`)) as never,
            }),
          }),
        );
      if (route.endsWith('/script/draft'))
        return json({ revision: 5, updatedBy: null, updatedAt: null, runtimeEstimateSec: 5, checks: [] });
      return undefined;
    });
    renderStudio(<ProjectPage projectId={PROJECT_ID} />, { segment: 'ru' });
    fireEvent.click(await screen.findByRole('button', { name: 'Сценарий' }));
    const sheet = await screen.findByTestId('script-sheet');
    const text = await within(sheet).findByTestId('script-text');
    expect(text).toHaveValue(words);
    expect(sheet).toHaveTextContent('Сценарий: Утверждён');

    fireEvent.change(text, { target: { value: words.replace('Вам какой?', 'Вам на какой этаж?') } });
    fireEvent.click(within(sheet).getByTestId('script-save'));
    // The approved version is not what stands in the field any more.
    expect(await within(sheet).findByText('Сценарий: Черновик')).toBeInTheDocument();
    const { content } = calls.find(({ route }) => route.endsWith('/script/draft'))!.body as {
      content: Parameters<typeof scenesOfScript>[0];
    };
    const [shot] = scenesOfScript(content)[0]!.shots;
    expect(shot!.prompt).toContain('"Вам на какой этаж?"');
    expect(shot!.description).toContain('ДЕНИС: Вам на какой этаж?');
    expect(JSON.stringify(content)).not.toContain('Вам какой?');
  });

  it('asks before it closes a script that was changed, and keeps the text (ru)', async () => {
    const own = script({
      current: scriptVersion({
        content: screenplayFromText('ИНТ. ЗАЛ\nОна ждёт.', (n) => `Сцена ${n}`),
      }),
    });
    stubStudio(({ route }) => {
      if (route === `GET ${BASE}/projects/${PROJECT_ID}`) return json(project());
      if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`)) return json(page([episode()]));
      if (/^GET \/api\/v1\/studio\/episodes\/.+\/shots/.test(route)) return json({ items: [] });
      if (route === `GET ${BASE}/episodes/${EPISODE_ID}/script`) return json(own);
      return undefined;
    });
    renderStudio(<ProjectPage projectId={PROJECT_ID} />, { segment: 'ru' });
    const pressEscape = () =>
      fireEvent(screen.getByTestId('script-sheet'), new Event('cancel', { cancelable: true }));
    // Nothing was changed: it closes at once.
    fireEvent.click(await screen.findByRole('button', { name: 'Сценарий' }));
    await screen.findByTestId('script-text');
    pressEscape();
    await waitFor(() => expect(screen.queryByTestId('script-sheet')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Сценарий' }));
    const text = await screen.findByTestId('script-text');
    fireEvent.change(text, { target: { value: 'ИНТ. ЗАЛ\nОна ждёт до утра.' } });
    pressEscape();
    const question = await screen.findByRole('dialog', { name: 'Закрыть без сохранения?' });
    fireEvent.click(within(question).getByRole('button', { name: 'Отмена' }));
    expect(screen.getByTestId('script-text')).toHaveValue('ИНТ. ЗАЛ\nОна ждёт до утра.');
    pressEscape();
    fireEvent.click(await screen.findByRole('button', { name: 'Закрыть и не сохранять' }));
    await waitFor(() => expect(screen.queryByTestId('script-sheet')).not.toBeInTheDocument());
  });
});
