import { HEADERS } from '@platform/contracts/dist/common';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { json } from '../../../test/network';
import { PROJECT_ID, STUDIO_PERMISSIONS, page, renderStudio } from '@/features/video-studio/testing';
import { episode, project, stubStudio } from '@/features/studio-board/testing';
import { ProjectList } from './ProjectList';

describe('ProjectList', () => {
  it('shows the episodes of each project and creates a new project (ru)', async () => {
    const calls = stubStudio(({ route }) => {
      if (route.startsWith('GET /api/v1/studio/projects?') || route === 'GET /api/v1/studio/projects')
        return json(page([project()]));
      if (route.startsWith(`GET /api/v1/studio/projects/${PROJECT_ID}/episodes`))
        return json(page([episode(), episode({ id: 'e2', episodeNumber: 2, scriptStatus: 'DRAFT' })]));
      if (route === 'POST /api/v1/studio/projects') return json(project({ title: 'Новый сериал' }), 201);
      return undefined;
    });
    renderStudio(<ProjectList />, {
      segment: 'ru',
      permissions: [...STUDIO_PERMISSIONS, 'studio.project.create'],
    });
    const table = await screen.findByRole('table');
    expect(await within(table).findByText('2 эпизода · со сценарием: 1')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('projects-new'));
    const dialog = await screen.findByTestId('projects-new-dialog');
    fireEvent.change(within(dialog).getAllByRole('textbox')[0]!, { target: { value: 'Новый сериал' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Новый проект' }));
    await waitFor(() =>
      expect(calls.some(({ route }) => route === 'POST /api/v1/studio/projects')).toBe(true),
    );
    const create = calls.find(({ route }) => route === 'POST /api/v1/studio/projects')!;
    expect(create.body).toEqual({ title: 'Новый сериал', originalLanguageCode: 'ru' });
    expect(create.headers.get(HEADERS.idempotencyKey)).toBeTruthy();
    expect(await screen.findByText('Проект создан')).toBeInTheDocument();
  });

  it('refuses the reserved sandbox prefix as a title', async () => {
    stubStudio(({ route }) => (route.startsWith('GET /api/v1/studio/projects') ? json(page([])) : undefined));
    renderStudio(<ProjectList />, { permissions: [...STUDIO_PERMISSIONS, 'studio.project.create'] });
    fireEvent.click(await screen.findByTestId('projects-new'));
    const dialog = await screen.findByTestId('projects-new-dialog');
    fireEvent.change(within(dialog).getAllByRole('textbox')[0]!, { target: { value: 'sandbox-test' } });
    expect(within(dialog).getByRole('button', { name: 'New project' })).toBeDisabled();
  });
});
