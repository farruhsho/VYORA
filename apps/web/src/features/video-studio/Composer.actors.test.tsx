import type { Shot } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Actor } from '@/features/studio-actors/api';
import { AREN_ID, actor, reference, uuid } from '@/features/studio-actors/testing';
import { json, stubApi, type Call } from '../../../test/network';
import { Composer } from './Composer';
import { sessionDraft } from './draft';
import {
  PICTURE_ID,
  PROJECT_ID,
  SHOT_ID,
  falOption,
  modelOptions,
  openMore,
  option,
  page,
  paidEstimate,
  picture,
  renderStudio,
  shot,
  uploadAnswer,
} from './testing';

const SAME =
  'Same people as in the images: identical faces, hairstyles and costumes from the first moment to the last.';
const LENA = `Image 1 is Лена, face. Image 2 is Лена, full body and costume. ${SAME}`;
const aren = actor({
  id: AREN_ID,
  name: 'Арен',
  mainReferences: [reference(3, 'FACE_FRONT'), reference(4, 'FULL_BODY')],
});
const sandbox = { kind: 'sandbox' as const, projectId: PROJECT_ID };
const generate = () => screen.getByTestId('studio-generate');
const row = () => screen.getByTestId('studio-actors');
const face = async (name: string) =>
  within(await screen.findByTestId('studio-actors')).findByRole('button', { name });
const words = () => (screen.getByTestId('studio-prompt') as HTMLTextAreaElement).value;
const write = (text: string) =>
  fireEvent.change(screen.getByTestId('studio-prompt'), { target: { value: text } });

interface Sent {
  prompt: string;
  references: { assetId: string; kind: string }[];
}
const priced = (calls: Call[]): Sent | undefined =>
  calls
    .filter(({ route }) => route === 'POST /api/v1/ai/estimates')
    .map(({ body }) => (body as { items: { input: Sent }[] }).items[0]!.input)
    .at(-1);
const saved = (calls: Call[]) =>
  calls.filter(({ route }) => route === `PUT /api/v1/studio/shots/${SHOT_ID}/prompt`);

function api({
  actors = [actor(), aren],
  models = [option(), falOption()],
  extra = () => undefined,
}: {
  actors?: Actor[];
  models?: ReturnType<typeof option>[];
  extra?: (call: Call) => Response | undefined;
} = {}) {
  return stubApi((call) => {
    const { route } = call;
    const own = extra(call);
    if (own) return own;
    if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions(models));
    if (route.startsWith(`GET /api/v1/studio/projects/${PROJECT_ID}/characters`)) return json(page(actors));
    if (route === 'POST /api/v1/ai/estimates') return json(paidEstimate());
    if (route === `PUT /api/v1/studio/shots/${SHOT_ID}/prompt`) return json(shot());
    if (route === `GET /api/v1/media/assets/${PICTURE_ID}`) return json(picture('READY'));
    return uploadAnswer(route);
  });
}

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  URL.createObjectURL = vi.fn(() => 'blob:girl');
  URL.revokeObjectURL = vi.fn();
});

