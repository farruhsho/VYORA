import type { CheckoutSession } from '@platform/contracts';

/** What the buyer pays for: the return page words its result after it. */
export type CheckoutKind = 'coins' | 'plan';

export interface CheckoutReturn {
  kind: CheckoutKind;
  /** Localized path to go back to once the bank has answered, usually the locked episode. Null = the wallet. */
  to: string | null;
}

/** The page of the bank lies between leaving and coming back, so this tab keeps where the person came from. */
const KEY = 'app_checkout_return:';

export function rememberReturn(checkoutId: string, value: CheckoutReturn): void {
  try {
    sessionStorage.setItem(KEY + checkoutId, JSON.stringify(value));
  } catch {
    // Storage is blocked: the return page then offers the wallet instead of the episode.
  }
}

export function readReturn(checkoutId: string): CheckoutReturn | null {
  try {
    const raw = sessionStorage.getItem(KEY + checkoutId);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<CheckoutReturn>;
    const kind = value.kind === 'plan' ? 'plan' : 'coins';
    // Only a path of this site: a value from storage is never trusted with a full address.
    const to = typeof value.to === 'string' && /^\/(?![/\\])[^\s\\]*$/.test(value.to) ? value.to : null;
    return { kind, to };
  } catch {
    return null;
  }
}

/**
 * Leaves for the payment page of the bank. Card data is typed there, never here. Some banks expect the fields of the
 * order as a form: then the browser posts them, as the bank asks. The `form-action` of the Content-Security-Policy has
 * to name the bank for that; while it does not, the browser refuses the form and `onBlocked` says so.
 */
export function goToBank({ url, formFields }: CheckoutSession, onBlocked: () => void): void {
  if (!formFields) {
    window.location.assign(url);
    return;
  }
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = url;
  form.hidden = true;
  for (const [name, value] of Object.entries(formFields)) {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.append(input);
  }
  const refused = (event: SecurityPolicyViolationEvent) => {
    if (event.effectiveDirective !== 'form-action') return;
    document.removeEventListener('securitypolicyviolation', refused);
    form.remove();
    onBlocked();
  };
  document.addEventListener('securitypolicyviolation', refused);
  document.body.append(form);
  form.submit();
}
