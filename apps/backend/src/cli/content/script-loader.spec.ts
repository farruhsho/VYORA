import { routes } from '@platform/contracts';
import { TestApp } from '../../../test/harness';
import { StoryScriptsService } from '../../modules/studio/story/story-scripts.service';
import { CONTENT_MODULES } from './content-cli.module';
import { DEMO_PRODUCER, demoDesk } from './demo-accounts';
import { Desk } from './desk';
import { loadScript, type ScriptRequest } from './script-loader';

jest.setTimeout(180_000);

let app: TestApp;
beforeAll(async () => {
  app = await TestApp.start({ imports: CONTENT_MODULES });
});
afterAll(() => app.close());

/** The command runs in a system context (`withContentApp`), and so does making its account. */
const producer = () => app.asSystem(() => demoDesk(app.nest, DEMO_PRODUCER));

const TEXT = `ИНТ. БАССЕЙН — НОЧЬ
Вода стоит без движения.

ШОТ 01 · 5 с · деталь · Капля
Капля падает в воду.
ПРОМПТ: Vertical 9:16 cinematic photoreal scene. One drop falls into still water.

ШОТ 02 · 5 с · крупный · Лицо
Женщина тридцати лет смотрит на воду.
ПРОМПТ: Vertical 9:16 cinematic photoreal scene. A thirty-year-old woman looks at the water.

НАТ. ДВОР — РАССВЕТ
ШОТ 03 · 6 с · общий · Двор
ПРОМПТ: Vertical 9:16 cinematic photoreal scene. An empty yard at dawn.`;

const request = (change: Partial<ScriptRequest> = {}): ScriptRequest => ({
  text: TEXT,
  title: 'Четвёртая дорожка',
  languageCode: 'ru',
  episodeNumber: 1,
  ...change,
});
const rows = async () => {
  const { productionProject, episode, scriptVersion, scene, gateApproval } = app.prisma;
  return Promise.all(
    [productionProject, episode, scriptVersion, scene, gateApproval].map((table) =>
      (table as { count: () => Promise<number> }).count(),
    ),
  );
};

describe('a script from the command line', () => {
  it('names every unusable shot and writes nothing', async () => {
    const desk = await producer();
    const before = await rows();
    await expect(loadScript(desk, request({ text: 'ИНТ. ЗАЛ\nПусто.' }))).rejects.toThrow('has no shots');
    const bad = TEXT.replace('A thirty-year-old woman', 'A 15 year old girl').replace(
      /ПРОМПТ: [^\n]+yard at dawn\./,
      '',
    );
    await expect(loadScript(desk, request({ text: bad }))).rejects.toThrow(
      'Shot 02 is not allowed (MINORS)\nShot 03 has no prompt',
    );
    expect(await rows()).toEqual(before);
  });

  it('stops at G1, repeats nothing, and freezes a changed script as the next version', async () => {
    const desk = await producer();
    const first = await loadScript(desk, request());
    expect(first).toMatchObject({ version: 1, scenes: 2, shots: 3, seconds: 16, isNew: true });
    const { current, approvedVersion, draft } = await app
      .get(StoryScriptsService)
      .get(desk.actor, first.episodeId);
    expect([current?.status, approvedVersion, draft]).toEqual(['IN_REVIEW', null, null]);
    expect(current?.runtimeEstimateSec).toBe(16);

    const after = await rows();
    expect(await loadScript(desk, request())).toEqual({ ...first, isNew: false });
    expect(await rows()).toEqual(after);

    const next = await loadScript(desk, request({ text: TEXT.replace('Капля падает', 'Капля летит') }));
    expect(next).toEqual({ ...first, version: 2 });
  });

  it('does not put its old text on top of a version that a person made since', async () => {
    const desk = await producer();
    const loaded = await loadScript(desk, request({ title: 'Правка в студии' }));
    const scripts = app.get(StoryScriptsService);
    const { current } = await scripts.get(desk.actor, loaded.episodeId);
    const content = { ...current!.content, scenes: current!.content.scenes.slice(0, 1) };
    const { revision } = await scripts.saveDraft(desk.actor, loaded.episodeId, { content, revision: 0 });
    await desk.do(routes.studio.createScriptVersion, { revision }, (actor, body) =>
      scripts.freeze(actor, loaded.episodeId, body),
    );
    const before = await rows();
    await expect(loadScript(desk, request({ title: 'Правка в студии' }))).rejects.toThrow(
      'This text is version 1 already. Version 2 is newer',
    );
    expect(await rows()).toEqual(before);
  });

  it('recognises its own text when a long time of day is cut', async () => {
    const desk = await producer();
    const text = TEXT.replace('БАССЕЙН — НОЧЬ', 'БАССЕЙН — НОЧЬ, ДОЖДЬ, ЗА ЧАС ДО РАССВЕТА В ПОРТУ');
    const first = await loadScript(desk, request({ title: 'Длинное время', text }));
    expect(await loadScript(desk, request({ title: 'Длинное время', text }))).toEqual({
      ...first,
      isNew: false,
    });
  });

  it('leaves the open draft of a person alone', async () => {
    const desk = await producer();
    const loaded = await loadScript(desk, request({ title: 'Черновик' }));
    const scripts = app.get(StoryScriptsService);
    const { current } = await scripts.get(desk.actor, loaded.episodeId);
    const content = { ...current!.content, scenes: current!.content.scenes.slice(0, 1) };
    await scripts.saveDraft(desk.actor, loaded.episodeId, { content, revision: 0 });
    await expect(
      loadScript(desk, request({ title: 'Черновик', text: TEXT.replace('Капля падает', 'Капля летит') })),
    ).rejects.toThrow('has an open draft');
  });

  it('works for a real member of staff with the rights of that person', async () => {
    const creator = (await app.make.staff('creator')).user;
    const moderator = (await app.make.staff('moderator')).user;
    const own = await loadScript(await Desk.of(app.nest, creator.email!), request());
    expect(own.isNew).toBe(true);
    await expect(loadScript(await Desk.of(app.nest, moderator.email!), request())).rejects.toThrow(
      'may not do',
    );
  });
});
