/**
 * One prompt becomes the shots of one clip (docs/design/ONE_PROMPT.md 1 and 6.3): what is on the cards, on the button, in the
 * question about the price and in the start is one and the same request, however he films it and however fast he presses.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { AiJobItem, GenerationSettings, Shot } from '@platform/contracts';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AREN_ID, actor, reference, uuid } from '@/features/studio-actors/testing';
import freshA from '../../../../../packages/contracts/test/one-prompt.fresh-a.json';
import freshB from '../../../../../packages/contracts/test/one-prompt.fresh-b.json';
import { json, stubApi, type Call } from '../../../test/network';
import { Composer, type ComposerApply } from './Composer';
import { sessionDraft } from './draft';
import { valuesFromJobInput } from './logic';
import {
  BRIDGE,
  CAR,
  DOORS,
  HIS_PROMPT,
  PROJECT_ID,
  SHOT_ID,
  falOption,
  job,
  modelOptions,
  openMore,
  option,
  page,
  paidEstimate,
  renderStudio,
  shot,
} from './testing';

type Input = AiJobItem['input'] & { prompt: string; settings: GenerationSettings };
const JOBS = 'POST /api/v1/ai/jobs';
const ESTIMATES = 'POST /api/v1/ai/estimates';
const SAVE = `PUT /api/v1/studio/shots/${SHOT_ID}/prompt`;
const START = `POST /api/v1/studio/shots/${SHOT_ID}/generate`;

/** The text for his prompt, as the specification has it. */
const SPECIFIED = /```text\n([\s\S]*?)\n```/.exec(
  readFileSync(path.join(process.cwd(), '../../docs/design/ONE_PROMPT.md'), 'utf8').replaceAll('\r', ''),
)![1]!;

const itemsOf = ({ body }: Call) => (body as { items: AiJobItem[] }).items;
const inputOf = (call: Call) => itemsOf(call)[0]!.input as Input;
/** 480p at fal.ai: 0.025 $ a second, as on the price list. */
const priceOf = ({ settings }: Input) =>
  paidEstimate(
    { totalMicrosUsd: settings.durationSec! * 25_000 * (settings.count ?? 1) },
    { seconds: settings.durationSec! },
  );

function server({ free = false, actors = [actor()] } = {}) {
  const calls = stubApi((call) => {
    const { route, body } = call;
    if (route.startsWith('GET /api/v1/ai/models')) return json(modelOptions([free ? option() : falOption()]));
    if (route.startsWith(`GET /api/v1/studio/projects/${PROJECT_ID}/characters`)) return json(page(actors));
    if (route === ESTIMATES) return json(priceOf(inputOf(call)));
    if (route === SAVE) return json(shot(body as Partial<Shot>));
    if (route === JOBS || route === START) {
      if ((body as { estimateToken?: string }).estimateToken) {
        return json({ outcome: 'STARTED', jobs: [job()], result: null });
      }
      return json({
        outcome: 'ESTIMATE',
        estimate: route === JOBS ? priceOf(inputOf(call)) : paidEstimate(),
      });
    }
    return undefined;
  });
  const of = (route: string) => calls.filter((call) => call.route === route);
  return {
    of,
    /** Asks for the price, says yes, and gives both bodies: the priced one and the started one. */
    buy: async () => {
      fireEvent.click(generate());
      const dialog = await screen.findByTestId('studio-cost-dialog');
      fireEvent.click(await within(dialog).findByRole('button', { name: /^Создать за/ }));
      await waitFor(() => expect(of(JOBS)).toHaveLength(2));
      const [priced, started] = of(JOBS) as [Call, Call];
      expect(itemsOf(started)).toEqual(itemsOf(priced));
      return { input: inputOf(started), dialog };
    },
  };
}

