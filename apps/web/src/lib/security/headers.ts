interface Header {
  key: string;
  value: string;
}

/** This computer: a browser trusts it like https. */
const THIS_COMPUTER = /^(localhost|[^:/]+\.localhost|127(\.\d{1,3}){3}|\[::1\])(:\d+)?$/i;

/**
 * Keeps the window of another site out of ours. Popups stay usable for the Google and Apple sign-in windows. A browser obeys
 * it only on https and on this computer; on a plain address of the home network it does nothing but write an error into the
 * console of every page, so there it is left out. Set in proxy.ts, which knows the address.
 */
export function openerPolicy({ isHttps, host }: { isHttps: boolean; host: string }): string | null {
  return isHttps || THIS_COMPUTER.test(host) ? 'same-origin-allow-popups' : null;
}

/**
 * Headers that are the same for every response. The Content-Security-Policy needs a nonce and the Cross-Origin-Opener-Policy
 * the address of the request: both are set in proxy.ts.
 */
export function staticSecurityHeaders({ isDev }: { isDev: boolean }): Header[] {
  return [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    // Older browsers without `frame-ancestors`.
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    { key: 'X-DNS-Prefetch-Control', value: 'on' },
    {
      key: 'Permissions-Policy',
      value:
        'camera=(), microphone=(), geolocation=(), usb=(), serial=(), bluetooth=(), payment=(self), ' +
        'autoplay=(self), fullscreen=(self), picture-in-picture=(self), web-share=(self)',
    },
    ...(isDev
      ? []
      : [{ key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' }]),
  ];
}
