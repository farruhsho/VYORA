import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';
import { staticSecurityHeaders } from './src/lib/security/headers';
import { mediaOrigins } from './src/lib/security/origins';

/**
 * Cache Components stay off on purpose. They serve a prerendered shell, and the scripts of a prerendered shell cannot
 * carry a per-request nonce (node_modules/next/dist/docs/app/guides/content-security-policy.md). ARCHITECTURE 20.1
 * asks for a nonce policy, so documents render per request and public data is cached per fetch (src/lib/api/server.ts).
 */
export default function config(phase: string): NextConfig {
  const isDev = phase === PHASE_DEVELOPMENT_SERVER;
  /** `npm run build:kit`: the kit with production scripts and the production CSP, for the browser tests only. */
  const isKitBuild = process.env.APP_KIT_BUILD === '1';
  const origins = mediaOrigins();

  return {
    // Files named `*.dev.tsx` / `*.dev.ts` are routes only here. `next build` does not see them.
    pageExtensions: isDev || isKitBuild ? ['dev.tsx', 'dev.ts', 'tsx', 'ts'] : ['tsx', 'ts'],
    /*
     * A kit build never lands in the folder that is deployed. `next build` empties the folder it writes to, so a check
     * build beside a running server takes its own: `APP_BUILD_DIR=.next-check APP_TSCONFIG=<copy> next build`.
     */
    distDir: process.env.APP_BUILD_DIR ?? (isKitBuild ? '.next-kit' : '.next'),
    typescript: {
      tsconfigPath: process.env.APP_TSCONFIG ?? (isKitBuild ? 'tsconfig.kit.json' : 'tsconfig.json'),
    },
    poweredByHeader: false,
    // Local stand only: lets a phone in the home Wi-Fi load the dev server (comma-separated hosts).
    allowedDevOrigins: (process.env.DEV_LAN_HOSTS ?? "").split(",").filter(Boolean),
    transpilePackages: ['@platform/design-tokens'],
    experimental: { globalNotFound: true },
    outputFileTracingRoot: process.env.STAND_ROOT,
    turbopack: {
      root: process.env.STAND_ROOT,
      rules: { '*.css': { loaders: ['@tailwindcss/turbopack'], as: '*.css' } },
    },
    images: {
      formats: ['image/avif', 'image/webp'],
      remotePatterns: origins.map((origin) => new URL('/**', origin)),
      // The development API serves media from localhost; a public host never resolves to a private address.
      dangerouslyAllowLocalIP: isDev || isKitBuild,
      qualities: [75],
    },
    headers: async () => [
      { source: '/:path*', headers: staticSecurityHeaders({ isDev: isDev || isKitBuild }) },
    ],
  };
}
