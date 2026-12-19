// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { contentSecurityPolicy } from './csp';
import { staticSecurityHeaders } from './headers';
import { mediaOrigins, paymentOrigins } from './origins';

const policy = (overrides = {}) =>
  Object.fromEntries(
    contentSecurityPolicy({
      nonce: 'N',
      isDev: false,
      mediaOrigins: ['https://media.example.com'],
      isHttps: true,
      ...overrides,
    })
      .split('; ')
      .map((directive) => {
        const [name, ...values] = directive.split(' ');
        return [name, values.join(' ')];
      }),
  );

describe('contentSecurityPolicy', () => {
  it('allows scripts by nonce only and media from our media hosts only', () => {
    const csp = policy();
    expect(csp['script-src']).toBe("'self' 'nonce-N' 'strict-dynamic'");
    expect(csp['style-src']).toBe("'self' 'nonce-N'");
    expect(csp['media-src']).toBe("'self' blob: https://media.example.com");
    expect(csp['connect-src']).toBe("'self' https://media.example.com");
    expect(csp['object-src']).toBe("'none'");
    expect(csp['frame-ancestors']).toBe("'none'");
    expect(csp['form-action']).toBe("'self'");
    expect(csp).toHaveProperty('upgrade-insecure-requests');
  });
  it('relaxes scripts for the development server alone', () => {
    expect(JSON.stringify(policy())).not.toContain('unsafe-eval');
    expect(policy({ isDev: true })['script-src']).toContain("'unsafe-eval'");
    expect(policy({ isHttps: false })).not.toHaveProperty('upgrade-insecure-requests');
  });
  it('lets forms go to the hosted payment pages that are configured, and nowhere else', () => {
    const csp = policy({ paymentOrigins: ['https://pay.bank.example', 'https://checkout.other.example'] });
    expect(csp['form-action']).toBe("'self' https://pay.bank.example https://checkout.other.example");
    expect(csp['connect-src']).toBe("'self' https://media.example.com");
  });
});

describe('other security headers', () => {
  const names = (isDev: boolean) => staticSecurityHeaders({ isDev }).map(({ key }) => key);
  it('asks for https in production, not on localhost', () => {
    expect(names(false)).toContain('Strict-Transport-Security');
    expect(names(true)).not.toContain('Strict-Transport-Security');
  });
});

describe('mediaOrigins', () => {
  it('keeps the origins and refuses anything that is not http', () => {
    expect(mediaOrigins({ MEDIA_ORIGINS: 'https://a.example/x, https://b.example' })).toEqual([
      'https://a.example',
      'https://b.example',
    ]);
    expect(mediaOrigins({ NODE_ENV: 'production' })).toEqual([]);
    expect(() => mediaOrigins({ MEDIA_ORIGINS: 'javascript:alert(1)' })).toThrow(/MEDIA_ORIGINS/);
  });
});

describe('paymentOrigins', () => {
  it('keeps https origins, is empty by default and refuses plain http', () => {
    expect(paymentOrigins({})).toEqual([]);
    expect(paymentOrigins({ PAYMENT_ORIGINS: ' https://pay.bank.example/init?x=1 , https://b.example ' })).toEqual([
      'https://pay.bank.example',
      'https://b.example',
    ]);
    expect(() => paymentOrigins({ PAYMENT_ORIGINS: 'http://pay.bank.example' })).toThrow(/PAYMENT_ORIGINS/);
    expect(() => paymentOrigins({ PAYMENT_ORIGINS: 'data:text/html,x' })).toThrow(/PAYMENT_ORIGINS/);
  });
});
