import type { MetadataRoute } from 'next';
import { SITE } from '@/config/site';

/** Colours of the dark theme, written out because a manifest cannot read CSS variables (surface.base). */
const INK = '#0A0C10';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: SITE.name,
    short_name: SITE.name,
    start_url: '/',
    display: 'standalone',
    background_color: INK,
    theme_color: INK,
    icons: [
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