const sandbox = { kind: 'sandbox' as const, projectId: PROJECT_ID };
const open = (props: Partial<Parameters<typeof Composer>[0]> = {}) =>
  renderStudio(<Composer context={sandbox} {...props} />, { segment: 'ru' });
const onBoard = (change: Partial<Shot>) => ({
  context: { kind: 'shot' as const, projectId: PROJECT_ID, shot: shot(change) },
});
const generate = () => screen.getByTestId('studio-generate');
const prompt = () => screen.getByTestId('studio-prompt') as HTMLTextAreaElement;
const write = (text: string) => fireEvent.change(prompt(), { target: { value: text } });
const isThere = () => waitFor(() => expect(generate()).toHaveTextContent('≈'));
const cards = () => screen.getAllByTestId('studio-shot');
const newCards = async (n: number) => {
  await waitFor(
    () => {
      expect(cards()).toHaveLength(n);
      expect(screen.getByTestId('studio-shots')).not.toHaveAttribute('aria-busy');
    },
    { timeout: 5000 },
  );
};
const openCard = (n: number) => fireEvent.click(within(cards()[n - 1]!).getAllByRole('button')[0]!);
const chip = (testId: string) => within(screen.getByTestId(testId)).getByRole('radio');
const pickActor = async (name: string) =>
  fireEvent.click(await within(await screen.findByTestId('studio-actors')).findByRole('button', { name }));
