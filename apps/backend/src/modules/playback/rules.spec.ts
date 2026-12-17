import { DAY, HOUR, MINUTE, SECOND, addMs, iso } from '../../kernel/util/time';
import type { AudioSource, SubtitleSource } from '../media/media.types';
import {
  isCompletedAt,
  isLongEnough,
  isRepeated,
  momentOf,
  refusalOf,
  sessionMomentOf,
  startPosition,
  watchedTime,
} from './progress-rules';
import { chooseAudio, chooseSubtitle, pictureOf } from './track-choice';

const now = new Date('2026-12-17T12:00:00.000Z');
const length = { durationMs: 100_000, creditsStartMs: 85_000 };

describe('the position of a report (BR-760 to BR-763)', () => {
  const event = (positionMs: number, clientTs = now) => ({
    episodeId: 'e',
    positionMs,
    watchedMs: 0,
    clientTs: iso(clientTs),
  });

  it('refuses a position past the end, reports older than 30 days and unknown episodes', () => {
    expect(refusalOf(event(100_000), length, now)).toBeNull();
    expect(refusalOf(event(100_001), length, now)).toBe('INVALID_POSITION');
    expect(refusalOf(event(1, addMs(now, -30 * DAY)), length, now)).toBeNull();
    expect(refusalOf(event(1, addMs(now, -30 * DAY - 1)), length, now)).toBe('TOO_OLD');
    expect(refusalOf(event(1), undefined, now)).toBe('EPISODE_NOT_FOUND');
    expect(refusalOf(event(1), { durationMs: null, creditsStartMs: null }, now)).toBe('EPISODE_NOT_FOUND');
  });

  it('counts 90 percent or the credits as completed', () => {
    const plain = { durationMs: 100_000, creditsStartMs: null };
    expect([89_999, 90_000].map((ms) => isCompletedAt(ms, plain))).toEqual([false, true]);
    expect([84_999, 85_000].map((ms) => isCompletedAt(ms, length))).toEqual([false, true]);
  });

  it('goes on where the person stopped, and starts again after the end', () => {
    expect(startPosition({ positionMs: 42_000 }, length)).toBe(42_000);
    expect(startPosition({ positionMs: 86_000 }, length)).toBe(0);
    expect(startPosition(null, length)).toBe(0);
  });

  it('believes no clock more than the server', () => {
    const running = { createdAt: addMs(now, -HOUR), leaseExpiresAt: addMs(now, 1), endedAt: null };
    const over = { ...running, leaseExpiresAt: addMs(now, -MINUTE) };
    const cases = [
      [addMs(now, HOUR), running, now],
      [addMs(now, -10 * SECOND), running, addMs(now, -10 * SECOND)],
      [addMs(now, -HOUR), running, addMs(now, -5 * MINUTE)],
      [addMs(now, -30 * MINUTE), over, addMs(now, -30 * MINUTE)],
      [addMs(now, -3 * HOUR), over, over.createdAt],
      [addMs(now, -3 * HOUR), null, addMs(now, -3 * HOUR)],
    ] as const;
    for (const [told, session, expected] of cases)
      expect(momentOf(iso(told), session, now)).toEqual(expected);
  });

  it('keeps the clock of the phone in the history of its session, within five minutes', () => {
    const session = { createdAt: addMs(now, -MINUTE) };
    const cases = [
      [addMs(now, 2 * SECOND), addMs(now, 2 * SECOND)],
      [addMs(now, -4 * MINUTE), addMs(now, -4 * MINUTE)],
      [addMs(now, HOUR), addMs(now, 5 * MINUTE)],
      [addMs(now, -HOUR), addMs(now, -6 * MINUTE)],
    ] as const;
    for (const [told, expected] of cases) expect(sessionMomentOf(iso(told), session, now)).toEqual(expected);
  });

  it('knows a report again by the clock of its phone', () => {
    const session = { createdAt: addMs(now, -MINUTE) };
    const last = addMs(now, 2 * SECOND);
    const repeated = (told: Date, endedAt: Date | null = last) => isRepeated(iso(told), session, endedAt);
    expect(repeated(last)).toBe(true);
    expect(repeated(addMs(now, -3 * MINUTE))).toBe(true);
    expect(repeated(addMs(last, 1))).toBe(false);
    expect(repeated(now, null)).toBe(false);
    // Held at the limit, a moment stands for every earlier one, so it proves nothing.
    expect(repeated(addMs(now, -6 * MINUTE), addMs(now, -6 * MINUTE))).toBe(false);
  });
});

