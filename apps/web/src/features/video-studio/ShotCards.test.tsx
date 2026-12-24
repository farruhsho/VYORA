import * as tools from '@platform/contracts/dist/one-prompt';
import type { ClipPlan, FilmHow } from '@platform/contracts/dist/one-prompt';
import { fireEvent, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import corpus from '../../../../../packages/contracts/test/one-prompt.corpus.json';
import { renderApp } from '../../../test/render';
import { ClipMessageLine, ShotCards, ShotLines, type ShotCardsProps } from './ShotCards';

const planOf = (text: string): ClipPlan => {
  const division = tools.divide(text);
  if (division.kind !== 'film') throw new Error(`Nothing to divide: ${division.kind}`);
  return division.plan;
};
/** The prompt of the founder: a man in a black sedan in the night rain. */
const his = planOf(corpus.prompts.find(({ id }) => id === 'p01')!.prompt);
const spoken = planOf('Кухня ночью. Вера ставит чашку на стол. Марк говорит: «Уходи». Вера открывает дверь.');
/** A room of which nothing says how it looks from outside. */
const indoors = planOf(corpus.prompts.find(({ id }) => id === 'p15')!.prompt);
/** The same line, and nobody knows who says it. */
const without = (plan: ClipPlan): ClipPlan => {
  const shot = plan.shots.find(({ line }) => line)!;
  return tools.changeShot(plan, shot.id, { line: { ...shot.line!, speaker: null } });
};
const many = (n: number): ClipPlan => ({
  ...his,
  shots: Array.from({ length: n }, (_, i) => ({ ...his.shots[1]!, id: `s${i + 1}`, seconds: 2 })),
});

interface Options extends Partial<Omit<ShotCardsProps, 'plan'>> {
  segment?: string;
}
/** The form in small: it keeps the plan and knows how it was at first. */
function show(plan: ClipPlan, { segment = 'ru', how = 'shots', message = null, ...rest }: Options = {}) {
  const state = { plan, how: how as FilmHow };
  const { cast = null, ...others } = rest;
  function Form({ given }: { given: Partial<ShotCardsProps> }) {
    const [now, setNow] = useState(plan);
    const [way, setWay] = useState<FilmHow>(how);
    state.plan = now;
    state.how = way;
    return (
      <ShotCards
        plan={now}
        how={way}
        message={message}
        minor={null}
        cast={cast}
        tools={tools}
        isStale={false}
        isDisabled={false}
        onChange={setNow}
        onHow={setWay}
        onPlays={() => {}}
        onActors={() => {}}
        {...(now === plan ? {} : { onUndo: () => setNow(plan) })}
        {...given}
      />
    );
  }
  const view = renderApp(<Form given={others} />, segment);
  return {
    state,
    again: (given: Partial<ShotCardsProps>) => view.rerender(<Form given={given} />),
    unmount: view.unmount,
  };
}

const cards = () => screen.getAllByTestId('studio-shot');
const button = (n: number) => within(cards()[n - 1]!).getAllByRole('button')[0]!;
const press = (element: HTMLElement) => {
  element.focus();
  fireEvent.click(element);
};
const open = (n: number) => press(button(n));
const typeIn = (testId: string, value: string) =>
  fireEvent.change(screen.getByTestId(testId), { target: { value } });
const chip = (testId: string) => within(screen.getByTestId(testId)).getByRole('radio');
const sum = () => screen.getByTestId('studio-shots-sum').textContent;

describe('the closed cards', () => {
  it('shows his own prompt as the three cards of the specification', () => {
    show(his);
    expect(screen.getByRole('region', { name: 'Как это будет снято' })).toBeVisible();
    expect(sum()).toBe('3 кадра · 11 с');
    expect(
      within(screen.getByRole('list', { name: 'Как это будет снято' })).getAllByRole('listitem'),
    ).toHaveLength(3);
    expect(button(1)).toHaveAccessibleName(
      'Кадр 1, 3 секунды Общий план, снаружи добавила студия Машина снаружи',
    );
    expect(button(2)).toHaveAccessibleName(
      'Кадр 2, 3 секунды Деталь, внутри Alex’s hand holding a modern smartphone; the screen lights up with a new message',
    );
    expect(button(3)).toHaveAccessibleName(
      'Кадр 3, 5 секунд Крупно, внутри Alex’s expression changes from relaxed confidence to genuine shock',
    );
    // Beside the cards there is one small link and the × of the view that he did not write, and nothing else.
    expect(screen.getAllByRole('button')).toHaveLength(5);
    expect(screen.getByTestId('studio-shots-how')).toHaveTextContent('Весь текст сразу');
    expect(screen.queryByTestId('studio-shots-message')).toBeNull();
    expect(screen.queryByTestId('studio-shots-undo')).toBeNull();
    expect(screen.queryByTestId('studio-shot-form')).toBeNull();
  });

  it('speaks English in the English panel', () => {
    show(his, { segment: 'en' });
    expect(sum()).toBe('3 shots · 11 s');
    expect(button(1)).toHaveAccessibleName(
      'Shot 1, 3 seconds Wide shot, outside added by the studio The car from outside',
    );
  });

  it('says outside and inside only when the clip has both', () => {
    show(indoors);
    for (const card of cards()) expect(card).not.toHaveTextContent(/снаружи|внутри/);
  });

  it('shows what is said and who says it', () => {
    const { again } = show(spoken);
    expect(screen.getByText('Марк: Уходи')).toBeVisible();
    again({ plan: without(spoken) });
    expect(screen.getByText('— Уходи')).toBeVisible();
  });

  it('puts more than six cards into a box of their own, and fewer not', () => {
    show(many(22));
    expect(cards()).toHaveLength(22);
    expect(sum()).toBe('22 кадра · 44 с');
    expect(screen.getByRole('list')).toHaveClass('overflow-y-auto');
    open(15);
    expect(screen.getAllByTestId('studio-shot-form')).toHaveLength(1);
    expect(button(15)).toHaveFocus();
  });
  it('lets a few cards stand in the page', () => {
    show(many(6));
    expect(screen.getByRole('list')).not.toHaveClass('overflow-y-auto');
  });
});

describe('an opened card', () => {
  it('has exactly the fields of the specification, one card at a time', () => {
    show(his);
    open(2);
    expect(button(2)).toHaveAttribute('aria-expanded', 'true');
    expect(button(2)).toHaveFocus();
    const form = within(screen.getByTestId('studio-shot-form'));
    expect(form.getByLabelText('Что видно')).toHaveValue(his.shots[1]!.action);
    const seconds = within(form.getByRole('group', { name: 'Секунды' })).getAllByRole('radio');
    expect(seconds.map((radio) => radio.getAttribute('value'))).toEqual(['2', '3', '4', '5', '6', '8', '10']);
    expect(within(form.getByRole('group', { name: 'Камера' })).getAllByRole('radio')).toHaveLength(2);
    expect(form.queryByLabelText('Реплика')).toBeNull();
    expect(form.queryByLabelText('Кто говорит')).toBeNull();
    expect(form.getAllByRole('button').map((one) => one.textContent)).toEqual(['Готово', 'Убрать кадр']);

    open(3);
    expect(screen.getAllByTestId('studio-shot-form')).toHaveLength(1);
    expect(button(2)).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(screen.getByTestId('studio-shot-done'));
    expect(screen.queryByTestId('studio-shot-form')).toBeNull();
    expect(button(3)).toHaveFocus();
    // The same button closes it too.
    open(3);
    open(3);
    expect(screen.queryByTestId('studio-shot-form')).toBeNull();
  });

  it('has no camera when the clip has no other side, and none for the outside view', () => {
    const street = planOf(corpus.prompts.find(({ id }) => id === 'p08')!.prompt);
    show(street);
    open(1);
    expect(screen.queryByRole('group', { name: 'Камера' })).toBeNull();
  });
  it('does not offer the inside of the view from outside', () => {
    show(his);
    open(1);
    expect(screen.queryByRole('group', { name: 'Камера' })).toBeNull();
    expect(screen.getByLabelText('Что видно')).toHaveValue(his.shots[0]!.action);
  });

  it('changes the seconds, and the sum follows at once', () => {
    const { state } = show(his);
    open(2);
    fireEvent.click(chip('studio-shot-seconds-8'));
    expect(state.plan.shots[1]).toMatchObject({ seconds: 8, edited: true });
    expect(sum()).toBe('3 кадра · 16 с');
    expect(chip('studio-shot-seconds-8')).toBeChecked();
  });
  it('keeps a chip for a length that is none of the usual ones', () => {
    show(tools.changeShot(his, 's1', { seconds: 7 }));
    open(2);
    expect(chip('studio-shot-seconds-7')).toBeChecked();
  });

  it('turns the camera around, and back, also when no other shot has that side', () => {
    const { state } = show(tools.removeShot(his, 'studio'));
    open(1);
    fireEvent.click(chip('studio-shot-camera-outside'));
    expect(tools.sideOf(state.plan.shots[0]!.at)).toBe('outside');
    expect(button(1)).toHaveTextContent('снаружи');
    fireEvent.click(chip('studio-shot-camera-inside'));
    expect(tools.sideOf(state.plan.shots[0]!.at)).toBe('inside');
  });

  it('writes what is seen into the plan with every key, and lets him type spaces', () => {
    const { state } = show(his);
    open(2);
    typeIn('studio-shot-action', 'A cat ');
    expect(screen.getByTestId('studio-shot-action')).toHaveValue('A cat ');
    expect(state.plan.shots[1]!.action).toBe('A cat');
    typeIn('studio-shot-action', 'A cat sleeps');
    fireEvent.click(screen.getByTestId('studio-shot-done'));
    expect(screen.getByText('A cat sleeps')).toBeVisible();
  });

  it('gives the sentence back when the field is left empty', () => {
    const { state } = show(his);
    open(2);
    typeIn('studio-shot-action', 'A');
    typeIn('studio-shot-action', '');
    expect(screen.getByTestId('studio-shot-action')).toHaveValue('');
    expect(state.plan.shots[1]!.action).toBe(his.shots[1]!.action);
  });

  it('shows his own words for the outside view, and its short name while they are the words of the studio', () => {
    show(his);
    open(1);
    fireEvent.click(chip('studio-shot-seconds-5'));
    fireEvent.click(screen.getByTestId('studio-shot-done'));
    expect(button(1)).toHaveTextContent('Машина снаружи');
    open(1);
    typeIn('studio-shot-action', 'The sedan waits at a red light');
    fireEvent.click(screen.getByTestId('studio-shot-done'));
    expect(button(1)).toHaveTextContent('The sedan waits at a red light');
    expect(button(1)).not.toHaveTextContent('Машина снаружи');
  });

  it('changes the line and its speaker, and takes an empty line out', () => {
    const { state } = show(spoken);
    const at = spoken.shots.findIndex(({ line }) => line !== null);
    const lineNow = () => state.plan.shots[at]!.line;
    open(at + 1);
    expect(screen.getByLabelText('Реплика')).toHaveValue('Уходи');
    expect(screen.getByLabelText('Кто говорит')).toHaveValue('Марк');
    typeIn('studio-shot-line', 'Останься');
    typeIn('studio-shot-speaker', 'Старый ');
    expect(screen.getByLabelText('Кто говорит')).toHaveValue('Старый ');
    expect(lineNow()).toMatchObject({ words: 'Останься', speaker: 'Старый' });
    typeIn('studio-shot-speaker', '');
    expect(lineNow()).toMatchObject({ words: 'Останься', speaker: null });
    // The fields stay while he writes, and a shot of a line alone never loses its last word.
    typeIn('studio-shot-action', '');
    typeIn('studio-shot-line', '');
    expect(lineNow()).toMatchObject({ words: 'Уходи', speaker: 'Марк' });
    typeIn('studio-shot-action', 'Марк молчит');
    expect(state.plan.shots[at]).toMatchObject({ action: 'Марк молчит', line: null });
    expect(screen.getByLabelText('Реплика')).toBeVisible();
    expect(tools.checkPlan(state.plan, spoken.story)).toEqual([]);
  });

  it('comes into sight when it opens', () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView');
    show(his);
    expect(scroll).not.toHaveBeenCalled();
    open(3);
    expect(scroll.mock.contexts[0]).toBe(cards()[2]);
  });
});

