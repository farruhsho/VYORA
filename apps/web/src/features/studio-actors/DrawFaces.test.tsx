import type { AiJobItem, AiJobSummary, CharacterReference } from '@platform/contracts';
import { readActorLook } from '@platform/contracts/dist/casting-faces';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import en from '@/i18n/messages/en/studioActors.json';
import ru from '@/i18n/messages/ru/studioActors.json';
import { formatMessage } from '@/i18n/icu';
import { project } from '@/features/studio-board/testing';
import {
  KLEIN_ID,
  PROJECT_ID,
  estimate,
  falOption,
  job,
  jobDetail,
  modelOptions,
  option,
  page,
  picture,
  renderStudio,
  result,
} from '@/features/video-studio/testing';
import { apiError, json, stubApi, type Call } from '../../../test/network';
import { ActorsPage } from './ActorsPage';
import type { Actor } from './api';
import { roundsOf, startKeyOf } from './drawing';
import { lookChoices, withWords } from './LookQuestions';
import { AREN_ID, LENA_ID, actor, fullActor, reference, uuid } from './testing';

const BASE = '/api/v1/studio';
const LIST = `${BASE}/projects/${PROJECT_ID}/characters`;
const LINE = 'Женщина, 30 лет, рыжие волосы, стройная, дерзкая';
const klein = (change: Parameters<typeof option>[0] = {}) =>
  option({ modelId: KLEIN_ID, key: 'local-oss.flux2@klein-4b-fp8', modelFamily: 'FLUX.2 klein', ...change });

/** A server that remembers the jobs. A test moves them on by hand. */
class Studio {
  actors: Actor[] = [];
  references: CharacterReference[] = [];
  jobs: AiJobSummary[] = [];
  inputs = new Map<string, AiJobItem['input']>();
  models = [klein()];
  special: ((call: Call) => Response | undefined) | undefined;
  private rounds = 0;
  private readonly started = new Map<string, AiJobSummary[]>();
  readonly calls = stubApi((call) => this.special?.(call) ?? this.answer(call));

  /** Jobs of one press, the newest round last. */
  round(
    count: number,
    change: Partial<AiJobSummary> = {},
    inputs: AiJobItem['input'][] = [],
  ): AiJobSummary[] {
    this.rounds += 1;
    const queuedAt = `2026-12-24T10:${String(this.rounds).padStart(2, '0')}:00.000Z`;
    const made = Array.from({ length: count }, (_, index) =>
      job({
        id: uuid(this.rounds * 100 + index),
        taskType: 'IMAGE_GENERATION',
        characterId: LENA_ID,
        shotId: null,
        sceneId: null,
        queuedAt,
        ...change,
      }),
    );
    made.forEach(({ id }, index) => this.inputs.set(id, inputs[index] ?? {}));
    this.jobs = [...[...made].reverse(), ...this.jobs];
    return made;
  }
  set(id: string, change: Partial<AiJobSummary>): void {
    this.jobs = this.jobs.map((one) => (one.id === id ? { ...one, ...change } : one));
  }
  /** The file of a job. */
  static pictureOf = (jobId: string) => jobId.replace('-7000-8000-', '-7000-9000-');

  private answer({ route, body, headers }: Call): Response | undefined {
    if (route === `GET ${BASE}/projects/${PROJECT_ID}`) return json(project());
    if (route.includes(`/projects/${PROJECT_ID}/episodes`)) return json(page([]));
    if (route.startsWith(`GET ${LIST}`)) return json(page(this.actors));
    if (route === `POST ${LIST}`) {
      this.actors = [...this.actors, actor({ ...(body as object), mainReferences: [] })];
      return json(fullActor(this.actors.at(-1)), 201);
    }
    if (route.startsWith(`GET ${BASE}/characters/`)) return json(page(this.references));
    if (route.startsWith(`POST ${BASE}/characters/`)) return json(reference(60, 'FACE_FRONT'), 201);
    if (route.startsWith(`PATCH ${BASE}/characters/`)) return json(fullActor());
    if (route.startsWith(`DELETE ${BASE}/character-references/`)) return json(null, 204);
    if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions(this.models));
    if (route.startsWith('GET /api/v1/ai/jobs?')) {
      const of = new URL(`http://x${route.slice(4)}`).searchParams.get('characterId');
      return json(page(this.jobs.filter(({ characterId }) => !of || characterId === of)));
    }
    const cancelled = /^POST \/api\/v1\/ai\/jobs\/([^/]+)\/cancel$/.exec(route)?.[1];
    if (cancelled) {
      this.set(cancelled, { status: 'CANCELLED' });
      return json(jobDetail(this.jobs.find(({ id }) => id === cancelled)!));
    }
    const read = /^GET \/api\/v1\/ai\/jobs\/([^/?]+)$/.exec(route)?.[1];
    if (read) {
      const asset = { ...picture('READY'), id: Studio.pictureOf(read) } as never;
      return json(
        jobDetail(
          this.jobs.find(({ id }) => id === read)!,
          [result({ jobId: read, kind: 'IMAGE', asset })],
          this.inputs.get(read),
        ),
      );
    }
    if (route === 'POST /api/v1/ai/jobs') {
      const { items, estimateToken } = body as { items: AiJobItem[]; estimateToken?: string };
      if (!estimateToken) return json({ outcome: 'ESTIMATE', estimate: estimate() });
      const key = headers.get('idempotency-key')!;
      const jobs =
        this.started.get(key) ??
        this.round(
          items.length,
          {},
          items.map(({ input }) => input),
        );
      this.started.set(key, jobs);
      return json({ outcome: 'STARTED', jobs, result: null }, 202);
    }
    return undefined;
  }
}

