import { characterHash, mainPictures, settleMain, type PictureFacts } from './character-rules';

const picture = (id: string, change: Partial<PictureFacts> = {}): PictureFacts => ({
  id,
  kind: 'FACE_FRONT',
  isPrimary: false,
  sortOrder: 0,
  createdAt: new Date('2026-12-23T10:00:00.000Z'),
  rejectedAt: null,
  identityVersionId: null,
  ...change,
});
const NOW = new Date('2026-12-23T11:00:00.000Z');

describe('the main picture of each kind', () => {
  it('is the first picture until a person chooses another one', () => {
    const first = picture('a', { sortOrder: 0 });
    const second = picture('b', { sortOrder: 1 });
    expect(settleMain([second, first])).toEqual({ on: ['a'], off: [] });
    const settled = [{ ...first, isPrimary: true }, second];
    expect(settleMain(settled)).toEqual({ on: [], off: [] });
    expect(settleMain(settled, { wanted: 'b' })).toEqual({ on: ['b'], off: ['a'] });
  });

  it('is chosen for each kind on its own', () => {
    const face = picture('face', { isPrimary: true });
    const body = picture('body', { kind: 'FULL_BODY' });
    expect(settleMain([face, body])).toEqual({ on: ['body'], off: [] });
  });

  it('goes to the next picture when it is removed, rejected or given up, and stays when it is the only one', () => {
    const next = picture('b', { sortOrder: 1 });
    expect(settleMain([next])).toEqual({ on: ['b'], off: [] });
    expect(settleMain([picture('a', { isPrimary: true, rejectedAt: NOW }), next])).toEqual({
      on: ['b'],
      off: ['a'],
    });
    const main = picture('a', { isPrimary: true });
    expect(settleMain([main, next], { unwanted: 'a' })).toEqual({ on: ['b'], off: ['a'] });
    expect(settleMain([main], { unwanted: 'a' })).toEqual({ on: [], off: [] });
  });

  it('never is a rejected one, even when it was asked for', () => {
    expect(settleMain([picture('a', { rejectedAt: NOW })], { wanted: 'a' })).toEqual({ on: [], off: [] });
  });
});

describe('what a card and a prompt show', () => {
  it('puts faces before the body, one per kind, without rejected pictures and voices', () => {
    const pictures = [
      picture('voice', { kind: 'VOICE_SAMPLE' }),
      picture('body', { kind: 'FULL_BODY', isPrimary: true }),
      picture('old', { rejectedAt: NOW }),
      picture('second', { sortOrder: 2 }),
      picture('main', { sortOrder: 5, isPrimary: true }),
    ];
    expect(mainPictures(pictures, null).map(({ id }) => id)).toEqual(['main', 'body']);
  });

  it('shows the frozen set of a locked look, and the pictures of the character while that set is empty', () => {
    const own = picture('own', { isPrimary: true });
    const frozen = picture('frozen', { isPrimary: true, identityVersionId: 'v1' });
    expect(mainPictures([own, frozen], 'v1').map(({ id }) => id)).toEqual(['frozen']);
    expect(mainPictures([own], 'v1').map(({ id }) => id)).toEqual(['own']);
  });
});

describe('hash of a character (G2)', () => {
  const texts = { name: 'Лена', role: 'LEAD', description: '28 лет', personality: null, history: null };

  it('changes with every text and with nothing else', () => {
    const hash = characterHash(texts);
    expect(characterHash({ ...texts })).toBe(hash);
    expect(characterHash({ ...texts, description: '29 лет' })).not.toBe(hash);
    expect(characterHash({ ...texts, name: 'Вера' })).not.toBe(hash);
  });
});
