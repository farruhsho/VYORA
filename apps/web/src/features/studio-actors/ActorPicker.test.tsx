import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PROJECT_ID, page, renderStudio } from '@/features/video-studio/testing';
import { apiError, json, stubApi } from '../../../test/network';
import { ActorPicker, type ActorPickerProps } from './ActorPicker';
import type { Actor } from './api';
import { AREN_ID, LENA_ID, actor, reference, uuid } from './testing';

const VERA_ID = uuid(900);
const cast = [
  actor(),
  actor({ id: AREN_ID, name: 'Арен', mainReferences: [reference(3, 'FACE_FRONT')] }),
  actor({ id: VERA_ID, name: 'Вера', mainReferences: [] }),
];

function Harness({ onChange, ...props }: Partial<ActorPickerProps>) {
  const [ids, setIds] = useState<readonly string[]>(props.selected ?? []);
  return (
    <ActorPicker
      projectId={PROJECT_ID}
      {...props}
      selected={ids}
      onChange={(next, actors) => {
        setIds(next);
        onChange?.(next, actors);
      }}
    />
  );
}
const listed = (items: Actor[]) =>
  stubApi(({ route }) =>
    route.startsWith(`GET /api/v1/studio/projects/${PROJECT_ID}/characters`) ? json(page(items)) : undefined,
  );

describe('ActorPicker', () => {
  it('chooses people with a tap, in the order of the taps, and gives their pictures (ru)', async () => {
    listed(cast);
    const onChange = vi.fn();
    renderStudio(<Harness onChange={onChange} />, { segment: 'ru' });
    const group = await screen.findByRole('group', { name: 'Актёры в кадре' });
    const lena = within(group).getByRole('button', { name: 'Лена' });
    const aren = within(group).getByRole('button', { name: 'Арен' });
    expect(lena).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(aren);
    fireEvent.click(lena);
    expect(onChange).toHaveBeenLastCalledWith([AREN_ID, LENA_ID], [cast[1], cast[0]]);
    expect(lena).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(aren);
    expect(onChange).toHaveBeenLastCalledWith([LENA_ID], [cast[0]]);
    expect(aren).toHaveAttribute('aria-pressed', 'false');
    // Without a photo there is nothing to send.
    expect(within(group).getByRole('button', { name: /Вера.*нет фото/ })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Все актёры' })).toHaveAttribute(
      'href',
      `/studio/p/${PROJECT_ID}/actors`,
    );
  });

  it('stops at the limit and says it, and a chosen person can still be taken out', async () => {
    listed(cast);
    renderStudio(<Harness max={1} selected={[LENA_ID, uuid(901)]} />, { segment: 'ru' });
    const aren = await screen.findByRole('button', { name: 'Арен' });
    expect(aren).toBeDisabled();
    expect(screen.getByText('Можно выбрать не больше 1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Лена' }));
    expect(aren).toBeEnabled();
  });

  it('sends to the actors page while the series has none', async () => {
    listed([]);
    renderStudio(<Harness />);
    expect(await screen.findByRole('link', { name: 'Create actors' })).toHaveAttribute(
      'href',
      `/studio/p/${PROJECT_ID}/actors`,
    );
  });

  it('says that the list did not load, with a way to try again', async () => {
    let fails = true;
    stubApi(({ route }) =>
      route.startsWith('GET /api/v1/studio/projects/')
        ? fails
          ? apiError('FORBIDDEN', 403)
          : json(page(cast))
        : undefined,
    );
    renderStudio(<Harness />, { segment: 'ru' });
    const alert = await screen.findByRole('alert');
    fails = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Попробовать ещё раз' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Лена' })).toBeInTheDocument());
  });
});
