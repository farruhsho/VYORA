export interface CspOptions {
  nonce: string;
  isDev: boolean;
  mediaOrigins: readonly string[];
  /** True when the visitor uses https. Local http development must not be upgraded. */
  isHttps: boolean;
  /**
   * Hosted payment pages of the configured providers that receive a posted form (`form-action`). Exact origins from
   * `paymentPageOrigins()`, never a wildcard.
   */
  paymentPageOrigins?: readonly string[];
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
  isHttps,
  paymentPageOrigins = [],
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
    // The checkout posts the order to the bank's own page when the bank asks for a form (features/store/checkout.ts).
    'form-action': `'self' ${paymentPageOrigins.filter((origin) => !origin.includes('*')).join(' ')}`,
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
