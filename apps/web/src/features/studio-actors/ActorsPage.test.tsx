import type { CharacterReference } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EPISODE_ID, episode, project } from '@/features/studio-board/testing';
import {
  KLEIN_ID,
  PICTURE_ID,
  PROJECT_ID,
  job,
  jobDetail,
  modelOptions,
  option,
  page,
  picture,
  renderStudio,
  result,
  uploadAnswer,
} from '@/features/video-studio/testing';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { ActorsPage } from './ActorsPage';
import type { Actor } from './api';
import { AREN_ID, LENA_ID, actor, fullActor, reference, uuid } from './testing';

const BASE = '/api/v1/studio';
const LIST = `${BASE}/projects/${PROJECT_ID}/characters`;
const LOOK = '28 лет, тонкое лицо, длинные тёмные волосы';

interface Server {
  actors: Actor[];
  references: CharacterReference[];
  episodes?: ReturnType<typeof episode>[];
  /** Answers before the ordinary ones: refusals of one test. */
  special?: (call: Call) => Response | undefined;
}

function api(server: Server) {
  return stubApi((call) => {
    const special = server.special?.(call);
    if (special) return special;
    const { route } = call;
    if (route === `GET ${BASE}/projects/${PROJECT_ID}`) return json(project());
    if (route.startsWith(`GET ${BASE}/projects/${PROJECT_ID}/episodes`))
      return json(page(server.episodes ?? []));
    if (route.startsWith(`GET ${LIST}`)) return json(page(server.actors));
    if (route === `POST ${LIST}`) {
      server.actors = [...server.actors, actor({ ...(call.body as object), mainReferences: [] })];
      return json(fullActor(server.actors.at(-1)), 201);
    }
    if (route.startsWith(`GET ${BASE}/characters/${LENA_ID}/references`))
      return json(page(server.references));
    if (route === `POST ${BASE}/characters/${LENA_ID}/references`) {
      const { assetId, kind } = call.body as { assetId: string; kind: CharacterReference['kind'] };
      const added = reference(50 + server.references.length, kind);
      server.references = [...server.references, { ...added, asset: { ...added.asset, id: assetId } }];
      return json(server.references.at(-1), 201);
    }
    if (route.startsWith(`PATCH ${BASE}/characters/`)) return json(fullActor());
    if (route.startsWith(`PATCH ${BASE}/character-references/`)) return json(server.references[0]);
    if (route.startsWith('DELETE ')) return json(null, 204);
    if (route === `GET /api/v1/media/assets/${PICTURE_ID}`) return json(picture('READY'));
    return uploadAnswer(route);
  });
}
const writes = (calls: Call[]) =>
  calls.filter(({ route }) => !route.startsWith('GET ') && !route.includes('/media/'));
const show = (permissions?: Parameters<typeof renderStudio>[1]) =>
  renderStudio(<ActorsPage projectId={PROJECT_ID} />, { segment: 'ru', ...permissions });
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const choosePhoto = (group: string) =>
  fireEvent.change(screen.getByTestId(group).querySelector('input[type="file"]')!, {
    target: { files: [new File(['girl'], 'girl.png', { type: 'image/png' })] },
  });

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => 'blob:girl');
  URL.revokeObjectURL = vi.fn();
});