const lengthChips = () => screen.queryByTestId('studio-seconds-5');
const messages = () => screen.queryAllByTestId('studio-shots-message').map((one) => one.dataset.message);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('one prompt in the clip form', () => {
  it('shows the three shots of his prompt with their price, and starts exactly one job with them', async () => {
    const { of, buy } = server();
    const onSubmitted = vi.fn();
    open({ onSubmitted });
    await isThere();
    write(HIS_PROMPT);
    await newCards(3);
    expect(screen.getByTestId('studio-shots-sum')).toHaveTextContent('3 кадра · 11 с');
    expect(generate()).toHaveTextContent('Создать · ≈ 0,28 $');
    // The sum of the cards is the length; the quality is still his.
    expect(lengthChips()).toBeNull();
    expect(chip('studio-resolution-480p')).toBeChecked();
    expect(prompt().value).toBe(HIS_PROMPT);

    await waitFor(() => expect(generate()).toBeEnabled());
    const { input, dialog } = await buy();
    expect(dialog).toHaveTextContent('Создать за 0,275 $?');
    expect(input.prompt).toBe(SPECIFIED);
    expect(input.settings).toMatchObject({ durationSec: 11, count: 1 });
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledTimes(1));
    // The price on the button was asked for the same body.
    expect(itemsOf(of(ESTIMATES).at(-1)!)).toEqual(itemsOf(of(JOBS)[0]!));
    expect(of(JOBS)).toHaveLength(2);
  });

  it.each([
    ['shots', 7, 'Создать · ≈ 0,18 $', 'Shot 1 (0:00–0:04)'],
    ['story', 7, 'Создать · ≈ 0,18 $', 'film this story in its own order'],
    ['single', 5, 'Создать · ≈ 0,13 $', 'One continuous shot, no cuts.'],
  ])('prices and sends the same request when it is filmed as %s', async (how, seconds, label, words) => {
    const { of, buy } = server();
    open();
    await isThere();
    write(BRIDGE);
    await newCards(2);
    openMore();
    fireEvent.click(chip(`studio-how-${how}`));
    expect(generate()).toHaveTextContent(label);
    expect(lengthChips() === null).toBe(how !== 'single');
    expect(screen.queryByTestId('studio-seconds') === null).toBe(how !== 'single');
    // What is shown as the text for the model is the text that is sent.
    const shown = screen.getByTestId('studio-sent').querySelector('p')!.textContent;
    const { input } = await buy();
    expect(input.prompt).toBe(shown);
    expect(input.prompt).toContain(words);
    expect(input.settings).toMatchObject({ durationSec: seconds, onePrompt: { text: BRIDGE, how } });
    expect(itemsOf(of(ESTIMATES).at(-1) ?? of(JOBS)[0]!)).toEqual(itemsOf(of(JOBS)[0]!));
  });

  /** Prompts of other people that nobody had in mind when the rules were written. */
  it.each([
    ['n05', 'from ChatGPT, sure, of the length it asks for', 5, null, '0,45'],
    ['n03', 'with lines', 4, null, '0,40'],
    ['n12', 'in Russian', 6, null, '0,53'],
    ['n20', 'in both languages', 5, null, '0,43'],
    ['n17', 'in Latin letters, unsure', 1, 'story', '0,48'],
    ['n25', 'with a dialogue, unsure', 1, 'story', '0,58'],
    ['n36', 'longer than fits, unsure', 1, 'story', '1,13'],
    ['n09', 'one moment', 0, null, '0,13'],
    ['n14', 'one take asked for', 0, null, '0,13'],
    ['n02', 'one moment with a negative tail', 0, null, '0,13'],
  ] as const)('shows %s (%s) before the price, and sells what it shows', async (id, _kind, n, how, price) => {
    const { of, buy } = server();
    open();
    await isThere();
    const text = [...freshA, ...freshB].find((one) => one.id === id)!.prompt;
    write(text);
    if (n > 0) await newCards(n);
    await waitFor(() => expect(generate()).toHaveTextContent(`Создать · ≈ ${price} $`), { timeout: 5000 });
    if (n === 0) {
      expect(screen.queryByTestId('studio-shots')).toBeNull();
      expect(lengthChips()).toBeInTheDocument();
    }
    if (n > 0) expect(screen.getByTestId('studio-shots').dataset.how).toBe(how ?? 'shots');
    const seen = screen
      .queryAllByTestId('studio-shot')
      // The outside view of the studio has a short name on its card.
      .filter((card) => !card.textContent!.includes('добавила студия'))
      .map((card) => [...card.querySelectorAll('[dir="auto"]')].map((one) => one.textContent!));
    const { input, dialog } = await buy();
    // The dialog covers the cards on a phone, so it says what they say.
    if (n > 0) expect(dialog).toHaveTextContent(screen.getByTestId('studio-shots-sum').textContent!);
    expect(prompt().value).toBe(text);
    if (input.prompt !== text) expect(input.settings.onePrompt!.text).toBe(text);
    // What a card says is in the text that is paid for, and a whole text loses no word.
    if (how === null)
      for (const words of seen.flat())
        expect(input.prompt).toContain(words.replace(/^[^:]{0,40}: |^— /u, ''));
    else expect(input.prompt).toContain(input.settings.onePrompt!.plan!.story);
    expect(input.prompt).not.toMatch(/negative prompt/i);
    // The price on the button is asked for the same body.
    await waitFor(() => expect(of(ESTIMATES).map(itemsOf).at(-1)).toEqual(itemsOf(of(JOBS)[0]!)), {
      timeout: 3000,
    });
  });

  it('puts two actors of the series into his prompt under their own names', async () => {
    const actors = [
      actor({ name: 'Алекс' }),
      actor({
        id: AREN_ID,
        name: 'София',
        mainReferences: [reference(3, 'FACE_FRONT'), reference(4, 'FULL_BODY')],
      }),
    ];
    const { buy } = server({ actors });
    open();
    await isThere();
    await pickActor('Алекс');
    await pickActor('София');
    write(HIS_PROMPT);
    await newCards(3);
    // He has a face now. Nobody of the text is left for her, and that is said before her photos are paid for.
    await waitFor(() => expect(messages()).toEqual(['idle-actor']));
    expect(screen.getByTestId('studio-shots-message')).toHaveTextContent('В тексте нет роли: София');
    expect(generate()).toHaveTextContent('Создать · ≈ 0,28 $');
    const { input, dialog } = await buy();
    expect(dialog).toHaveTextContent('Алекс');
    expect(input.prompt.split('\n\n')[0]).toMatch(
      /^Image 1 is Алекс, face\. Image 2 is Алекс, full body and costume\. Image 3 is София, face\./,
    );
    expect(input.prompt).toContain('Алекс’s expression changes');
    // The pictures decide how he looks, and the first shot shows nobody.
    expect(input.prompt).not.toContain('hazel-green');
    expect(input.prompt).toContain('No people in this shot.');
    expect(input.references).toHaveLength(4);
    expect(input.settings.onePrompt!.text).toBe(HIS_PROMPT);
  });

  it('does not ask for an actor when the chosen ones have other names than the text', async () => {
    server({ actors: [actor(), actor({ id: AREN_ID, name: 'Марк' })] });
    open();
    await isThere();
    write(BRIDGE.replace('She throws', 'Omar comes. She throws'));
    await waitFor(() => expect(messages()).toEqual(['no-photo']), { timeout: 5000 });
    await pickActor('Лена');
    expect(messages()).toEqual(['no-photo']);
    await pickActor('Марк');
    expect(messages()).toEqual([]);
  });

  it('keeps a changed card when he types on and presses at once', async () => {
    const { of, buy } = server();
    open();
    await isThere();
    write(CAR);
    await newCards(3);
    openCard(2);
    fireEvent.click(chip('studio-shot-seconds-8'));
    fireEvent.change(screen.getByTestId('studio-shot-action'), { target: { value: 'Anna reads the note' } });
    openCard(1);
    fireEvent.change(screen.getByTestId('studio-shot-action'), { target: { value: 'A car in the fog' } });
    const text = `${CAR} The rain stops.`;
    write(text);
    expect(generate().textContent).toBe('Создать');
    const { input } = await buy();
    expect(input.settings.onePrompt).toMatchObject({ text, how: 'shots' });
    expect(input.prompt).toContain('Anna reads the note.');
    expect(input.prompt).toContain('A car in the fog.');
    expect(input.prompt).toMatch(/Shot 4 .*rain stops/);
    expect(input.settings.durationSec).toBe(17);
    expect(cards()).toHaveLength(4);
    expect(generate()).toHaveTextContent('≈ 0,43 $');
    expect(of(JOBS)).toHaveLength(2);
  });

  it('takes the newest words when he types and presses at once, and never names the old price', async () => {
    const { buy } = server();
    open();
    await isThere();
    write(BRIDGE);
    await newCards(2);
    expect(generate()).toHaveTextContent('≈ 0,18 $');
    write(CAR);
    // The cards of the old words are still there, grey, and the button names no price.
    expect(cards()).toHaveLength(2);
    expect(screen.getByTestId('studio-shots')).toHaveAttribute('aria-busy', 'true');
    expect(generate().textContent).toBe('Создать');
    expect(generate()).toBeEnabled();
    const { input, dialog } = await buy();
    expect(dialog).toHaveTextContent('Создать за 0,25 $?');
    expect(input.settings).toMatchObject({ durationSec: 10, onePrompt: { text: CAR, how: 'shots' } });
    expect(cards()).toHaveLength(3);
    expect(generate()).toHaveTextContent('≈ 0,25 $');
  });

  it.each(['shots', 'story', 'single'])(
    'prices and starts the words of the last key when it is filmed as %s and pressed at once',
    async (how) => {
      const { of, buy } = server();
      open();
      await isThere();
      write(BRIDGE);
      await newCards(2);
      openMore();
      fireEvent.click(chip(`studio-how-${how}`));
      const text = `${BRIDGE} The rain stops.`;
      write(text);
      expect(generate().textContent).toBe('Создать');
      const { input, dialog } = await buy();
      expect(input.settings.onePrompt).toMatchObject({ text, how });
      expect(input.prompt).toContain('rain stops');
      const price = (input.settings.durationSec! * 0.025).toFixed(3).replace(/0+$/, '').replace('.', ',');
      expect(dialog).toHaveTextContent(`Создать за ${price} $?`);
      // Once he stops typing, the button is priced with the same body.
      await waitFor(() => expect(of(ESTIMATES).map(itemsOf).at(-1)).toEqual(itemsOf(of(JOBS)[1]!)), {
        timeout: 3000,
      });
    },
  );

  it('pressed on words that show a child starts nothing and says why', async () => {
    const { of } = server();
    open();
    await isThere();
    write(BRIDGE);
    await newCards(2);
    write('A boy opens the door. He runs into the garden and laughs.');
    fireEvent.click(generate());
    expect(messages()).toEqual(['child']);
    expect(generate()).toBeDisabled();
    expect(screen.queryByTestId('studio-generate-blockers')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(of(JOBS)).toEqual([]);
    expect(of(ESTIMATES).map((call) => inputOf(call).settings.onePrompt?.text)).not.toContain(prompt().value);
  });

  it('sends every word of a text that the rules doubt, and shows the shots when he asks', async () => {
    const { buy } = server();
    open();
    await isThere();
    write(DOORS);
    await newCards(1);
    expect(cards()[0]).toHaveTextContent('Весь ваш текст · на кадры разделит модель');
    fireEvent.click(screen.getByTestId('studio-shots-how'));
    await newCards(3);
    expect(messages()).toEqual(['unsure-shots']);
    fireEvent.click(screen.getByTestId('studio-shots-how'));
    await newCards(1);
    const { input } = await buy();
    expect(input.prompt).toContain(DOORS);
  });

  it('follows every change of a card with the price, and brings the first cards back', async () => {
    const { buy } = server();
    open();
    await isThere();
    write(CAR);
    await newCards(3);
    expect(screen.queryByTestId('studio-shots-undo')).toBeNull();
    openCard(2);
    fireEvent.click(chip('studio-shot-seconds-8'));
    expect(generate()).toHaveTextContent('≈ 0,35 $');
    fireEvent.change(screen.getByTestId('studio-shot-action'), { target: { value: 'Anna reads the note' } });
    openCard(1);
    fireEvent.click(screen.getByTestId('studio-shot-remove'));
    await newCards(2);
    expect(generate()).toHaveTextContent('≈ 0,28 $');
    // He goes on typing, and his changes stay.
    write(`${CAR} The rain stops.`);
    await newCards(3);
    expect(cards()[0]).toHaveTextContent('Anna reads the note');
    fireEvent.click(screen.getByTestId('studio-shots-undo'));
    await newCards(4);
    expect(screen.queryByTestId('studio-shots-undo')).toBeNull();
    write(CAR);
    await newCards(3);
    const { input } = await buy();
    expect(input.settings.durationSec).toBe(10);
    expect(input.prompt).not.toContain('reads the note');
  });

  it('stops a clip that is too long until a card is shorter, and says it once', async () => {
    server();
    open();
    await isThere();
    write(Array.from({ length: 18 }, (_, i) => `Anna opens door number ${i + 1}.`).join(' '));
    // It begins as his whole text, which always fits.
    await newCards(1);
    expect(messages()).toEqual(['squeezed']);
    expect(screen.getByTestId('studio-shots-sum')).toHaveTextContent('45 с');
    await waitFor(() => expect(generate()).toBeEnabled());
    fireEvent.click(screen.getByTestId('studio-shots-how'));
    await newCards(18);
    expect(messages()).toEqual(['too-long']);
    expect(generate()).toBeDisabled();
    expect(screen.queryByTestId('studio-generate-blockers')).toBeNull();
    for (let n = 0; n < 3; n += 1) {
      openCard(1);
      fireEvent.click(screen.getByTestId('studio-shot-remove'));
    }
    await newCards(15);
    expect(messages()).not.toContain('too-long');
    await waitFor(() => expect(generate()).toBeEnabled());
    fireEvent.click(screen.getByTestId('studio-shots-undo'));
    await newCards(18);
    fireEvent.click(screen.getByTestId('studio-shots-fit'));
    await newCards(1);
    await waitFor(() => expect(generate()).toBeEnabled());
  });

  it('asks whom an actor plays before anything is paid, and sends the answer', async () => {
    const { of, buy } = server({ actors: [actor(), actor({ id: AREN_ID, name: 'Вера' })] });
    open();
    await isThere();
    await pickActor('Лена');
    await pickActor('Вера');
    write('Anna sits in a cafe at night. Max walks in. Anna stands up and leaves. Max cries.');
    await waitFor(() => expect(messages()).toEqual(['who-plays']), { timeout: 5000 });
    expect(generate()).toBeDisabled();
    expect(of(ESTIMATES)).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Anna' }));
    expect(screen.getByTestId('studio-shots-message')).toHaveTextContent('Кого играет Вера?');
    fireEvent.click(screen.getByRole('button', { name: 'Никого' }));
    expect(messages()).toEqual(['idle-actor']);
    await waitFor(() => expect(generate()).toBeEnabled());
    const { input } = await buy();
    expect(input.prompt).toMatch(/Лена/);
    expect(input.prompt).not.toMatch(/Anna/);
    expect(input.settings.onePrompt!.plan!.cast).toEqual([
      { actor: 'Лена', name: 'Anna' },
      { actor: 'Вера', name: null },
    ]);
  });

  it('makes the field with his text low once its cards are there, and leaves it alone while he types', async () => {
    server();
    open();
    await isThere();
    write(BRIDGE);
    expect(prompt()).toHaveClass('max-h-64');
    await newCards(2);
    expect(prompt()).toHaveClass('max-h-28');
    write(`${BRIDGE}!`);
    expect(prompt()).toHaveClass('max-h-64', 'not-focus:max-h-28');
  });

  it('says one thing about a text at a time', async () => {
    server();
    open();
    await isThere();
    // Russian words: the note about the language goes before the missing photo.
    write('Лена стоит у окна ночью. Она берёт телефон. Она улыбается.');
    await newCards(2);
    expect(screen.getByTestId('studio-cloud-cyrillic')).toBeInTheDocument();
    expect(messages()).toEqual([]);
    write(BRIDGE);
    await newCards(2);
    await waitFor(() => expect(messages()).toEqual(['no-photo']));
    expect(screen.queryByTestId('studio-cloud-cyrillic')).toBeNull();
    // The message leads to the actors.
    fireEvent.click(await screen.findByTestId('studio-shots-answer'));
    await waitFor(() =>
      expect(screen.getByTestId('studio-actors')).toContainElement(document.activeElement as HTMLElement),
    );
    write(`${BRIDGE} "Goodbye."`);
    await newCards(3);
    expect(messages()).toEqual(['who-speaks']);
  });

  it('sells no script as a clip before he says so, and hands its text to the series', async () => {
    const { of } = server();
    const onScript = vi.fn();
    open({ onScript });
    await isThere();
    const script =
      'INT. KITCHEN - NIGHT\nVera stands at the window.\nINT. HALL - NIGHT\nVera opens the door.';
    write(script);
    await waitFor(() => expect(messages()).toEqual(['script']), { timeout: 5000 });
    expect(screen.queryByTestId('studio-shots')).toBeNull();
    expect(generate()).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Снять сериал по сценарию' }));
    expect(onScript).toHaveBeenCalledExactlyOnceWith(script);
    fireEvent.click(screen.getByRole('button', { name: 'Всё равно снять клип' }));
    expect(messages()).toEqual([]);
    expect(prompt()).toHaveFocus();
    expect(lengthChips()).toBeInTheDocument();
    await waitFor(() => expect(inputOf(of(ESTIMATES).at(-1)!).prompt).toBe(script), { timeout: 3000 });
    await waitFor(() => expect(generate()).toBeEnabled());
  });

  it('takes a very long text as before', async () => {
    const { of } = server();
    open();
    await isThere();
    const long = `${BRIDGE} `.repeat(60).trim();
    write(long);
    await waitFor(() => expect(messages()).toEqual([]), { timeout: 5000 });
    await waitFor(() => expect(inputOf(of(ESTIMATES).at(-1)!).prompt).toBe(long), { timeout: 3000 });
    expect(inputOf(of(ESTIMATES).at(-1)!).settings).not.toHaveProperty('onePrompt');
  });

  it('gives the free model his text as before', async () => {
    const { of } = server({ free: true });
    open();
    await waitFor(() => expect(screen.getByTestId('studio-frames-73')).toBeInTheDocument());
    write(HIS_PROMPT);
    await waitFor(() => expect(of(ESTIMATES)).not.toEqual([]), { timeout: 3000 });
    const { prompt: sent, settings } = inputOf(of(ESTIMATES).at(-1)!);
    expect(sent.startsWith(HIS_PROMPT)).toBe(true);
    expect(settings).not.toHaveProperty('onePrompt');
    expect(screen.queryByTestId('studio-shots')).toBeNull();
    openMore();
    expect(screen.queryByTestId('studio-how-shots')).toBeNull();
    expect(screen.queryByTestId('studio-sent')).toBeNull();
  });
});

