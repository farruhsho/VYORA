import { JwtService } from '@nestjs/jwt';
import type { AppConfig } from '../../config/app-config.service';
import type { Clock } from '../../kernel/clock/clock';
import type { CryptoService } from '../../kernel/crypto/crypto.service';
import { AccessTokenService } from './access-token.service';

const SECRET = 'test-secret-that-is-long-enough-for-hs256-0123456789';

function service(apiUrl: string, now: () => Date): AccessTokenService {
  const values: Record<string, unknown> = {
    JWT_ACCESS_SECRET: SECRET,
    JWT_ACCESS_TTL_SECONDS: 900,
    PUBLIC_API_URL: apiUrl,
  };
  const config = { get: (key: string) => values[key] } as unknown as AppConfig;
  const clock = { now } as unknown as Clock;
  let n = 0;
  const crypto = { newId: () => `jti-${++n}` } as unknown as CryptoService;
  return new AccessTokenService(new JwtService(), config, clock, crypto);
}

describe('AccessTokenService.inspect', () => {
  const issuedAt = new Date('2026-12-20T10:00:00Z');
  const later = new Date('2026-12-20T11:00:00Z'); // past the 15 min lifetime
  const far = new Date('2027-01-01T00:00:00Z');

  it('reads a fresh token as valid', () => {
    const svc = service('http://a:4000', () => issuedAt);
    const { token } = svc.issue('u1', 's1', far);
    expect(svc.inspect(token)).toMatchObject({ state: 'VALID', claims: { sub: 'u1', sid: 's1' } });
  });

  it('reads an expired token from the same issuer as expired', () => {
    const { token } = service('http://a:4000', () => issuedAt).issue('u1', 's1', far);
    expect(service('http://a:4000', () => later).inspect(token)).toMatchObject({ state: 'EXPIRED' });
  });

  it('reads a live token from another issuer as invalid', () => {
    const { token } = service('http://old:4000', () => issuedAt).issue('u1', 's1', far);
    expect(service('http://new:4000', () => issuedAt).inspect(token)).toEqual({ state: 'INVALID' });
  });

  it('reads an expired token from another issuer as invalid, not as an error', () => {
    const { token } = service('http://old:4000', () => issuedAt).issue('u1', 's1', far);
    expect(service('http://new:4000', () => later).inspect(token)).toEqual({ state: 'INVALID' });
  });

  it('reads garbage as invalid', () => {
    expect(service('http://a:4000', () => issuedAt).inspect('not-a-token')).toEqual({ state: 'INVALID' });
  });
});