describe('ActorsPage', () => {
  it('starts with one step: a name, a look and photos (ru)', async () => {
    const server: Server = { actors: [], references: [] };
    const calls = api(server);
    show();
    expect(await screen.findByText('Актёров пока нет')).toBeInTheDocument();
    // One button does it, not two.
    fireEvent.click(screen.getByRole('button', { name: 'Новый актёр' }));
    const dialog = screen.getByTestId('actor-dialog');
    type('Имя', ' Лена ');
    type('Какой он или она', LOOK);
    choosePhoto('actor-face');
    const face = screen.getByTestId('actor-face');
    // A photo in the check would be lost, so saving waits for it.
    expect(within(dialog).getByRole('button', { name: 'Создать' })).toBeDisabled();
    expect(within(face).getByTestId('studio-picture-checking')).toBeInTheDocument();
    expect(
      await within(face).findByRole('img', { name: 'Лицо: фото 1' }, { timeout: 3000 }),
    ).toBeInTheDocument();
    expect(writes(calls)).toEqual([]);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Создать' }));
    expect(await screen.findByText('Готово: Лена')).toBeInTheDocument();
    expect(writes(calls).map(({ route, body }) => [route, body])).toEqual([
      [`POST ${LIST}`, { name: 'Лена', description: LOOK, ageYears: 28, role: 'LEAD' }],
      [
        `POST ${BASE}/characters/${LENA_ID}/references`,
        { assetId: PICTURE_ID, kind: 'FACE_FRONT', isPrimary: true },
      ],
    ]);
    await waitFor(() => expect(screen.queryByTestId('actor-dialog')).toBeNull());
    expect(await screen.findByTestId('actors-list')).toHaveTextContent('Лена');
  });

  it('leads on to the script and to the shooting once somebody plays (ru)', async () => {
    const PAGE = `/studio/p/${PROJECT_ID}`;
    const open = (episodes: ReturnType<typeof episode>[]) => {
      api({ actors: [actor()], references: [], episodes });
      return show();
    };
    const first = open([]);
    expect(await screen.findByRole('link', { name: 'К сценарию' })).toHaveAttribute(
      'href',
      `${PAGE}?script=1`,
    );
    // One main button: another actor is the second thought.
    expect(screen.getByTestId('actors-new')).not.toHaveClass('bg-(--vy-button-primary-bg)');
    first.unmount();
    open([episode()]);
    expect(await screen.findByRole('link', { name: 'К съёмке' })).toHaveAttribute(
      'href',
      `${PAGE}/episodes/${EPISODE_ID}`,
    );
  });

  it('asks for an adult age before anything is sent, and repeats a refusal of the server in plain words', async () => {
    const server: Server = { actors: [], references: [] };
    const calls = api(server);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Новый актёр' }));
    const save = () => fireEvent.click(screen.getByRole('button', { name: 'Создать' }));
    save();
    expect(screen.getByText('Напишите имя')).toBeInTheDocument();
    type('Имя', 'Лена');
    type('Какой он или она', 'Длинные тёмные волосы');
    save();
    expect(screen.getByText('Напишите возраст, например: 28 лет')).toBeInTheDocument();
    type('Какой он или она', '19 лет, длинные волосы');
    save();
    expect(screen.getByText('Возраст — от 25 лет')).toBeInTheDocument();
    expect(writes(calls)).toEqual([]);

    const refusals = [
      { code: 'PROMPT_BLOCKED', rule: 'REAL_PERSON', text: /имя настоящего человека/ },
      { code: 'PROMPT_BLOCKED', rule: 'MINORS', text: /Только взрослые герои/ },
      { code: 'PROMPT_BLOCKED', rule: 'PROTECTED_WORK', text: /Такое описание не подходит/ },
      { code: 'UNIQUE_CONSTRAINT', rule: null, text: 'Актёр с таким именем уже есть' },
    ];
    type('Какой он или она', LOOK);
    for (const { code, rule, text } of refusals) {
      server.special = ({ route }) =>
        route === `POST ${LIST}` ? apiError(code, 422, rule ? { details: { rule } } : {}) : undefined;
      save();
      expect(await screen.findByText(text)).toBeInTheDocument();
    }
    expect(screen.getByTestId('actor-dialog')).toBeInTheDocument();
  });

  it('does not make the actor twice when a photo fails after the texts were saved', async () => {
    const server: Server = { actors: [], references: [] };
    server.special = ({ route }) =>
      route === `POST ${BASE}/characters/${LENA_ID}/references` ? apiError('FORBIDDEN', 403) : undefined;
    const calls = api(server);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Новый актёр' }));
    type('Имя', 'Лена');
    type('Какой он или она', LOOK);
    choosePhoto('actor-body');
    await screen.findByRole('img', { name: 'В полный рост: фото 1' }, { timeout: 3000 });
    fireEvent.click(screen.getByRole('button', { name: 'Создать' }));
    expect(await screen.findByText(/Актёр сохранён, но фото добавились не все/)).toBeInTheDocument();

    server.special = undefined;
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(await screen.findByText('Готово: Лена')).toBeInTheDocument();
    expect(calls.filter(({ route }) => route === `POST ${LIST}`)).toHaveLength(1);
    expect(writes(calls).at(-1)!.body).toEqual({ assetId: PICTURE_ID, kind: 'FULL_BODY', isPrimary: true });
  });

  it('goes on with the actor of an earlier press whose answer was lost, and keeps the photos', async () => {
    const server: Server = { actors: [], references: [] };
    let tries = 0;
    server.special = ({ route, body }) => {
      if (route !== `POST ${LIST}`) return undefined;
      tries += 1;
      if (tries > 1) return apiError('UNIQUE_CONSTRAINT', 409);
      // The actor is made, and the connection breaks before the answer.
      server.actors = [actor({ ...(body as object), mainReferences: [] })];
      return apiError('SERVICE_UNAVAILABLE', 503);
    };
    const calls = api(server);
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Новый актёр' }));
    type('Имя', 'Лена');
    type('Какой он или она', LOOK);
    choosePhoto('actor-face');
    await screen.findByRole('img', { name: 'Лицо: фото 1' }, { timeout: 3000 });
    const save = () => fireEvent.click(screen.getByRole('button', { name: 'Создать' }));
    save();
    await screen.findByTestId('app-banner-danger');
    save();
    expect(await screen.findByText('Готово: Лена')).toBeInTheDocument();
    expect(writes(calls).map(({ route }) => route)).toEqual([
      `POST ${LIST}`,
      `POST ${LIST}`,
      `PATCH ${BASE}/characters/${LENA_ID}`,
      `POST ${BASE}/characters/${LENA_ID}/references`,
    ]);
  });

  it('does not take over an actor that was there before under the same name', async () => {
    const server: Server = { actors: [actor()], references: [] };
    let tries = 0;
    server.special = ({ route }) =>
      route === `POST ${LIST}`
        ? (tries += 1) === 1
          ? apiError('SERVICE_UNAVAILABLE', 503)
          : apiError('UNIQUE_CONSTRAINT', 409)
        : undefined;
    const calls = api(server);
    show();
    await screen.findByRole('button', { name: /Лена/ });
    fireEvent.click(screen.getByRole('button', { name: 'Новый актёр' }));
    type('Имя', 'Лена');
    type('Какой он или она', LOOK);
    const save = () => fireEvent.click(screen.getByRole('button', { name: 'Создать' }));
    save();
    await screen.findByTestId('app-banner-danger');
    save();
    expect(await screen.findByText('Актёр с таким именем уже есть')).toBeInTheDocument();
    expect(writes(calls).every(({ route }) => route === `POST ${LIST}`)).toBe(true);
  });

  it('asks before it closes with something typed, and keeps it (ru)', async () => {
    api({ actors: [], references: [] });
    show();
    const pressEscape = () =>
      fireEvent(screen.getByTestId('actor-dialog'), new Event('cancel', { cancelable: true }));
    fireEvent.click(await screen.findByRole('button', { name: 'Новый актёр' }));
    type('Имя', 'Лена');
    pressEscape();
    const question = await screen.findByRole('dialog', { name: 'Закрыть без сохранения?' });
    fireEvent.click(within(question).getByRole('button', { name: 'Отмена' }));
    expect(screen.getByLabelText('Имя')).toHaveValue('Лена');
    // Nothing is left to lose: it closes at once.
    type('Имя', '');
    pressEscape();
    await waitFor(() => expect(screen.queryByTestId('actor-dialog')).toBeNull());
  });

  it('shows each actor with one line and with what is missing next', async () => {
    api({
      actors: [
        actor(),
        actor({ id: AREN_ID, name: 'Арен', description: null, mainReferences: [reference(3, 'FACE_FRONT')] }),
        actor({ id: uuid(900), name: 'Вера', mainReferences: [] }),
      ],
      references: [],
    });
    show();
    const lena = await screen.findByRole('button', { name: /Лена/ });
    expect(lena).toHaveTextContent(LOOK);
    expect(lena).not.toHaveTextContent('Добавьте');
    expect(lena.querySelector('img')).toHaveAttribute('src', 'https://media.example.test/1.webp');
    expect(screen.getByRole('button', { name: /Арен/ })).toHaveTextContent('Добавьте фото в полный рост');
    const vera = screen.getByRole('button', { name: /Вера/ });
    expect(vera).toHaveTextContent('Добавьте фото');
    // A photo that does not load any more leaves the letters of the name.
    fireEvent.error(lena.querySelector('img')!);
    expect(lena.querySelector('img')).toBeNull();
  });

  it('changes the main photo, removes one and saves only the difference', async () => {
    const references = [
      reference(1, 'FACE_FRONT'),
      reference(2, 'FACE_FRONT', { isPrimary: false }),
      reference(3, 'FACE_FRONT', { isPrimary: false }),
      reference(4, 'FULL_BODY'),
    ];
    const calls = api({ actors: [actor()], references });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Лена/ }));
    const face = await screen.findByTestId('actor-face');
    expect(within(face).getAllByRole('img')).toHaveLength(3);
    expect(within(face).getAllByText('Главное фото')).toHaveLength(1);
    fireEvent.click(within(face).getByRole('button', { name: 'Сделать главным: Лицо: фото 2' }));
    fireEvent.click(within(face).getByRole('button', { name: 'Убрать: Лицо: фото 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(await screen.findByText('Готово: Лена')).toBeInTheDocument();
    expect(writes(calls).map(({ route, body }) => [route, body])).toEqual([
      [`PATCH ${BASE}/characters/${LENA_ID}`, { name: 'Лена', description: LOOK, ageYears: 28 }],
      [`DELETE ${BASE}/character-references/${references[2]!.id}`, undefined],
      [`PATCH ${BASE}/character-references/${references[1]!.id}`, { kind: 'FACE_FRONT', isPrimary: true }],
    ]);
  });

  it('never saves an actor without a look, and keeps the known age when the look does not repeat it', async () => {
    const calls = api({ actors: [actor()], references: [] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Лена/ }));
    await screen.findByTestId('actor-face');
    type('Какой он или она', ' ');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(screen.getByText('Напишите возраст, например: 28 лет')).toBeInTheDocument();
    expect(writes(calls)).toEqual([]);
    type('Какой он или она', 'Короткая стрижка');
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(await screen.findByText('Готово: Лена')).toBeInTheDocument();
    expect(writes(calls).map(({ body }) => body)).toEqual([
      { name: 'Лена', description: 'Короткая стрижка', ageYears: 28 },
    ]);
  });

  it('takes a finished frame of the series as a photo, read only when it is asked for', async () => {
    const calls = api({ actors: [actor()], references: [] });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Лена/ }));
    const face = await screen.findByTestId('actor-face');
    const open = within(face).getByRole('button', { name: 'Из кадров' });
    expect(open).toHaveAttribute('aria-expanded', 'false');
    expect(calls.some(({ route }) => route.includes('/ai/jobs'))).toBe(false);
    fireEvent.click(open);
    expect(open).toHaveAttribute('aria-expanded', 'true');
    await waitFor(() => expect(calls.some(({ route }) => route.includes('/ai/jobs'))).toBe(true));
    const { route } = calls.find(({ route: one }) => one.includes('/ai/jobs'))!;
    expect(route).toContain(`projectId=${PROJECT_ID}`);
    expect(route).toContain('IMAGE_GENERATION');
  });

  /** A finished frame of the series with this picture. */
  const frames = (assetId: string) => {
    const summary = job({ status: 'SUCCEEDED' });
    const asset = { ...picture('READY'), id: assetId, kind: 'IMAGE' } as never;
    return ({ route }: Call) => {
      if (route.startsWith('GET /api/v1/ai/jobs?')) return json(page([summary]));
      if (route === `GET /api/v1/ai/jobs/${summary.id}`)
        return json(jobDetail(summary, [result({ jobId: summary.id, asset })]));
      return undefined;
    };
  };

  it('moves a photo to the other group: it is taken away and added again', async () => {
    const references = [reference(1, 'FACE_FRONT'), reference(2, 'FULL_BODY')];
    const models = json(modelOptions([]));
    const answer = frames(uuid(8001));
    const calls = api({
      actors: [actor()],
      references,
      special: (call) => (call.route.startsWith('GET /api/v1/ai/models') ? models.clone() : answer(call)),
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Лена/ }));
    const face = await screen.findByTestId('actor-face');
    fireEvent.click(within(face).getByRole('button', { name: 'Убрать: Лицо: фото 1' }));
    const body = screen.getByTestId('actor-body');
    fireEvent.click(within(body).getByRole('button', { name: 'Из кадров' }));
    fireEvent.click(await within(body).findByRole('button', { name: 'Взять кадр 1' }));
    expect(within(body).getAllByRole('img')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(await screen.findByText('Готово: Лена')).toBeInTheDocument();
    expect(writes(calls).map(({ route, body: sent }) => [route, sent])).toEqual([
      [`PATCH ${BASE}/characters/${LENA_ID}`, { name: 'Лена', description: LOOK, ageYears: 28 }],
      [`DELETE ${BASE}/character-references/${references[0]!.id}`, undefined],
      [
        `POST ${BASE}/characters/${LENA_ID}/references`,
        { assetId: uuid(8001), kind: 'FULL_BODY', isPrimary: false },
      ],
    ]);
  });

  it('leaves the server alone when a photo comes back to its old place', async () => {
    const references = [reference(1, 'FACE_FRONT'), reference(2, 'FULL_BODY')];
    const answer = frames(uuid(8001));
    const calls = api({
      actors: [actor()],
      references,
      special: (call) =>
        call.route.startsWith('GET /api/v1/ai/models') ? json(modelOptions([])) : answer(call),
    });
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Лена/ }));
    const face = await screen.findByTestId('actor-face');
    fireEvent.click(within(face).getByRole('button', { name: 'Убрать: Лицо: фото 1' }));
    fireEvent.click(within(face).getByRole('button', { name: 'Из кадров' }));
    fireEvent.click(await within(face).findByRole('button', { name: 'Взять кадр 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }));
    expect(await screen.findByText('Готово: Лена')).toBeInTheDocument();
    expect(writes(calls).some(({ route }) => route.startsWith('DELETE '))).toBe(false);
    expect(writes(calls).some(({ route }) => route.startsWith('POST '))).toBe(false);
  });

  it('says where a face comes from: a frame made here, or any other program (ru)', async () => {
    let models = [
      option({
        modelId: KLEIN_ID,
        key: 'local-oss.klein@4b',
        modelFamily: 'FLUX.2 klein',
        isRecommended: true,
      }),
    ];
    const server: Server = {
      actors: [actor()],
      references: [],
      special: ({ route }) => {
        if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions(models));
        if (route.startsWith('GET /api/v1/ai/jobs')) return json(page([]));
        return undefined;
      },
    };
    const calls = api(server);
    const first = show();
    const openFrames = async () => {
      fireEvent.click(await screen.findByRole('button', { name: /Лена/ }));
      const face = await screen.findByTestId('actor-face');
      fireEvent.click(within(face).getByRole('button', { name: 'Из кадров' }));
      return face;
    };
    const face = await openFrames();
    fireEvent.click(await within(face).findByRole('button', { name: 'Создать лицо' }));
    const maker = await screen.findByTestId('actor-frame-maker');
    // The look is the text already, and nothing starts by itself.
    expect((within(maker).getByTestId('studio-prompt') as HTMLTextAreaElement).value).toContain(LOOK);
    expect(within(maker).getByTestId('studio-generate')).toBeInTheDocument();
    expect(calls.some(({ route }) => route === 'POST /api/v1/ai/jobs')).toBe(false);
    first.unmount();

    models = [];
    show();
    const again = await openFrames();
    expect(await within(again).findByText(/Кадры здесь сделать пока нечем/)).toBeInTheDocument();
    expect(within(again).queryByRole('button', { name: 'Создать лицо' })).toBeNull();
  });

  it('deletes after a question, and says why an actor of a scene stays', async () => {
    const server: Server = { actors: [actor()], references: [] };
    server.special = ({ route }) =>
      route.startsWith('DELETE ')
        ? apiError('INVALID_STATE', 409, { details: { currentState: 'IN_SCENES' } })
        : undefined;
    const calls = api(server);
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Лена/ }));
    const ask = () => fireEvent.click(screen.getByRole('button', { name: 'Удалить актёра' }));
    await screen.findByTestId('actor-face');
    ask();
    const question = screen.getByTestId('app-dialog-confirm');
    expect(question).toHaveTextContent('Удалить актёра «Лена»?');
    expect(writes(calls)).toEqual([]);
    fireEvent.click(within(question).getByRole('button', { name: 'Удалить актёра' }));
    expect(await screen.findByText(/Этот актёр занят в сценах/)).toBeInTheDocument();

    server.special = undefined;
    server.actors = [];
    ask();
    fireEvent.click(
      within(screen.getByTestId('app-dialog-confirm')).getByRole('button', { name: 'Удалить актёра' }),
    );
    expect(await screen.findByText('Актёр «Лена» удалён')).toBeInTheDocument();
    expect(writes(calls).at(-1)!.route).toBe(`DELETE ${BASE}/characters/${LENA_ID}`);
    expect(await screen.findByText('Актёров пока нет')).toBeInTheDocument();
  });

  it('only shows the actors to people who cannot edit the series', async () => {
    api({ actors: [actor({ mainReferences: [] })], references: [] });
    show({ permissions: ['studio.project.read'] });
    expect(await screen.findByText('Лена')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Лена|Новый актёр/ })).toBeNull();
    expect(screen.queryByText(/Добавьте/)).toBeNull();
  });
});