describe('the actors of a take', () => {
  it('go along with their photos and lines, and the text field stays clean (ru)', async () => {
    const calls = api();
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    fireEvent.click(await face('Лена'));
    expect(await face('Лена')).toHaveAttribute('aria-pressed', 'true');
    write('She turns to the window.');
    await waitFor(
      () =>
        expect(priced(calls)).toMatchObject({
          prompt: `${LENA}\n\nShe turns to the window.`,
          references: [
            { assetId: uuid(8001), kind: 'FACE_FRONT' },
            { assetId: uuid(8002), kind: 'FULL_BODY' },
          ],
        }),
      { timeout: 3000 },
    );
    expect(words()).toBe('She turns to the window.');
    expect(generate()).toBeEnabled();

    // What is added can be read, with the numbers that the lines use.
    openMore();
    const sent = screen.getByTestId('studio-actors-sent');
    expect(within(sent).getAllByRole('listitem')).toHaveLength(2);
    expect(sent).toHaveTextContent('Image 2 · Лена');
    expect(screen.getByTestId('studio-sent')).toHaveTextContent(`${LENA} She turns to the window.`);

    fireEvent.click(await face('Лена'));
    await waitFor(() => expect(priced(calls)?.references).toEqual([]), { timeout: 3000 });
    expect(priced(calls)?.prompt).toBe('She turns to the window.');
    expect(screen.queryByTestId('studio-actors-sent')).toBeNull();
  });

  it('of a series are not in a clip of its own, and that is said (ru)', async () => {
    api({ actors: [] });
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    expect(
      await screen.findByText('Здесь только актёры отдельных клипов. Героев сериала снимайте в его шотах.'),
    ).toBeInTheDocument();
  });

  it('who were deleted from the series are named, so nobody pays for a take without the hero (ru)', async () => {
    api({ actors: [aren] });
    const own: Shot = shot({
      prompt: `${LENA}\n\nShe turns.`,
      references: [
        { kind: 'FACE_FRONT', sortOrder: 0, asset: { ...picture('READY'), id: uuid(8001) } },
        { kind: 'FULL_BODY', sortOrder: 1, asset: { ...picture('READY'), id: uuid(8002) } },
      ] as never,
    });
    renderStudio(<Composer context={{ kind: 'shot', projectId: PROJECT_ID, shot: own }} />, {
      segment: 'ru',
    });
    expect(await screen.findByTestId('studio-actors-gone')).toHaveTextContent(
      'Больше нет в сериале: Лена. Выберите, кто снимается.',
    );
    fireEvent.click(await face('Арен'));
    await waitFor(() => expect(screen.queryByTestId('studio-actors-gone')).toBeNull());
  });

  it('are chosen at the start when the script names them, and the price says who plays (ru)', async () => {
    const calls = api({
      extra: ({ route }) =>
        route === `POST /api/v1/studio/shots/${SHOT_ID}/generate`
          ? json({ outcome: 'ESTIMATE', estimate: paidEstimate() })
          : undefined,
    });
    const open = (own: Shot) =>
      renderStudio(<Composer context={{ kind: 'shot', projectId: PROJECT_ID, shot: own }} />, {
        segment: 'ru',
      });
    const row = async (text: string) => {
      await waitFor(() => expect(generate()).toBeEnabled(), { timeout: 3000 });
      fireEvent.click(generate());
      expect(await screen.findByRole('dialog')).toHaveTextContent(text);
    };
    const named = shot({ prompt: 'She turns.', description: '01 · Окно\nЛена стоит у окна.' });
    const first = open(named);
    await waitFor(async () => expect(await face('Лена')).toHaveAttribute('aria-pressed', 'true'));
    expect(await face('Арен')).toHaveAttribute('aria-pressed', 'false');
    // Opening a shot changes nothing on the server.
    first.unmount();
    expect(saved(calls)).toHaveLength(0);

    const second = open(named);
    await waitFor(async () => expect(await face('Лена')).toHaveAttribute('aria-pressed', 'true'));
    await row('АктёрыЛена');
    expect((saved(calls).at(-1)!.body as Sent).prompt).toContain('Image 1 is Лена, face.');
    second.unmount();

    // Nobody is named: the question about the money says it.
    const third = open(shot({ prompt: 'Rain.', description: 'Дождь.' }));
    await face('Лена');
    await row('Актёрыникто не выбран');
    third.unmount();

    // Once there is a take, the choice belongs to the person.
    open({ ...named, status: 'GENERATED' });
    await waitFor(() => expect(generate()).toBeEnabled(), { timeout: 3000 });
    expect(await face('Лена')).toHaveAttribute('aria-pressed', 'false');
  });

  it('and a video that starts with a photo exclude each other, and the photo is not lost (ru)', async () => {
    const calls = api();
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    await face('Лена');
    write('She turns.');
    fireEvent.change(screen.getByTestId('studio-frame-first').querySelector('input[type="file"]')!, {
      target: { files: [new File(['x'], 'girl.png', { type: 'image/png' })] },
    });
    await waitFor(
      () => expect(priced(calls)?.references).toEqual([{ assetId: PICTURE_ID, kind: 'FIRST_FRAME' }]),
      {
        timeout: 3000,
      },
    );

    fireEvent.click(await face('Лена'));
    expect(within(row()).getByRole('status')).toHaveTextContent('Видео начнётся не с вашего фото');
    await waitFor(
      () =>
        expect(priced(calls)?.references).toEqual([
          { assetId: PICTURE_ID, kind: 'STYLE' },
          { assetId: uuid(8001), kind: 'FACE_FRONT' },
          { assetId: uuid(8002), kind: 'FULL_BODY' },
        ]),
      { timeout: 3000 },
    );
    expect(priced(calls)?.prompt).toContain('Image 2 is Лена, face. Image 3 is Лена, full body and costume.');

    openMore();
    expect(screen.getByText('Начать видео с фото и выбрать актёров сразу нельзя.')).toBeInTheDocument();
    fireEvent.click(await face('Лена'));
    // Nobody plays any more: the photo starts the video again.
    await waitFor(
      () => expect(priced(calls)?.references).toEqual([{ assetId: PICTURE_ID, kind: 'FIRST_FRAME' }]),
      {
        timeout: 3000,
      },
    );

    fireEvent.click(await face('Лена'));
    fireEvent.click(screen.getByRole('radio', { name: 'Начать видео с него' }));
    expect(await face('Лена')).toHaveAttribute('aria-pressed', 'false');
  });

  it('never exceed the pictures of one take (ru)', async () => {
    const pictures = Array.from({ length: 29 }, (_, n) => ({
      id: uuid(100 + n),
      kind: 'STYLE',
      asset: { ...picture('READY'), id: uuid(100 + n) },
    })) as unknown as Shot['references'];
    api();
    renderStudio(
      <Composer
        context={{
          kind: 'shot',
          projectId: PROJECT_ID,
          shot: shot({ prompt: 'She turns.', references: pictures }),
        }}
      />,
      { segment: 'ru' },
    );
    fireEvent.click(await face('Лена'));
    expect(screen.getByTestId('studio-actors-left-out')).toHaveTextContent('Не поместились фото: Лена.');
    expect(await face('Арен')).toBeDisabled();
  });

  it('are saved with the shot, start only after the price, and are found again (ru)', async () => {
    const calls = api({
      extra: ({ route }) =>
        route === `POST /api/v1/studio/shots/${SHOT_ID}/generate`
          ? json({ outcome: 'ESTIMATE', estimate: paidEstimate() })
          : undefined,
    });
    const own = shot({ prompt: 'She turns.' });
    const { unmount } = renderStudio(
      <Composer context={{ kind: 'shot', projectId: PROJECT_ID, shot: own }} />,
      {
        segment: 'ru',
      },
    );
    fireEvent.click(await face('Арен'));
    fireEvent.click(await face('Лена'));
    await waitFor(() => expect(generate()).toBeEnabled(), { timeout: 3000 });
    fireEvent.click(generate());
    // The question about the money comes before anything starts.
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(calls.filter(({ route }) => route.endsWith('/generate'))).toHaveLength(1);
    const body = saved(calls).at(-1)!.body as Sent;
    expect(body.prompt).toMatch(/^Image 1 is Арен, face\. .+ Image 4 is Лена, full body and costume\. /);
    expect(body.prompt).toMatch(/\n\nShe turns\.$/);
    expect(body.references.map(({ assetId }) => assetId)).toEqual([8003, 8004, 8001, 8002].map(uuid));
    unmount();

    // The server keeps the text and the pictures of the shot, and the form reads the people out of them.
    const references = body.references.map(({ assetId, kind }) => ({
      id: assetId,
      kind,
      asset: { ...picture('READY'), id: assetId },
    })) as unknown as Shot['references'];
    const before = saved(calls).length;
    const again = renderStudio(
      <Composer
        context={{
          kind: 'shot',
          projectId: PROJECT_ID,
          shot: { ...own, prompt: body.prompt, references, settings: (body as unknown as Shot).settings },
        }}
      />,
      { segment: 'ru' },
    );
    expect(await face('Арен')).toHaveAttribute('aria-pressed', 'true');
    expect(await face('Лена')).toHaveAttribute('aria-pressed', 'true');
    expect(words()).toBe('She turns.');
    expect(screen.queryByTestId('studio-pictures')).toBeNull();
    again.unmount();
    // Opening it changed nothing.
    expect(saved(calls)).toHaveLength(before);
  });

  it('are kept when the page is left through a link, before the next autosave', async () => {
    const calls = api();
    const { unmount } = renderStudio(
      <Composer context={{ kind: 'shot', projectId: PROJECT_ID, shot: shot({ prompt: 'She turns.' }) }} />,
    );
    fireEvent.click(await face('Лена'));
    unmount();
    await waitFor(() => expect(saved(calls)).toHaveLength(1));
    expect((saved(calls)[0]!.body as Sent).prompt).toBe(`${LENA}\n\nShe turns.`);
  });

  it('come back with the draft of the sandbox, without a signed link', async () => {
    api();
    const first = renderStudio(<Composer context={sandbox} draft={sessionDraft('person-1', PROJECT_ID)} />);
    fireEvent.click(await face('Лена'));
    await waitFor(() => expect(Object.values({ ...sessionStorage }).join()).toContain(uuid(8001)));
    expect(Object.values({ ...sessionStorage }).join()).not.toContain('https://');
    first.unmount();
    renderStudio(<Composer context={sandbox} draft={sessionDraft('person-1', PROJECT_ID)} />);
    expect(await face('Лена')).toHaveAttribute('aria-pressed', 'true');
  });

  it('are for HappyWan: the free model says so in one line (ru)', async () => {
    api({ models: [option()] });
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    expect(await screen.findByText('Актёров снимает только HappyWan.')).toBeInTheDocument();
    expect(within(row()).queryByRole('button')).toBeNull();
  });

  it('a series without actors offers to create the first one (ru)', async () => {
    api({ actors: [] });
    renderStudio(<Composer context={sandbox} />, { segment: 'ru' });
    expect(await within(await screen.findByTestId('studio-actors')).findByRole('link')).toHaveAttribute(
      'href',
      `/studio/p/${PROJECT_ID}/actors`,
    );
  });
});

describe('the length of a shot', () => {
  const open = (change: Partial<Shot>) =>
    renderStudio(<Composer context={{ kind: 'shot', projectId: PROJECT_ID, shot: shot(change) }} />, {
      segment: 'ru',
    });

  it('starts as the script planned it, until HappyWan has its own (ru)', async () => {
    api();
    const planned = open({ prompt: 'She turns.', durationMs: 10_000 });
    await face('Лена');
    expect(screen.getByRole('radio', { name: '10 с' })).toBeChecked();
    planned.unmount();
    // Added by hand: nobody planned these 2.5 s.
    const added = open({ prompt: 'She turns.', durationMs: 2500 });
    await face('Лена');
    expect(screen.getByRole('radio', { name: '5 с' })).toBeChecked();
    added.unmount();
    open({
      prompt: 'She turns.',
      durationMs: 10_000,
      settings: { aspectRatio: '9:16', resolution: '480p', durationSec: 3, fps: 24, nativeAudio: true },
    });
    await face('Лена');
    expect(screen.getByRole('radio', { name: '3 с' })).toBeChecked();
  });
});
