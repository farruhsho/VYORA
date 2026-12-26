import { attachment } from '../../../kernel/storage/storage.service';
import { filmName } from './film-name';

describe('the name of a downloaded film', () => {
  it('has the title and the number, in the language of the episode', () => {
    expect(filmName('Завтра тебя хоронят', 1, 'ru')).toBe('Завтра тебя хоронят, серия 1.mp4');
    expect(filmName('Buried Tomorrow', 12, 'en-US')).toBe('Buried Tomorrow, episode 12.mp4');
    expect(filmName('Чужая: ночь / 1?', 1, 'ru')).toBe('Чужая ночь 1, серия 1.mp4');
  });

  it('keeps its number and its ending when the title is long, also behind the limit of the storage', () => {
    // 200 characters are allowed.
    const title = 'Завтра тебя хоронят, '.repeat(10).slice(0, 199);
    const name = filmName(title, 120, 'ru');
    expect(name).toMatch(/^Завтра тебя .+, серия 120\.mp4$/);
    expect(decodeURIComponent(attachment(name))).toContain(name);
  });

  it('is never cut in the middle of a character, and never without a word', () => {
    const name = filmName(`${'a'.repeat(99)}🔥🔥`, 1, 'ru');
    expect(name).toBe(`${'a'.repeat(99)}, серия 1.mp4`);
    expect(() => attachment(name)).not.toThrow();
    for (const title of ['???', ' ', '']) expect(filmName(title, 1, 'ru')).toBe('dastovia, серия 1.mp4');
  });
});
