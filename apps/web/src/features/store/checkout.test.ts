import { afterEach, describe, expect, it, vi } from 'vitest';
import { goToBank } from './checkout';

const SESSION = {
  id: '0192f0c1-0000-7000-8000-000000000600',
  url: 'https://pay.example.test/c/1',
  expiresAt: '2026-12-17T19:00:00.000Z',
};

/** What the browser does when `form-action` of the Content-Security-Policy does not name the bank. */
const refuse = () =>
  document.dispatchEvent(
    Object.assign(new Event('securitypolicyviolation'), { effectiveDirective: 'form-action' }),
  );

afterEach(() => document.querySelectorAll('form').forEach((form) => form.remove()));

describe('goToBank', () => {
  it('posts the fields of a bank that expects a form', () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
    const blocked = vi.fn();
    goToBank({ ...SESSION, formFields: { pg_order_id: '42', pg_sig: 'abc' } }, blocked);
    const form = document.querySelector('form')!;
    expect(form.method).toBe('post');
    expect(form.action).toBe(SESSION.url);
    expect(Object.fromEntries(new FormData(form))).toEqual({ pg_order_id: '42', pg_sig: 'abc' });
    expect(submit).toHaveBeenCalledTimes(1);
    expect(blocked).not.toHaveBeenCalled();
  });

  it('reports a form that the page is not allowed to send, once', () => {
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(refuse);
    const blocked = vi.fn();
    goToBank({ ...SESSION, formFields: { pg_order_id: '42' } }, blocked);
    refuse();
    expect(blocked).toHaveBeenCalledTimes(1);
    expect(document.querySelector('form')).toBeNull();
  });
});
