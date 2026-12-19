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
 * Origins of the hosted payment pages of the configured payment providers, for the `form-action` of the
 * Content-Security-Policy: a bank that expects the order as a posted form (`formFields` of the checkout) is refused by
 * the browser unless its origin is named there. A bank reached by a plain redirect needs no entry.
 *
 * `PAYMENT_ORIGINS` is a comma-separated list of https origins, for example the origin of the payment page
 * (`pg_redirect_url`) that Freedom Pay returns; take the exact host from the provider's contract or its sandbox. Read at
 * run time. Unset: none, so `form-action` stays `'self'`.
 */
export function paymentOrigins(env: Record<string, string | undefined> = process.env): string[] {
  return (env.PAYMENT_ORIGINS ?? '')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean)
    .map((value) => {
      const url = new URL(value);
      // Card data is typed on that page: never over plain http.
      if (url.protocol !== 'https:') throw new Error(`PAYMENT_ORIGINS: "${value}" is not an https origin`);
      return url.origin;
    });
}