describe('taking shots out and putting them back', () => {
  it('removes down to the last card, which stays', () => {
    const { state } = show(his);
    open(1);
    fireEvent.click(screen.getByTestId('studio-shot-remove'));
    expect(state.plan.shots.map(({ id }) => id)).toEqual(['s1', 's2']);
    // The keyboard goes to the card that came in its place.
    expect(button(1)).toHaveFocus();
    expect(sum()).toBe('2 кадра · 8 с');
    open(2);
    fireEvent.click(screen.getByTestId('studio-shot-remove'));
    expect(button(1)).toHaveFocus();
    // Its seconds stand on the card.
    expect(screen.queryByTestId('studio-shots-sum')).toBeNull();
    expect(button(1)).toHaveAccessibleName(/^Кадр 1, 3 секунды/);
    open(1);
    expect(screen.queryByTestId('studio-shot-remove')).toBeNull();
  });

  it('takes the view of the studio away with one press on its closed card', () => {
    const { state } = show(his);
    press(screen.getByRole('button', { name: /^Убрать кадр/ }));
    expect(state.plan.shots.map(({ id }) => id)).toEqual(['s1', 's2']);
    expect(screen.queryByTestId('studio-shot-form')).toBeNull();
    expect(button(1)).toHaveFocus();
    // His own shots are not lost by one wrong touch.
    expect(screen.queryByTestId('studio-shot-take-away')).toBeNull();
  });

  it('undoes everything with one press', () => {
    const { state } = show(his);
    open(2);
    fireEvent.click(chip('studio-shot-seconds-10'));
    typeIn('studio-shot-action', 'Nothing of it');
    press(screen.getByTestId('studio-shots-undo'));
    expect(state.plan).toBe(his);
    expect(screen.queryByTestId('studio-shots-undo')).toBeNull();
    expect(screen.queryByTestId('studio-shot-form')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Как это будет снято' })).toHaveFocus();
    open(2);
    expect(screen.getByLabelText('Что видно')).toHaveValue(his.shots[1]!.action);
  });

  it('offers the outside view only where the plan does', () => {
    const { state } = show(indoors);
    press(screen.getByRole('button', { name: 'Добавить вид снаружи · 3 с' }));
    expect(state.plan.shots[0]!.id).toBe('studio');
    expect(button(1)).toHaveFocus();
    expect(button(1)).toHaveAccessibleName(/снаружи добавила студия Здание снаружи$/);
    expect(screen.queryByTestId('studio-shots-outside')).toBeNull();
    open(1);
    fireEvent.click(screen.getByTestId('studio-shot-remove'));
    expect(screen.getByTestId('studio-shots-outside')).toBeVisible();
  });
});

describe('his whole text', () => {
  it('has two cards: the outside view and the text, with only its seconds', () => {
    const { state } = show(his, { how: 'story' });
    expect(cards()).toHaveLength(2);
    expect(sum()).toBe('11 с');
    expect(button(1)).toHaveTextContent('Машина снаружи');
    expect(button(2)).toHaveAccessibleName(/^8 секунд Снимем по порядку, как вы написали/);
    open(2);
    const form = within(screen.getByTestId('studio-shot-form'));
    expect(form.getAllByRole('group')).toHaveLength(1);
    expect(form.queryByRole('textbox')).toBeNull();
    expect(form.getAllByRole('button').map((one) => one.textContent)).toEqual(['Готово']);
    // 45 seconds without the three of the outside view.
    const seconds = form.getAllByRole('radio').map((radio) => radio.getAttribute('value'));
    expect(seconds).toEqual(['5', '8', '10', '15', '20', '30', '42']);
    fireEvent.click(chip('studio-shot-seconds-20'));
    expect(state.plan.wholeSeconds).toBe(20);
    expect(sum()).toBe('23 с');
  });

  it('is one card when he takes the outside view away', () => {
    const { state } = show(his, { how: 'story' });
    open(1);
    fireEvent.click(screen.getByTestId('studio-shot-remove'));
    expect(cards()).toHaveLength(1);
    expect(state.plan.shots.some(({ id }) => id === 'studio')).toBe(false);
    expect(button(1)).toHaveTextContent('Снимем по порядку, как вы написали');
    expect(button(1)).toHaveFocus();
    // Its seconds stand on the card, not a second time above it.
    expect(button(1)).toHaveAccessibleName(/^8 секунд /);
    expect(screen.queryByTestId('studio-shots-sum')).toBeNull();
  });

  it('lists the shots that the studio found in it, to be read only', () => {
    show(his, { how: 'story' });
    const found = screen.getByTestId('studio-shots-found');
    expect(found).toHaveTextContent('Alex’s hand holding a modern smartphone');
    expect(found).toHaveTextContent('Alex’s expression changes');
    // The view that the studio adds has its own card.
    expect(found).not.toHaveTextContent('Машина снаружи');
    expect(within(found).queryByRole('button')).toBeNull();
    open(2);
    expect(screen.queryByTestId('studio-shots-found')).toBeNull();
  });
  it('has no list for a text of one moment, and a short one for a very long text', () => {
    const { again } = show(tools.removeShot(tools.removeShot(his, 'studio'), 's2'), { how: 'story' });
    expect(screen.queryByTestId('studio-shots-found')).toBeNull();
    again({ plan: many(20), how: 'story' });
    expect(within(screen.getByTestId('studio-shots-found')).getAllByText(/Alex’s hand/)).toHaveLength(6);
  });
});

describe('the one message', () => {
  const words = () => screen.getByTestId('studio-shots-message').textContent;
  it.each([
    ['child', 'Студия снимает только взрослых: мальчик', 'The studio films adults only: мальчик'],
    ['first-frame', 'Клип начнётся с вашего фото', 'The clip will start with your photo'],
  ] as const)('%s has no press', (message, ru, en) => {
    const { unmount } = show(his, { message, minor: 'мальчик' });
    expect(words()).toBe(ru);
    expect(within(screen.getByTestId('studio-shots-message')).queryByRole('button')).toBeNull();
    unmount();
    show(his, { message, minor: 'мальчик', segment: 'en' });
    expect(words()).toBe(en);
  });

  it('says how long the events are when his whole text is fitted into a clip', () => {
    const long = tools.changeShot(many(5), 's1', { seconds: 10 });
    show(long, { how: 'story', message: 'squeezed' });
    expect(words()).toBe('Событий на 18 с, клип не длиннее 45 с');
  });

  it('too-long is solved by one press', () => {
    const { state } = show(his, { message: 'too-long' });
    expect(words()).toContain('Длиннее 45 секунд');
    press(screen.getByRole('button', { name: 'Уместить в 45 секунд' }));
    expect(state.how).toBe('story');
    expect(screen.getByRole('heading', { name: 'Как это будет снято' })).toHaveFocus();
  });

  it('script leads to the series, or to a clip all the same', () => {
    const [onScript, onAnyway] = [vi.fn(), vi.fn()];
    renderApp(<ClipMessageLine message="script" onScript={onScript} onAnyway={onAnyway} />, 'ru');
    expect(words()).toContain('Похоже на сценарий серии');
    fireEvent.click(screen.getByRole('button', { name: 'Снять сериал по сценарию' }));
    fireEvent.click(screen.getByRole('button', { name: 'Всё равно снять клип' }));
    expect(onScript).toHaveBeenCalledOnce();
    expect(onAnyway).toHaveBeenCalledOnce();
  });

  it('who-plays asks for one actor after the other', () => {
    const plan = planOf('Anna sits in a cafe. Max walks in. Anna stands up and leaves.');
    const onPlays = vi.fn();
    const castFor = (own: ClipPlan) => tools.castOf(own, ['Лена', 'Вера']);
    const { again } = show(plan, { message: 'who-plays', cast: castFor(plan), onPlays });
    expect(words()).toContain('Кого играет Лена?');
    const names = () => screen.getAllByTestId('studio-shots-plays').map((one) => one.textContent);
    expect(names()).toEqual(['Anna', 'Max', 'Никого']);
    press(screen.getByRole('button', { name: 'Anna' }));
    expect(onPlays).toHaveBeenLastCalledWith('Лена', 'Anna');
    const told = tools.playedBy(plan, 'Лена', 'Anna');
    again({ plan: told, message: 'who-plays', cast: castFor(told), onPlays });
    expect(words()).toContain('Кого играет Вера?');
    expect(names()).toEqual(['Max', 'Никого']);
    fireEvent.click(screen.getByRole('button', { name: 'Никого' }));
    expect(onPlays).toHaveBeenLastCalledWith('Вера', null);
    const nobody = tools.playedBy(told, 'Вера', null);
    again({ plan: nobody, message: 'idle-actor', cast: castFor(nobody) });
    expect(words()).toBe('В тексте нет роли: Вера');
  });

  it('who-speaks names the line and offers the people of the text', () => {
    const asked = without(spoken);
    const { state } = show(asked, { message: 'who-speaks' });
    expect(words()).toContain('Кто говорит «Уходи»?');
    const names = screen.getAllByTestId('studio-shots-says').map((one) => one.textContent);
    expect(names).toEqual([...tools.peopleOf(asked).map((name) => name), 'За кадром']);
    press(screen.getByRole('button', { name: 'Вера' }));
    expect(state.plan.shots.find(({ line }) => line)!.line).toMatchObject({
      words: 'Уходи',
      speaker: 'Вера',
      offScreen: false,
    });
    expect(state.plan.notes).not.toContain('who-speaks');
  });
  it('who-speaks takes a voice from off the picture for an answer', () => {
    const { state } = show(without(spoken), { message: 'who-speaks' });
    press(screen.getByRole('button', { name: 'За кадром' }));
    expect(state.plan.shots.find(({ line }) => line)!.line).toMatchObject({ speaker: null, offScreen: true });
    expect(state.plan.notes).not.toContain('who-speaks');
  });

  it('who-speaks opens the card and asks in its field when the text names nobody', () => {
    const asked = without(spoken);
    const nobody = { ...tools, peopleOf: () => [] };
    const { state } = show(asked, { message: 'who-speaks', tools: nobody });
    press(screen.getByRole('button', { name: 'Кто говорит «Уходи»?' }));
    expect(screen.getByLabelText('Кто говорит')).toHaveFocus();
    typeIn('studio-shot-speaker', 'Марк');
    expect(state.plan.notes).not.toContain('who-speaks');
  });

  it('has the way between shots and whole text at one place, whatever is asked below', () => {
    const { again, state } = show(without(spoken), { how: 'story' });
    press(screen.getByRole('button', { name: 'Снять по кадрам' }));
    expect(state.how).toBe('shots');
    again({ message: 'who-speaks' });
    // The same button, so the keyboard does not lose its place.
    expect(screen.getByRole('button', { name: 'Весь текст сразу' })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: 'Весь текст сразу' }));
    expect(state.how).toBe('story');
    again({ message: 'unsure-shots' });
    expect(words()).toBe('Проверьте кадры: студия могла что-то упустить');
  });

  it('names his words that are on no card', () => {
    show({ ...his, lost: ['пустая', 'улица'] }, { message: 'unsure-shots' });
    expect(words()).toBe('Не вошло: пустая улица');
  });

  it('says which brands were taken out, once each', () => {
    const plan = planOf('Парень надевает кроссовки Nike. Он выходит на улицу. Он садится в BMW и уезжает.');
    const { again } = show(plan);
    expect(screen.getByTestId('studio-shots-brands')).toHaveTextContent(/^Убраны марки: BMW, Nike$/);
    again({ plan: spoken });
    expect(screen.queryByTestId('studio-shots-brands')).toBeNull();
  });

  it('no-photo leads to the actors', () => {
    const onActors = vi.fn();
    show(his, { message: 'no-photo', onActors, cast: tools.castOf(his, []) });
    fireEvent.click(screen.getByRole('button', { name: 'Alex: выберите актёра, чтобы лицо не менялось' }));
    expect(onActors).toHaveBeenCalledOnce();
  });

  it('can stand alone, when there are no cards', () => {
    renderApp(<ClipMessageLine message="child" minor="16-летний" />, 'ru');
    expect(words()).toBe('Студия снимает только взрослых: 16-летний');
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('the shots in the price dialog', () => {
  it('are one line each, or his whole text', () => {
    const lines = () => screen.getAllByRole('listitem').map((line) => line.textContent?.trim());
    const { unmount } = renderApp(<ShotLines plan={his} how="shots" tools={tools} />, 'ru');
    expect(sum()).toBe('3 кадра · 11 с');
    expect(lines()).toEqual([
      '3 сМашина снаружи',
      '3 сAlex’s hand holding a modern smartphone; the screen lights up with a new message',
      '5 сAlex’s expression changes from relaxed confidence to genuine shock',
    ]);
    unmount();
    renderApp(<ShotLines plan={his} how="story" tools={tools} />, 'ru');
    expect(sum()).toBe('11 с');
    expect(lines()).toEqual(['3 сМашина снаружи', 'Снимем по порядку, как вы написали']);
  });

  it('say that nobody was named for a line', () => {
    const { unmount } = renderApp(<ShotLines plan={without(spoken)} how="shots" tools={tools} />, 'ru');
    expect(screen.getByTestId('studio-cost-voice')).toHaveTextContent('Уходи');
    unmount();
    renderApp(<ShotLines plan={spoken} how="shots" tools={tools} />, 'ru');
    expect(screen.queryByTestId('studio-cost-voice')).toBeNull();
  });
});

describe('cards that must not be changed', () => {
  it('closes and greys old cards until the new ones are there', () => {
    const onChange = vi.fn();
    const { again } = show(indoors, { onChange });
    open(1);
    again({ isStale: true, onChange, onUndo: onChange });
    expect(screen.getByTestId('studio-shots')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('studio-shots')).toHaveClass('opacity-50');
    expect(screen.queryByTestId('studio-shot-form')).toBeNull();
    expect(button(1)).toHaveAttribute('aria-disabled', 'true');
    for (const one of screen.getAllByRole('button')) fireEvent.click(one);
    expect(screen.queryByTestId('studio-shot-form')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    // The new cards do not open by themselves.
    again({ onChange });
    expect(screen.queryByTestId('studio-shot-form')).toBeNull();
    expect(button(1)).not.toHaveAttribute('aria-disabled');
  });

  it('keeps an open card and the keyboard in it while a take starts', () => {
    const onChange = vi.fn();
    const { again } = show(his, { onChange });
    open(2);
    screen.getByLabelText('Что видно').focus();
    again({ isDisabled: true, onChange });
    expect(screen.getByLabelText('Что видно')).toHaveFocus();
    expect(screen.getByLabelText('Что видно')).toHaveAttribute('readonly');
    expect(screen.getByTestId('studio-shot-remove')).toBeDisabled();
    fireEvent.click(chip('studio-shot-seconds-8'));
    expect(onChange).not.toHaveBeenCalled();
  });
});
