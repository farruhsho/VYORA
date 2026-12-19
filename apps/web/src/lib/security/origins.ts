/**
 * Origins that serve media (posters, HLS). They are the only hosts besides our own that the page may load from.
 * `MEDIA_ORIGINS` is a comma-separated list such as `https://media.example.com`. Local development uses the API host.
 */
export function mediaOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const raw = env.MEDIA_ORIGINS ?? (env.NODE_ENV === 'production' ? '' : 'http://localhost:4000');
  return raw
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => {
      const url = new URL(value);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new Error(`MEDIA_ORIGINS: "${value}" is not an http(s) origin`);
      }
      return url.origin;
    });
}

/**
 * Hosted payment pages that receive a posted form (`form-action` of the Content-Security-Policy). Some banks expect the
 * fields of the order as a POST from our page (`CheckoutSession.formFields`); the browser sends it only to a host named
 * here. `PAYMENT_PAGE_ORIGINS` is a comma-separated list of those payment page origins, such as
 * `https://pay.bank.example`. A provider that sends the person on with a plain redirect needs no entry: Freedom Pay is
 * one (its adapter returns `formFields: null` and the browser follows `pg_redirect_url` with a GET). Empty or unset:
 * forms go to our own origin only.
 *
 * Every entry is one exact origin: a wildcard, a path or anything that is not https is refused. next.config.ts calls
 * this once, so a mistake stops the build and the start instead of opening the form to every host or failing every
 * request in the proxy. Plain http is allowed outside production for a local test bank.
 */
export function paymentPageOrigins(env: Record<string, string | undefined> = process.env): string[] {
  const production = env.NODE_ENV === 'production';
  return (env.PAYMENT_PAGE_ORIGINS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => {
      const refuse = (why: string) => new Error(`PAYMENT_PAGE_ORIGINS: "${value}" ${why}`);
      if (value.includes('*')) throw refuse('is a wildcard; name each payment page origin');
      let url: URL;
      try {
        url = new URL(value);
      } catch {
        throw refuse('is not an origin');
      }
      const secure = url.protocol === 'https:' || (!production && url.protocol === 'http:');
      if (!secure) throw refuse(production ? 'is not an https origin' : 'is not an http(s) origin');
      if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
        throw refuse('must be an origin alone, without a path');
      }
      return url.origin;
    });
}