describe('watch time (BR-462, BR-765)', () => {
  it('is never more than the time that has passed', () => {
    expect(watchedTime(10_000, 12_000, true)).toEqual({ watchedMs: 10_000, isImpossible: false });
    expect(watchedTime(20_000, 12_000, true)).toEqual({ watchedMs: 12_000, isImpossible: false });
    expect(watchedTime(60_000, 12_000, true)).toEqual({ watchedMs: 12_000, isImpossible: true });
    // A wrong clock can make an honest phone look fast.
    expect(watchedTime(60_000, 12_000, false).isImpossible).toBe(false);
    expect(watchedTime(5_000, -1, true).watchedMs).toBe(0);
  });

  it('makes a view after 10 seconds or 30 percent', () => {
    const rule = { minSeconds: 10, minPercent: 30, dedupeMinutes: 30 };
    expect([9_999, 10_000].map((ms) => isLongEnough(ms, 120_000, rule))).toEqual([false, true]);
    expect([5_999, 6_000].map((ms) => isLongEnough(ms, 20_000, rule))).toEqual([false, true]);
  });
});

describe('picture and tracks', () => {
  const heights = [1080, 720, 540, 360];

  it.each([
    [{ planHeight: 720, networkMode: 'WIFI', ownLimit: undefined }, 720],
    [{ planHeight: 1080, networkMode: 'WIFI', ownLimit: undefined }, 1080],
    [{ planHeight: 1080, networkMode: 'CELLULAR', ownLimit: undefined }, 540],
    [{ planHeight: 1080, networkMode: 'DATA_SAVER', ownLimit: undefined }, 360],
    [{ planHeight: 1080, networkMode: 'UNKNOWN', ownLimit: 600 }, 540],
    [{ planHeight: 1080, networkMode: 'UNKNOWN', ownLimit: 144 }, 360],
  ] as const)('%j gives %d', (limits, expected) => {
    expect(pictureOf(heights, limits)).toEqual({ allowed: expected, maxHeight: expected });
  });

  it('names the picture that the cut really has', () => {
    const limits = { planHeight: 1080, networkMode: 'WIFI', ownLimit: undefined } as const;
    expect(pictureOf([720, 360], limits)).toEqual({ allowed: 1080, maxHeight: 720 });
  });

  const audio = (languageCode: string, over: Partial<AudioSource> = {}): AudioSource => ({
    id: languageCode,
    languageCode,
    kind: 'DUB',
    label: languageCode,
    isDefault: false,
    isAiVoice: false,
    ...over,
  });
  const tracks = [
    audio('en-US', { kind: 'ORIGINAL', isDefault: true }),
    audio('ru'),
    audio('ky', { kind: 'COMMENTARY' }),
  ];

  it('speaks the first language of the person that exists, and says what is missing', () => {
    const choice = (...languages: string[]) => {
      const { track, missingLanguage } = chooseAudio(tracks, languages);
      return [track?.languageCode, missingLanguage];
    };
    expect(choice('ru')).toEqual(['ru', null]);
    expect(choice('en-GB')).toEqual(['en-US', null]);
    expect(choice('de', 'ru')).toEqual(['ru', 'de']);
    expect(choice('ky')).toEqual(['en-US', 'ky']);
    expect(chooseAudio([], ['ru'])).toEqual({ track: null, missingLanguage: null });
  });

  it('shows subtitles in the chosen language, and none when they are off', () => {
    const subtitle = (languageCode: string, kind: SubtitleSource['kind']): SubtitleSource => ({
      id: `${languageCode}:${kind}`,
      languageCode,
      kind,
      label: languageCode,
      isMachineTranslated: false,
      autoApproved: false,
      url: '',
    });
    const all = [subtitle('ru', 'SDH'), subtitle('ru', 'SUBTITLES'), subtitle('en', 'FORCED')];
    expect(chooseSubtitle(all, { isEnabled: false, languageCode: 'ru' }, ['ru'])).toBeNull();
    expect(chooseSubtitle(all, { isEnabled: true, languageCode: 'ru' }, ['en'])?.id).toBe('ru:SUBTITLES');
    expect(chooseSubtitle(all, { isEnabled: true, languageCode: null }, ['en'])).toBeNull();
  });
});