const show = (options: Parameters<typeof renderStudio>[1] = {}) =>
  renderStudio(<ActorsPage projectId={PROJECT_ID} />, { segment: 'ru', ...options });
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const tap = (name: string | RegExp, inside: HTMLElement = screen.getByTestId('actor-dialog')) =>
  fireEvent.click(within(inside).getByRole('button', { name }));
const DRAW = 'Нарисовать 4 лица бесплатно';
const DRAW_BODY = 'Нарисовать бесплатно';
const bright = (name: string | RegExp) =>
  screen.getByRole('button', { name }).classList.contains('bg-(--vy-button-primary-bg)');
/** Longer than one reading of the list (POLL_MS). */
const SOON = { timeout: 4500 };
const orders = (studio: Studio) =>
  studio.calls.filter(
    ({ route, body }) =>
      route === 'POST /api/v1/ai/jobs' && (body as { estimateToken?: string }).estimateToken,
  );
const priced = (studio: Studio) => studio.calls.filter(({ route }) => route === 'POST /api/v1/ai/jobs');

let studio: Studio;
/** Opens «Новый актёр» with a name and a look. */
const newActor = async (look = LINE) => {
  show();
  fireEvent.click(await screen.findByRole('button', { name: 'Новый актёр' }));
  await screen.findByRole('button', { name: DRAW });
  type('Имя', 'Лена');
  if (look) type('Какой он или она', look);
};
/** Opens an actor who has no photo yet. */
const openLena = async (change: Partial<Actor> = { mainReferences: [] }) => {
  studio.actors = [actor({ description: LINE, ...change })];
  const view = show();
  fireEvent.click(await screen.findByRole('button', { name: /Лена/ }));
  await screen.findByTestId('actor-face');
  return view;
};

/** What the page brought into sight. */
let scrolled: Element[] = [];
beforeEach(() => {
  scrolled = [];
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolled.push(this);
  };
});

