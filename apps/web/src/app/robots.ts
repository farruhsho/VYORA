import type { MetadataRoute } from 'next';
import { connection } from 'next/server';
import { siteOrigin } from '@/config/site';

/** Public pages may be read. Staff areas, the API and personal pages may not, and nothing outside of production. */
export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  if (process.env.APP_ENV_LABEL !== 'PRODUCTION') return { rules: { userAgent: '*', disallow: '/' } };
  return {
    rules: {
      userAgent: '*',
      allow: '/',
      disallow: [
        '/studio',
        '/admin',
        '/api/',
        '/go/',
        '/*/wallet',
        '/*/settings',
        '/*/notifications',
        '/*/login',
        '/*/register',
        '/*/forgot-password',
        '/*/reset-password',
        '/*/verify-email',
        '/*/account-suspended',
        '/*/legal/accept',
        '/*/my-list',
        '/*/profile',
      ],
    },
    sitemap: `${siteOrigin()}/sitemap.xml`,
  };
}
