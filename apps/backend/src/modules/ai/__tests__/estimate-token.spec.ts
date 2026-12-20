import { isAppError } from '../../../common/errors/app-error';
import type { AppConfig } from '../../../config/app-config.service';
import type { Clock } from '../../../kernel/clock/clock';
import { ESTIMATE_TOKEN_TTL_MS, EstimateTokens } from '../estimate-token';

const master = Buffer.alloc(32, 7).toString('base64');

function tokens(at: { now: Date }, key = master): EstimateTokens {
  const config = { get: () => key } as unknown as AppConfig;
  const clock = { now: () => at.now } as unknown as Clock;
  return new EstimateTokens(config, clock);
}

const body = {
  action: 'ai.createJobs',
  forPublication: true,
  items: [{ taskType: 'VIDEO_GENERATION', n: 1 }],
};

describe('EstimateTokens', () => {
  it('binds the body and the person, and is good for 10 minutes', () => {
    const at = { now: new Date('2026-12-20T10:00:00Z') };
    const subject = tokens(at);
    const { token, expiresAt } = subject.issue('user-1', body);
    expect(expiresAt.getTime() - at.now.getTime()).toBe(ESTIMATE_TOKEN_TTL_MS);
    expect(() => subject.verify(token, 'user-1', { ...body })).not.toThrow();
    // The same body in another key order is the same body.
    expect(() =>
      subject.verify(token, 'user-1', { items: body.items, forPublication: true, action: 'ai.createJobs' }),
    ).not.toThrow();
  });

  it('refuses another body, another person, a forged signature and another key', () => {
    const at = { now: new Date('2026-12-20T10:00:00Z') };
    const subject = tokens(at);
    const { token } = subject.issue('user-1', body);
    const refused = (fn: () => void) => {
      try {
        fn();
      } catch (error) {
        return isAppError(error, 'VALIDATION_FAILED');
      }
      return false;
    };
    expect(refused(() => subject.verify(token, 'user-1', { ...body, forPublication: false }))).toBe(true);
    expect(refused(() => subject.verify(token, 'user-2', body))).toBe(true);
    const [payload] = token.split('.');
    expect(refused(() => subject.verify(`${payload}.AAAA`, 'user-1', body))).toBe(true);
    expect(refused(() => subject.verify('garbage', 'user-1', body))).toBe(true);
    const other = tokens(at, Buffer.alloc(32, 8).toString('base64'));
    expect(refused(() => other.verify(token, 'user-1', body))).toBe(true);
  });

  it('answers GONE once it expired', () => {
    const at = { now: new Date('2026-12-20T10:00:00Z') };
    const subject = tokens(at);
    const { token } = subject.issue('user-1', body);
    at.now = new Date(at.now.getTime() + ESTIMATE_TOKEN_TTL_MS + 1);
    expect(() => subject.verify(token, 'user-1', body)).toThrow(expect.objectContaining({ code: 'GONE' }));
  });
});