describe('Нарисовать 4 лица', () => {
  it('asks for one thing at a time, and a tap writes the line (ru)', async () => {
    studio = new Studio();
    await newActor('');
    const look = screen.getByLabelText<HTMLTextAreaElement>('Какой он или она');
    const steps: [string, string, string][] = [
      ['Кто это?', 'Женщина', 'Женщина'],
      ['Сколько лет?', '30 лет', 'Женщина, 30 лет'],
      ['Какие волосы?', 'Рыжие волосы', 'Женщина, 30 лет, рыжие волосы'],
      ['Какая фигура?', 'Не важно', 'Женщина, 30 лет, рыжие волосы'],
      ['Какой характер?', 'Дерзкая', 'Женщина, 30 лет, рыжие волосы, дерзкая'],
    ];
    for (const [question, answer, line] of steps) {
      const group = screen.getByRole('group', { name: question });
      expect(screen.getAllByTestId('actor-ask')).toHaveLength(1);
      tap(answer, group);
      expect(look).toHaveValue(line);
    }
    expect(screen.queryByTestId('actor-ask')).toBeNull();
    expect(screen.getByRole('button', { name: DRAW })).toHaveFocus();
    // One bright button: a face first, then «Создать».
    expect(bright(DRAW)).toBe(true);
    expect(bright('Создать')).toBe(false);
  });

  it('understands the words of every chip, in both languages', () => {
    for (const [locale, texts] of [
      ['ru', ru],
      ['en', en],
    ] as const) {
      const a = (key: keyof typeof en, values?: Parameters<typeof formatMessage>[2]) =>
        formatMessage(texts[key], locale, values);
      for (const sex of ['WOMAN', 'MAN'] as const) {
        expect(lookChoices(a, 'sex', null).map((words) => readActorLook(words).sex)).toEqual([
          'WOMAN',
          'MAN',
        ]);
        for (const question of ['hair', 'build', 'presence'] as const)
          for (const words of lookChoices(a, question, sex)) {
            const look = readActorLook(withWords(a(sex === 'MAN' ? 'ask.sex.man' : 'ask.sex.woman'), words));
            const { hair, build, presence } = look;
            const isSaid = {
              hair: hair.isBald || hair.colour !== null || hair.length !== null,
              build: build.length > 0,
              presence: presence.length > 0,
            }[question];
            expect([words, isSaid, look.sex, look.free]).toEqual([words, true, sex, []]);
          }
      }
    }
  });

  it('saves the new actor and orders four different people once, however often he presses (ru)', async () => {
    studio = new Studio();
    await newActor();
    tap(DRAW);
    tap(DRAW);
    expect(await screen.findByText('Рисую 1 из 4')).toBeInTheDocument();
    expect(within(screen.getByTestId('actor-draw-face')).getAllByRole('listitem')).toHaveLength(4);
    expect(studio.calls.filter(({ route }) => route === `POST ${LIST}`).map(({ body }) => body)).toEqual([
      { name: 'Лена', description: LINE, ageYears: 30, role: 'LEAD' },
    ]);
    expect(orders(studio)).toHaveLength(1);
    const [order] = orders(studio);
    const { items, costCapMicrosUsd } = order!.body as { items: AiJobItem[]; costCapMicrosUsd: number };
    expect(costCapMicrosUsd).toBe(1);
    expect(order!.headers.get('idempotency-key')).toBe(startKeyOf(LENA_ID));
    expect(new Set(items.map(({ input }) => input.prompt)).size).toBe(4);
    for (const { input, ...item } of items) {
      expect(item).toEqual({
        taskType: 'IMAGE_GENERATION',
        target: { projectId: PROJECT_ID, characterId: LENA_ID },
        modelId: KLEIN_ID,
      });
      expect(input.prompt).toMatch(/30-year-old .*copper red hair.*bold and defiant/);
      expect(input.text).toBe(LINE);
      expect(input.settings).toEqual({ resolution: '832x1216', aspectRatio: '2:3', count: 1 });
    }
    // Nothing is lost by closing now: he is saved and the pictures are his.
    fireEvent(screen.getByTestId('actor-dialog'), new Event('cancel', { cancelable: true }));
    await waitFor(() => expect(screen.queryByTestId('actor-dialog')).toBeNull());
    expect(await screen.findByText('Лица рисуются')).toBeInTheDocument();
  });

  it('fills the places one after another, and the face he taps becomes the photo (ru)', async () => {
    studio = new Studio();
    await newActor();
    tap(DRAW);
    await screen.findByText('Рисую 1 из 4');
    const ids = [...studio.jobs].reverse().map(({ id }) => id);
    studio.set(ids[0]!, { status: 'SUCCEEDED' });
    studio.set(ids[1]!, { status: 'RUNNING' });
    expect(await screen.findByRole('button', { name: 'Лицо 1' }, SOON)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByText('Рисую 2 из 4')).toBeInTheDocument();
    for (const id of ids) studio.set(id, { status: 'SUCCEEDED' });
    await screen.findByRole('button', { name: 'Лицо 4' }, SOON);
    expect(screen.getByText('Нажмите на лицо, которое нравится')).toBeInTheDocument();
    expect(bright('Сохранить')).toBe(false);

    tap('Лицо 2');
    tap('Лицо 3');
    expect(screen.getByRole('button', { name: 'Лицо 3' })).toHaveAttribute('aria-pressed', 'true');
    // Trying faces does not collect them.
    expect(screen.getAllByRole('img', { name: /^Лицо: фото/ })).toHaveLength(1);
    // The next step is the full height of the same person, and it comes into sight: once, he may go on trying faces.
    expect(bright(DRAW_BODY)).toBe(true);
    expect(scrolled).toEqual([screen.getByRole('button', { name: DRAW_BODY })]);
    expect(bright('Сохранить')).toBe(false);
    expect(bright('Ещё 4 бесплатно')).toBe(false);
    tap('Сохранить');
    expect(await screen.findByText('Готово: Лена')).toBeInTheDocument();
    expect(studio.calls.filter(({ route }) => route === `POST ${LIST}`)).toHaveLength(1);
    expect(
      studio.calls.find(({ route }) => route === `POST ${BASE}/characters/${LENA_ID}/references`)!.body,
    ).toEqual({ assetId: Studio.pictureOf(ids[2]!), kind: 'FACE_FRONT', isPrimary: true });
  }, 15_000);

  it('shows the pictures again when he comes back, draws four others, and stops when he asks (ru)', async () => {
    studio = new Studio();
    const [one, two, three, four] = studio.round(4);
    studio.set(one!.id, { status: 'SUCCEEDED' });
    studio.set(two!.id, { status: 'FAILED_NEEDS_REVIEW', errorClass: 'INVALID_INPUT' });
    studio.set(three!.id, { status: 'RUNNING' });
    await openLena();
    expect(await screen.findByRole('button', { name: 'Лицо 1' })).toBeInTheDocument();
    expect(screen.getByText('Рисую 3 из 4')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: DRAW })).toBeNull();
    tap('Остановить');
    const more = await screen.findByRole('button', { name: 'Ещё 4 бесплатно' });
    // The last one first, or it would start when the running one stops.
    expect(studio.calls.filter(({ route }) => route.endsWith('/cancel')).map(({ route }) => route)).toEqual(
      [four, three].map((each) => `POST /api/v1/ai/jobs/${each!.id}/cancel`),
    );
    // What was ready stays, the empty places go.
    expect(within(screen.getByTestId('actor-draw-face')).getAllByRole('listitem')).toHaveLength(1);
    fireEvent.click(more);
    await screen.findByText('Рисую 1 из 4');
    const [order] = orders(studio);
    expect(order!.headers.get('idempotency-key')).toBe(startKeyOf(four!.id));
    // Other people than in the first round.
    const { items } = order!.body as { items: AiJobItem[] };
    expect(items[0]!.input.prompt).toContain('a square elegant face');
  });

  it('draws the full height from the chosen face, and forgets it when he takes another face (ru)', async () => {
    studio = new Studio();
    const faces = studio.round(4, { status: 'SUCCEEDED' });
    await openLena();
    await screen.findByRole('button', { name: 'Лицо 1' });
    expect(screen.queryByTestId('actor-draw-body')).toBeNull();
    tap('Лицо 1');
    tap('Нарисовать бесплатно');
    const body = await screen.findByTestId('actor-draw-body');
    await within(body).findByText('Рисую 1 из 2');
    const { items } = orders(studio)[0]!.body as { items: AiJobItem[] };
    expect(items).toHaveLength(2);
    for (const { input } of items) {
      expect(input.references).toEqual([{ assetId: Studio.pictureOf(faces[0]!.id), kind: 'FACE_FRONT' }]);
      expect(input.prompt).toMatch(/^The same 30-year-old woman as in image 1/);
      expect(input.settings).toEqual({ resolution: '1088x1920', aspectRatio: '9:16', count: 1 });
    }
    // One round at a time on this video card.
    expect(within(screen.getByTestId('actor-draw-face')).queryByRole('button', { name: /Ещё/ })).toBeNull();
    for (const { id } of roundsOf(studio.jobs)[0]!.jobs) studio.set(id, { status: 'SUCCEEDED' });
    fireEvent.click(await within(body).findByRole('button', { name: 'Фото 2' }, SOON));
    expect(screen.getByRole('img', { name: 'В полный рост: фото 1' })).toBeInTheDocument();
    tap('Лицо 4');
    expect(screen.queryByRole('img', { name: 'В полный рост: фото 1' })).toBeNull();
    expect(
      within(screen.getByTestId('actor-draw-body')).getByRole('button', { name: /^Нарисовать/ }),
    ).toBeInTheDocument();
    expect(within(screen.getByTestId('actor-draw-body')).queryAllByRole('listitem')).toHaveLength(0);
  }, 15_000);

  it('orders nothing for a look that is not allowed or says too little (ru)', async () => {
    studio = new Studio();
    await newActor('30 лет, рыжие волосы');
    const press = (look: string) => {
      type('Какой он или она', look);
      tap(DRAW);
    };
    press('30 лет, рыжие волосы');
    expect(screen.getByText('Напишите, кто это: женщина или мужчина')).toBeInTheDocument();
    press('Женщина, рыжие волосы');
    expect(screen.getByText('Напишите возраст, например: 28 лет')).toBeInTheDocument();
    press('Женщина, 19 лет');
    expect(screen.getByText('Возраст — от 25 лет')).toBeInTheDocument();
    press('Обнажённая женщина, 30 лет');
    expect(screen.getByText('Герои всегда одеты. Уберите: Обнажённая')).toBeInTheDocument();
    press('Женщина, 30 лет, похожа на Анну Иванову');
    expect(screen.getByText(/Уберите сходство: Анну Иванову/)).toBeInTheDocument();
    expect(studio.calls.filter(({ route }) => route.startsWith('POST '))).toEqual([]);

    // The rules of the server, for an actor that exists: his line goes with the order.
    const refuse = (rule: string) => {
      studio.special = ({ route }) =>
        route === 'POST /api/v1/ai/jobs'
          ? json({
              outcome: 'ESTIMATE',
              estimate: estimate({
                estimateToken: null,
                blockers: [
                  { code: 'PROMPT_BLOCKED', message: 'x', itemIndex: 0, found: { rule, word: 'школьница' } },
                ],
              }),
            })
          : undefined;
    };
    refuse('MINORS');
    press('Женщина, 30 лет, выглядит как школьница');
    expect(await screen.findByText(/Только взрослые герои/)).toBeInTheDocument();
    refuse('REAL_PERSON');
    press('Женщина, 30 лет');
    expect(await screen.findByText(/имя настоящего человека/)).toBeInTheDocument();
    // Two rules that this form has too. When the server alone finds something, the word is named all the same.
    refuse('NUDITY');
    press('Женщина, 31 год');
    expect(await screen.findByText('Герои всегда одеты. Уберите: школьница')).toBeInTheDocument();
    refuse('LIKENESS');
    press('Женщина, 32 года');
    expect(await screen.findByText(/Уберите сходство: школьница/)).toBeInTheDocument();
    expect(orders(studio)).toEqual([]);
  });

  it('says in one line why nothing can be drawn, and leaves the upload (ru)', async () => {
    const off = klein({ eligible: false, exclusionReasons: ['PROVIDER_NOT_CONFIGURED'] });
    const cases = [
      { models: [off], line: 'Программа для картинок выключена. Загрузите фото.' },
      // A paid model that could draw is not offered instead.
      {
        models: [falOption({ modelFamily: 'paid picture' })],
        line: 'Рисовать лица здесь пока нечем. Загрузите фото.',
      },
      {
        models: [option({ key: 'dev-mock.image' })],
        line: 'Рисовать лица здесь пока нечем. Загрузите фото.',
      },
    ];
    for (const { models, line } of cases) {
      studio = new Studio();
      studio.models = models;
      const view = await openLena();
      expect(await screen.findByTestId('actor-draw-off')).toHaveTextContent(line);
      expect(screen.queryByRole('button', { name: /бесплатно/ })).toBeNull();
      expect(screen.queryByTestId('actor-ask')).toBeNull();
      expect(within(screen.getByTestId('actor-face')).getByText('Добавить фото')).toBeInTheDocument();
      expect(bright('Сохранить')).toBe(true);
      studio.models = [klein()];
      tap('Проверить ещё раз');
      expect(await screen.findByRole('button', { name: DRAW })).toBeInTheDocument();
      view.unmount();
    }
  });

  it('says why the pictures wait or failed (ru)', async () => {
    const waiting = { status: 'QUEUED', errorClass: 'PROVIDER_CAPACITY' } as const;
    const failed = { status: 'FAILED_NEEDS_REVIEW' } as const;
    const cases: [Partial<AiJobSummary>, RegExp][] = [
      [{ ...waiting, errorMessage: 'GPU занята: lab pid=1' }, /Видеокарта занята/],
      [{ ...waiting, errorMessage: 'Не хватило видеопамяти' }, /Не хватает памяти/],
      [
        { status: 'QUEUED', errorClass: 'TRANSIENT', errorMessage: 'ComfyUI not running at http://x' },
        /выключена\. Загрузите фото/,
      ],
      [
        { ...failed, errorClass: 'PROVIDER_CAPACITY', errorMessage: 'Не хватило видеопамяти' },
        /Не хватило памяти/,
      ],
      [{ ...failed, errorClass: 'TRANSIENT', errorMessage: 'ComfyUI не запущен' }, /выключилась/],
      [{ ...failed, errorClass: 'INVALID_INPUT', errorMessage: 'graph' }, /Не получилось/],
      [{ status: 'REJECTED_SAFETY' }, /рисовать нельзя/],
    ];
    for (const [change, line] of cases) {
      studio = new Studio();
      studio.round(4, change);
      const view = await openLena();
      const panel = await screen.findByTestId('actor-draw-face');
      expect(await within(panel).findByText(line)).toBeInTheDocument();
      expect(within(panel).queryAllByRole('listitem')).toHaveLength(change.status === 'QUEUED' ? 4 : 0);
      expect(
        within(panel).getByRole('button', { name: change.status === 'QUEUED' ? 'Остановить' : DRAW }),
      ).toBeEnabled();
      view.unmount();
    }
  });

  it('never orders twice when an answer is lost (ru)', async () => {
    studio = new Studio();
    let isLost = true;
    studio.special = (call) => {
      const isOrder =
        call.route === 'POST /api/v1/ai/jobs' && (call.body as { estimateToken?: string }).estimateToken;
      return isOrder && isLost ? apiError('SERVICE_UNAVAILABLE', 503) : undefined;
    };
    await openLena();
    await screen.findByRole('button', { name: DRAW });
    tap(DRAW);
    expect(await screen.findByText('Связь прервалась. Нажмите ещё раз.')).toBeInTheDocument();
    isLost = false;
    tap(DRAW);
    await screen.findByText('Рисую 1 из 4');
    const keys = orders(studio).map(({ headers }) => headers.get('idempotency-key'));
    expect(keys.length).toBeGreaterThan(2);
    expect(new Set(keys).size).toBe(1);
  });

  it('finds the round that another tab has started, instead of an error (ru)', async () => {
    studio = new Studio();
    await openLena();
    await screen.findByRole('button', { name: DRAW });
    studio.special = ({ route, body }) => {
      if (route !== 'POST /api/v1/ai/jobs' || !(body as { estimateToken?: string }).estimateToken)
        return undefined;
      studio.round(4);
      return apiError('IDEMPOTENCY_CONFLICT', 409);
    };
    tap(DRAW);
    expect(await screen.findByText('Рисую 1 из 4')).toBeInTheDocument();
    expect(screen.queryByText(/Связь прервалась/)).toBeNull();
  });

  it('starts nothing that has a price (ru)', async () => {
    studio = new Studio();
    studio.special = ({ route }) =>
      route === 'POST /api/v1/ai/jobs'
        ? json({ outcome: 'ESTIMATE', estimate: estimate({ totalMicrosUsd: 40_000 }) })
        : undefined;
    await openLena();
    await screen.findByRole('button', { name: DRAW });
    tap(DRAW);
    expect(await screen.findByText('Бесплатно сейчас не нарисовать. Загрузите фото.')).toBeInTheDocument();
    expect(priced(studio)).toHaveLength(1);
  });

  it('names the words that the model may miss (ru)', async () => {
    studio = new Studio();
    await newActor(`${LINE}, татуировка дракона на руке`);
    tap(DRAW);
    expect(
      await screen.findByText('Эти слова могут не сработать: татуировка дракона на руке'),
    ).toBeInTheDocument();
  });

  it('names three unknown pieces at most, and says of a whole script that only the look is read (ru)', async () => {
    studio = new Studio();
    await newActor(
      `${LINE}, татуировка дракона на руке, длинные пальцы, умеет ездить верхом, больничный браслет на правом запястье у самой ладони`,
    );
    tap(DRAW);
    expect(
      await screen.findByText(
        'Эти слова могут не сработать: татуировка дракона на руке, длинные пальцы, умеет ездить верхом и ещё 1',
      ),
    ).toBeInTheDocument();
    cleanup();

    studio = new Studio();
    const habits = Array.from({ length: 9 }, (_, n) => `привычка номер ${'абвгдежзи'[n]!.repeat(4)}`);
    await newActor(`${LINE}, ${habits.join(', ')}`);
    tap(DRAW);
    expect(
      await screen.findByText('Описание длинное. Беру главное: лицо, волосы, фигуру и одежду.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/могут не сработать/)).toBeNull();
    // It is true: they are not sent as traits of the person.
    const { items } = orders(studio)[0]!.body as { items: AiJobItem[] };
    expect(items[0]!.input.prompt).not.toContain('привычка');
  });

  it('shows the faces that were still being drawn when he saved (ru)', async () => {
    studio = new Studio();
    const first = studio.round(4, { status: 'SUCCEEDED', finishedAt: '2026-12-24T10:01:40.000Z' });
    const view = await openLena();
    await screen.findByRole('button', { name: 'Лицо 2' });
    tap('Лицо 2');
    tap('Ещё 4 бесплатно');
    await screen.findByText('Рисую 1 из 4');
    tap('Сохранить');
    expect(await screen.findByText('Готово: Лена')).toBeInTheDocument();
    view.unmount();

    const photo = reference(1, 'FACE_FRONT', { createdAt: '2026-12-24T10:02:30.000Z' });
    photo.asset = { ...photo.asset, id: Studio.pictureOf(first[1]!.id) };
    studio.references = [photo];
    for (const { id } of roundsOf(studio.jobs)[0]!.jobs)
      studio.set(id, { status: 'SUCCEEDED', finishedAt: '2026-12-24T10:04:00.000Z' });
    await openLena({});
    expect(await screen.findByRole('button', { name: 'Лицо 4' })).toBeInTheDocument();
    // Those that he had seen are decided.
    expect(within(screen.getByTestId('actor-draw-face')).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('Нажмите на лицо, которое нравится')).toBeInTheDocument();
    expect(bright('Сохранить')).toBe(true);
  });

  it('keeps the first faces on the screen when four more are drawn, stopped or lost (ru)', async () => {
    studio = new Studio();
    const first = studio.round(4, { status: 'SUCCEEDED' });
    const view = await openLena();
    await screen.findByRole('button', { name: 'Лицо 4' });
    tap('Ещё 4 бесплатно');
    await screen.findByText('Рисую 1 из 4');
    const faces = () =>
      within(screen.getByTestId('actor-draw-face')).queryAllByRole('button', { name: /^Лицо \d/ });
    // Four empty places first, then the four that he has seen.
    expect(within(screen.getByTestId('actor-draw-face')).getAllByRole('listitem')).toHaveLength(8);
    expect(faces()).toHaveLength(4);
    tap('Остановить');
    await screen.findByRole('button', { name: 'Ещё 4 бесплатно' });
    expect(faces()).toHaveLength(4);
    fireEvent.click(faces()[0]!);
    expect(bright(DRAW_BODY)).toBe(true);
    view.unmount();

    // The card and the dialog say the same, also when the program went off in the middle.
    const [, ...rest] = studio.jobs;
    expect(rest.length).toBeGreaterThan(0);
    for (const { id } of roundsOf(studio.jobs)[0]!.jobs)
      studio.set(id, { status: 'FAILED_NEEDS_REVIEW', errorClass: 'TRANSIENT', errorMessage: 'not running' });
    studio.actors = [actor({ description: LINE, mainReferences: [] })];
    show();
    const card = await screen.findByRole('button', { name: /Лена/ });
    await waitFor(() => expect(card).toHaveTextContent('Выберите лицо'));
    fireEvent.click(card);
    expect(await screen.findByText(/выключилась/)).toBeInTheDocument();
    await waitFor(() => expect(faces()).toHaveLength(4));
    fireEvent.click(faces()[3]!);
    expect(studio.calls.some(({ route }) => route === `GET /api/v1/ai/jobs/${first[3]!.id}`)).toBe(true);
    expect(screen.getByRole('img', { name: 'Лицо: фото 1' })).toBeInTheDocument();
  }, 15_000);

  it('does not take the last round of a cut list for something else', () => {
    studio = new Studio();
    studio.round(4, { status: 'SUCCEEDED' });
    studio.round(4, { status: 'SUCCEEDED' });
    const cut = studio.jobs.slice(0, 6);
    expect(roundsOf(cut).map(({ kind }) => kind)).toEqual(['face', 'body']);
    expect(roundsOf(cut, true).map(({ kind }) => kind)).toEqual(['face']);
  });

  it('sets the full height of the former face aside, and gives it back (ru)', async () => {
    studio = new Studio();
    studio.round(4, { status: 'SUCCEEDED' });
    studio.references = [reference(1, 'FACE_FRONT'), reference(2, 'FULL_BODY')];
    await openLena({});
    await screen.findByRole('button', { name: 'Лицо 2' });
    const body = () => screen.queryByRole('img', { name: 'В полный рост: фото 1' });
    expect(body()).toBeInTheDocument();
    tap('Лицо 2');
    expect(body()).toBeNull();
    expect(screen.getByText('Прежнее фото убрано: на нём другое лицо.')).toBeInTheDocument();
    // One next step: the full height of the new face.
    expect(bright(DRAW_BODY)).toBe(true);
    expect(bright('Сохранить')).toBe(false);
    tap('Вернуть');
    expect(body()).toBeInTheDocument();
    expect(screen.queryByText(/Прежнее фото убрано/)).toBeNull();
    expect(bright('Сохранить')).toBe(true);
    // The next face, then the old one again: his full height comes with him.
    tap('Лицо 3');
    expect(body()).toBeNull();
    tap('Сделать главным: Лицо: фото 1');
    expect(body()).toBeInTheDocument();
    tap('Лицо 3');
    tap('Сохранить');
    expect(await screen.findByText('Готово: Лена')).toBeInTheDocument();
    const deleted = studio.calls.filter(({ route }) => route.startsWith('DELETE ')).map(({ route }) => route);
    expect(deleted).toEqual([`DELETE ${BASE}/character-references/${reference(2, 'FULL_BODY').id}`]);
  });

  it('knows from which face a saved full height was drawn (ru)', async () => {
    studio = new Studio();
    const [one, two] = studio.round(4, { status: 'SUCCEEDED' });
    const photo = (n: number, kind: 'FACE_FRONT' | 'FULL_BODY', jobId: string, isPrimary: boolean) => {
      const made = reference(n, kind, { generationJobId: jobId, isPrimary });
      return { ...made, asset: { ...made.asset, id: Studio.pictureOf(jobId) } };
    };
    const [drawn] = studio.round(2, { status: 'SUCCEEDED' }, [
      { references: [{ assetId: Studio.pictureOf(two!.id), kind: 'FACE_FRONT' }] },
    ]);
    studio.references = [
      photo(1, 'FACE_FRONT', one!.id, false),
      photo(2, 'FACE_FRONT', two!.id, true),
      photo(3, 'FULL_BODY', drawn!.id, true),
    ];
    await openLena({});
    const body = () => screen.queryByRole('img', { name: 'В полный рост: фото 1' });
    expect(body()).toBeInTheDocument();
    await waitFor(() =>
      expect(studio.calls.some(({ route }) => route === `GET /api/v1/ai/jobs/${drawn!.id}`)).toBe(true),
    );
    await screen.findByRole('button', { name: 'Лицо 1' });
    tap('Сделать главным: Лицо: фото 1');
    expect(body()).toBeNull();
    tap('Сделать главным: Лицо: фото 2');
    expect(body()).toBeInTheDocument();
  });

  it('sets aside a full height that was there before any face (ru)', async () => {
    studio = new Studio();
    studio.round(4, { status: 'SUCCEEDED' });
    studio.references = [reference(2, 'FULL_BODY', { createdAt: '2026-12-01T10:00:00.000Z' })];
    await openLena({});
    await screen.findByRole('button', { name: 'Лицо 2' });
    const body = () => screen.queryByRole('img', { name: 'В полный рост: фото 1' });
    expect(body()).toBeInTheDocument();
    tap('Лицо 2');
    expect(body()).toBeNull();
    expect(screen.getByText('Прежнее фото убрано: на нём другое лицо.')).toBeInTheDocument();
    // Without a face nobody else stands there any more.
    tap('Убрать: Лицо: фото 1');
    expect(body()).toBeInTheDocument();
    tap('Лицо 3');
    expect(body()).toBeNull();
    tap('Сохранить');
    expect(await screen.findByText('Готово: Лена')).toBeInTheDocument();
    const deleted = studio.calls.filter(({ route }) => route.startsWith('DELETE ')).map(({ route }) => route);
    expect(deleted).toEqual([`DELETE ${BASE}/character-references/${reference(2, 'FULL_BODY').id}`]);
  });

  it('sets aside a full height of a face that was taken away before the next one came (ru)', async () => {
    studio = new Studio();
    const [one] = studio.round(4, { status: 'SUCCEEDED' });
    const [drawn] = studio.round(2, { status: 'SUCCEEDED' }, [
      { references: [{ assetId: Studio.pictureOf(one!.id), kind: 'FACE_FRONT' }] },
    ]);
    const photo = (n: number, kind: 'FACE_FRONT' | 'FULL_BODY', jobId: string) => {
      const made = reference(n, kind, { generationJobId: jobId, createdAt: '2026-12-24T12:00:00.000Z' });
      return { ...made, asset: { ...made.asset, id: Studio.pictureOf(jobId) } };
    };
    studio.references = [photo(1, 'FACE_FRONT', one!.id), photo(3, 'FULL_BODY', drawn!.id)];
    await openLena({});
    const body = () => screen.queryByRole('img', { name: 'В полный рост: фото 1' });
    await waitFor(() =>
      expect(studio.calls.some(({ route }) => route === `GET /api/v1/ai/jobs/${drawn!.id}`)).toBe(true),
    );
    tap('Убрать: Лицо: фото 1');
    expect(body()).toBeInTheDocument();
    fireEvent.click(within(screen.getByTestId('actor-face')).getByRole('button', { name: /Из кадров/ }));
    fireEvent.click((await screen.findAllByRole('button', { name: /^Взять/ }))[1]!);
    await waitFor(() => expect(body()).toBeNull());
    expect(screen.getByText('Прежнее фото убрано: на нём другое лицо.')).toBeInTheDocument();
    tap('Вернуть');
    expect(body()).toBeInTheDocument();
  });

  it('asks the short questions again when the first round was stopped (ru)', async () => {
    studio = new Studio();
    await newActor('Женщина, 30 лет');
    expect(screen.getByTestId('actor-ask')).toHaveTextContent('Какие волосы?');
    tap(DRAW);
    await screen.findByText('Рисую 1 из 4');
    expect(screen.queryByTestId('actor-ask')).toBeNull();
    tap('Остановить');
    await screen.findByRole('button', { name: DRAW });
    expect(screen.getByTestId('actor-ask')).toHaveTextContent('Какие волосы?');
  });

  it('says once that the program for pictures is off (ru)', async () => {
    studio = new Studio();
    studio.models = [klein({ eligible: false, exclusionReasons: ['PROVIDER_NOT_CONFIGURED'] })];
    studio.round(4, {
      status: 'FAILED_NEEDS_REVIEW',
      errorClass: 'TRANSIENT',
      errorMessage: 'ComfyUI не запущен',
    });
    await openLena();
    expect(await screen.findByTestId('actor-draw-off')).toBeInTheDocument();
    expect(screen.getByTestId('actor-draw-face').textContent).toBe(
      'Программа для картинок выключена. Загрузите фото.Проверить ещё раз',
    );
    // Nothing to choose and nothing to draw: the bright button is the one that works.
    expect(bright('Сохранить')).toBe(true);
  });

  it('is quiet for an actor who has his photos: no old pictures, nothing bright but «Сохранить» (ru)', async () => {
    studio = new Studio();
    studio.round(4, { status: 'SUCCEEDED' });
    const later = { createdAt: '2026-12-24T12:00:00.000Z' };
    studio.references = [reference(1, 'FACE_FRONT', later), reference(2, 'FULL_BODY', later)];
    await openLena({});
    expect(await screen.findByRole('button', { name: DRAW })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Лицо \d/ })).toBeNull();
    expect(screen.queryByTestId('actor-ask')).toBeNull();
    expect(bright(DRAW)).toBe(false);
    expect(bright('Сохранить')).toBe(true);
  });

  it('says on the card that faces wait for him, and offers no drawing to those who may not start it (ru)', async () => {
    studio = new Studio();
    studio.round(4, { status: 'SUCCEEDED' });
    studio.round(4, { characterId: AREN_ID });
    studio.actors = [
      actor({ mainReferences: [] }),
      actor({ id: AREN_ID, name: 'Арен', mainReferences: [] }),
      actor({ id: uuid(900), name: 'Вера', mainReferences: [] }),
    ];
    const first = show();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Лена/ })).toHaveTextContent('Выберите лицо'),
    );
    expect(screen.getByRole('button', { name: /Арен/ })).toHaveTextContent('Лица рисуются');
    expect(screen.getByRole('button', { name: /Вера/ })).toHaveTextContent('Добавьте фото');
    first.unmount();
    studio.calls.length = 0;
    show({ permissions: ['studio.project.read', 'studio.project.edit'] });
    fireEvent.click(await screen.findByRole('button', { name: /Лена/ }));
    await screen.findByTestId('actor-face');
    expect(screen.queryByTestId('actor-draw-face')).toBeNull();
    expect(studio.calls.some(({ route }) => route.includes('/ai/jobs'))).toBe(false);
  });
});