describe('the cards come back', () => {
  const longer = async () => {
    openCard(2);
    fireEvent.click(chip('studio-shot-seconds-8'));
    expect(screen.getByTestId('studio-shots-sum')).toHaveTextContent('3 кадра · 14 с');
  };

  it('after a reload, with the actors', async () => {
    server();
    const draft = () => sessionDraft('person-1', PROJECT_ID);
    const first = open({ draft: draft() });
    await isThere();
    await pickActor('Лена');
    write(CAR);
    await newCards(3);
    await longer();
    first.unmount();
    open({ draft: draft() });
    await newCards(3);
    expect(prompt().value).toBe(CAR);
    expect(screen.getByTestId('studio-shots-sum')).toHaveTextContent('3 кадра · 14 с');
    expect(screen.getByTestId('studio-shots-undo')).toBeInTheDocument();
    expect(
      await within(await screen.findByTestId('studio-actors')).findByRole('button', { name: 'Лена' }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('after a reload in the middle of a word, with the last key and what he changed', async () => {
    const { buy } = server();
    const draft = () => sessionDraft('person-1', PROJECT_ID);
    const first = open({ draft: draft() });
    await isThere();
    write(CAR);
    await newCards(3);
    await longer();
    const text = `${CAR} The rain stops.`;
    write(text);
    first.unmount();
    open({ draft: draft() });
    expect(prompt().value).toBe(text);
    await newCards(4);
    expect(screen.getByTestId('studio-shots-sum')).toHaveTextContent('4 кадра · 17 с');
    await waitFor(() => expect(generate()).toBeEnabled());
    const { input } = await buy();
    expect(input.settings).toMatchObject({ durationSec: 17, onePrompt: { text, how: 'shots' } });
  });

  it('with «Повторить настройки», and a reshoot says once what was wrong', async () => {
    const { of, buy } = server();
    const first = open();
    await isThere();
    await pickActor('Лена');
    write(CAR);
    await newCards(3);
    await longer();
    const { input } = await buy();
    first.unmount();

    const repeated = valuesFromJobInput(input, 'VIDEO_GENERATION', falOption().modelId);
    const apply: ComposerApply = { nonce: 1, values: { ...repeated, rejects: ['newPerson'] } };
    const { of: again, buy: reshoot } = server();
    open({ apply });
    await newCards(3);
    expect(prompt().value).toBe(CAR);
    expect(screen.getByTestId('studio-shots-sum')).toHaveTextContent('3 кадра · 14 с');
    const words = 'Each person stays the same after every cut';
    expect(screen.getByTestId('studio-instruction')).toHaveTextContent(words);
    openMore();
    expect(screen.getByTestId('studio-sent')).toHaveTextContent(words);
    const { input: second } = await reshoot();
    expect(second.prompt.startsWith(`${input.prompt} ${words}`)).toBe(true);
    expect(second.prompt.split(words)).toHaveLength(2);
    expect(second.references).toEqual([
      { assetId: uuid(8001), kind: 'FACE_FRONT' },
      { assetId: uuid(8002), kind: 'FULL_BODY' },
    ]);
    // Said once: the next take of the form is a new one.
    await waitFor(() => expect(screen.queryByTestId('studio-instruction')).toBeNull());
    expect([of(JOBS).length, again(JOBS).length]).toEqual([2, 2]);
  });
});

describe('a shot of the board', () => {
  it('is one planned moment: nothing is divided by itself, and opening it saves nothing', async () => {
    const { of } = server();
    const { unmount } = open(onBoard({ prompt: BRIDGE, durationMs: 6000 }));
    await isThere();
    openMore();
    await waitFor(() => expect(chip('studio-how-single')).toBeChecked(), { timeout: 5000 });
    expect(screen.queryByTestId('studio-shots')).toBeNull();
    expect(screen.getByTestId('studio-seconds-6')).toBeInTheDocument();
    expect(generate()).toHaveTextContent('≈ 0,15 $');
    unmount();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(of(SAVE)).toEqual([]);
  });

  it('has the choice only while its text holds several moments', async () => {
    server();
    open(onBoard({ prompt: 'Anna throws a ring into the river, and the rain gets heavier.' }));
    await isThere();
    openMore();
    write(BRIDGE);
    await waitFor(() => expect(chip('studio-how-single')).toBeChecked(), { timeout: 5000 });
    write('Anna throws a ring.');
    expect(screen.queryByTestId('studio-how-single')).toBeNull();
  });

  it('saves the cards that he chose with the shot, reads them back and starts them', async () => {
    const { of } = server();
    const { unmount } = open(onBoard({ prompt: BRIDGE }));
    await isThere();
    openMore();
    await waitFor(() => expect(screen.getByTestId('studio-how-shots')).toBeInTheDocument(), {
      timeout: 5000,
    });
    fireEvent.click(chip('studio-how-shots'));
    await newCards(2);
    openCard(2);
    fireEvent.click(chip('studio-shot-seconds-6'));
    unmount();
    await waitFor(() => expect(of(SAVE)).toHaveLength(1));
    const stored = of(SAVE)[0]!.body as Pick<Shot, 'prompt' | 'settings'>;
    expect(stored.settings).toMatchObject({ durationSec: 10, onePrompt: { text: BRIDGE, how: 'shots' } });

    open({
      ...onBoard(stored),
      apply: { nonce: 1, values: { rejects: ['newPerson'] } },
    });
    await newCards(2);
    expect(prompt().value).toBe(BRIDGE);
    expect(screen.getByTestId('studio-shots-sum')).toHaveTextContent('2 кадра · 10 с');
    await waitFor(() => expect(generate()).toBeEnabled());
    fireEvent.click(generate());
    fireEvent.click(
      await within(await screen.findByTestId('studio-cost-dialog')).findByRole('button', {
        name: /^Создать за/,
      }),
    );
    await waitFor(() => expect(of(START)).toHaveLength(2));
    // The words of the reshoot go to the server on their own, and the stored text stays without them.
    expect(of(START)[1]!.body).toMatchObject({
      instruction: expect.stringMatching(/^Each person stays the same after every cut/),
    });
    for (const save of of(SAVE)) expect(save.body).toMatchObject(stored);
  });
});
