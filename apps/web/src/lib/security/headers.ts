interface Header {
  key: string;
  value: string;
}

/** Headers that are the same for every response. The Content-Security-Policy needs a nonce and is set in proxy.ts. */
export function staticSecurityHeaders({ isDev }: { isDev: boolean }): Header[] {
  return [
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    // Older browsers without `frame-ancestors`.
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    // Popups stay usable for the Google and Apple sign-in windows.
    { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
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
