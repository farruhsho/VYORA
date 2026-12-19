// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import nextConfig from '../../../next.config';
import { contentSecurityPolicy } from './csp';
import { staticSecurityHeaders } from './headers';
import { mediaOrigins, paymentPageOrigins } from './origins';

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

describe('payment pages (form-action)', () => {
  it('lets the order form go to the configured payment pages and nowhere else', () => {
    const origins = paymentPageOrigins({
      NODE_ENV: 'production',
      PAYMENT_PAGE_ORIGINS: 'https://checkout.bank.example, https://pay.bank.example',
    });
    expect(origins).toEqual(['https://checkout.bank.example', 'https://pay.bank.example']);
    expect(policy({ paymentPageOrigins: origins })['form-action']).toBe(
      "'self' https://checkout.bank.example https://pay.bank.example",
    );
    expect(paymentPageOrigins({ NODE_ENV: 'production' })).toEqual([]);
  });
  it('refuses a wildcard, a path and plain http in production', () => {
    for (const value of ['*', 'https://*.bank.example', 'https:', 'https://checkout.bank.example/pay.html']) {
      expect(() => paymentPageOrigins({ PAYMENT_PAGE_ORIGINS: value })).toThrow(/PAYMENT_PAGE_ORIGINS/);
    }
    expect(() =>
      paymentPageOrigins({ NODE_ENV: 'production', PAYMENT_PAGE_ORIGINS: 'http://checkout.bank.example' }),
    ).toThrow(/https/);
    expect(paymentPageOrigins({ PAYMENT_PAGE_ORIGINS: 'http://localhost:4099' })).toEqual([
      'http://localhost:4099',
    ]);
    // A wildcard that reaches the policy some other way is dropped, not written.
    expect(policy({ paymentPageOrigins: ['https://*.example'] })['form-action']).toBe("'self'");
  });
  it('stops the build and the start on a bad value instead of failing every request', () => {
    vi.stubEnv('PAYMENT_PAGE_ORIGINS', 'https://*.bank.example');
    expect(() => nextConfig('phase-production-build')).toThrow(/PAYMENT_PAGE_ORIGINS/);
    vi.stubEnv('PAYMENT_PAGE_ORIGINS', 'https://pay.bank.example');
    expect(() => nextConfig('phase-production-build')).not.toThrow();
  });
});
