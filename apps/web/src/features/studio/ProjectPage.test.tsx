import { HEADERS } from '@platform/contracts/dist/common';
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

    fireEvent.click(screen.getByRole('button', { name: 'Новый эпизод' }));
    expect(await screen.findByText('Эпизод 2 создан')).toBeInTheDocument();
    const create = calls.find(({ route }) => route === `POST ${BASE}/projects/${PROJECT_ID}/episodes`)!;
    expect(create.body).toEqual({ episodes: [{ episodeNumber: 2 }] });
    expect(create.headers.get(HEADERS.idempotencyKey)).toBeTruthy();
    await waitFor(() => expect(screen.getAllByTestId('project-episode')).toHaveLength(2));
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
    expect(within(sheet).getByText('Зафиксированной версии пока нет')).toBeInTheDocument();
    expect(within(sheet).getByTestId('script-approve')).toBeDisabled();

    fireEvent.change(text, {
      target: { value: 'ИНТ. КРЫША — НОЧЬ\nОна подходит к краю.\nЛЕНА: Не иди за мной.' },
    });
    fireEvent.click(within(sheet).getByTestId('script-save'));
    expect(await screen.findByText('Черновик сохранён')).toBeInTheDocument();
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
            ],
          },
        ],
      },
    });

    await waitFor(() => expect(within(sheet).getByTestId('script-freeze')).toBeEnabled());
    fireEvent.click(within(sheet).getByTestId('script-freeze'));
    // Toasts queue one after another; the version line shows the frozen state at once.
    expect(await within(sheet).findByText('Версия 1 · Ждёт утверждения')).toBeInTheDocument();
    const freeze = calls.find(({ route }) => route.endsWith('/script/versions'))!;
    expect(freeze.body).toEqual({ revision: 1766224800000 });
    expect(freeze.headers.get(HEADERS.idempotencyKey)).toBeTruthy();

    await waitFor(() => expect(within(sheet).getByTestId('script-approve')).toBeEnabled());
    fireEvent.click(within(sheet).getByTestId('script-approve'));
    await waitFor(() =>
      expect(calls.some(({ route }) => route === `POST ${BASE}/gate-decisions`)).toBe(true),
    );
    expect(await within(sheet).findByText('Версия 1 · Утверждён')).toBeInTheDocument();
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
    ['the owner', ['platform.settings.edit' as const], '«Сотрудники студии могут одобрять свою работу»'],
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
      expect(
        await within(sheet).findByText('Эту версию писали вы. Утвердить её должен другой человек.'),
      ).toBeInTheDocument();
      const advice = within(sheet).getByTestId('studio-self-approval');
      expect(advice).toHaveTextContent(help);
      const link = within(advice).queryByRole('link');
      expect(link?.getAttribute('href') ?? null).toBe(
        more.length > 0 ? '/admin/settings?tab=general&find=studio.allow_self_approval' : null,
      );
    },
  );
});
