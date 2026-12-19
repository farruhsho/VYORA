export interface CspOptions {
  nonce: string;
  isDev: boolean;
  mediaOrigins: readonly string[];
  /** Hosted payment pages that may receive a posted form (`PAYMENT_ORIGINS`, see `paymentOrigins`). */
  paymentOrigins?: readonly string[];
  /** True when the visitor uses https. Local http development must not be upgraded. */
  isHttps: boolean;
}

/**
 * Extra hosts a feature needs, added here and nowhere else. `'strict-dynamic'` already trusts scripts that a trusted
 * script loads, so an SDK usually needs only `connect`, `img` and `frame` entries.
 */
const EXTRA: Record<'connect' | 'img' | 'frame', readonly string[]> = { connect: [], img: [], frame: [] };

/**
 * Nonce policy (ARCHITECTURE 20.1). `'self'` and `https:` behind `'strict-dynamic'` are ignored by current browsers and
 * are the fallback for old ones.
 *
 * `style-src-attr 'unsafe-inline'`: React and next/image print `style="…"` attributes in server HTML, and a nonce cannot
 * cover attributes. `<style>` elements still need the nonce, and an attribute cannot run script or load a font.
 */
export function contentSecurityPolicy({
  nonce,
  isDev,
  mediaOrigins,
  paymentOrigins = [],
  isHttps,
}: CspOptions): string {
  const media = mediaOrigins.join(' ');
  const directives: Record<string, string> = {
    'default-src': "'self'",
    // React needs eval for its development stack traces only.
    'script-src': `'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ''}`,
    'style-src': `'self' ${isDev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    'style-src-attr': "'unsafe-inline'",
    'img-src': `'self' blob: data: ${media} ${EXTRA.img.join(' ')}`,
    // hls.js plays through MediaSource, which is a `blob:` address. Its worker is a file of ours.
    'media-src': `'self' blob: ${media}`,
    'worker-src': "'self'",
    'connect-src': `'self' ${media} ${EXTRA.connect.join(' ')}${isDev ? ' ws: wss:' : ''}`,
    'font-src': "'self'",
    'frame-src': EXTRA.frame.length > 0 ? EXTRA.frame.join(' ') : "'none'",
    'object-src': "'none'",
    'base-uri': "'none'",
    // Our own forms, and the payment page of a bank that takes the order as a posted form.
    'form-action': `'self' ${paymentOrigins.join(' ')}`,
    'frame-ancestors': "'none'",
    'manifest-src': "'self'",
    ...(isHttps ? { 'upgrade-insecure-requests': '' } : {}),
  };
  return Object.entries(directives)
    .map(([name, value]) => `${name} ${value}`.replace(/\s+/g, ' ').trim())
    .join('; ');
}

/** 128 random bits, base64. */
export function createNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}
