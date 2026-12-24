/** The whole API, by domain. Domain authors edit only their own `<domain>.routes.ts`. */
import type { RouteDef } from '../route';
import { adminRoutes } from './admin.routes';
import { aiRoutes } from './ai.routes';
import { analyticsRoutes } from './analytics.routes';
import { authRoutes } from './auth.routes';
import { brandingRoutes } from './branding.routes';
import { captionsRoutes } from './captions.routes';
import { catalogRoutes } from './catalog.routes';
import { charactersRoutes } from './characters.routes';
import { engagementRoutes } from './engagement.routes';
import { financeRoutes } from './finance.routes';
import { localizationRoutes } from './localization.routes';
import { marketingRoutes } from './marketing.routes';
import { mediaRoutes } from './media.routes';
import { moderationRoutes } from './moderation.routes';
import { monetizationRoutes } from './monetization.routes';
import { notificationsRoutes } from './notifications.routes';
import { playbackRoutes } from './playback.routes';
import { qualityRoutes } from './quality.routes';
import { securityRoutes } from './security.routes';
import { seoRoutes } from './seo.routes';
import { studioRoutes } from './studio.routes';
import { usersRoutes } from './users.routes';
import { walletRoutes } from './wallet.routes';
import { webhooksRoutes } from './webhooks.routes';

/** An interface, so the compiler refers to the domains by name instead of copying every schema into one type. */
export interface ApiRoutes {
  readonly auth: typeof authRoutes;
  readonly users: typeof usersRoutes;
  readonly catalog: typeof catalogRoutes;
  readonly playback: typeof playbackRoutes;
  readonly engagement: typeof engagementRoutes;
  readonly wallet: typeof walletRoutes;
  readonly monetization: typeof monetizationRoutes;
  readonly notifications: typeof notificationsRoutes;
  readonly studio: typeof studioRoutes;
  readonly captions: typeof captionsRoutes;
  readonly characters: typeof charactersRoutes;
  readonly ai: typeof aiRoutes;
  readonly localization: typeof localizationRoutes;
  readonly quality: typeof qualityRoutes;
  readonly media: typeof mediaRoutes;
  readonly admin: typeof adminRoutes;
  readonly moderation: typeof moderationRoutes;
  readonly analytics: typeof analyticsRoutes;
  readonly finance: typeof financeRoutes;
  readonly marketing: typeof marketingRoutes;
  readonly branding: typeof brandingRoutes;
  readonly seo: typeof seoRoutes;
  readonly security: typeof securityRoutes;
  readonly webhooks: typeof webhooksRoutes;
}

export const routes: ApiRoutes = {
  auth: authRoutes,
  users: usersRoutes,
  catalog: catalogRoutes,
  playback: playbackRoutes,
  engagement: engagementRoutes,
  wallet: walletRoutes,
  monetization: monetizationRoutes,
  notifications: notificationsRoutes,
  studio: studioRoutes,
  captions: captionsRoutes,
  characters: charactersRoutes,
  ai: aiRoutes,
  localization: localizationRoutes,
  quality: qualityRoutes,
  media: mediaRoutes,
  admin: adminRoutes,
  moderation: moderationRoutes,
  analytics: analyticsRoutes,
  finance: financeRoutes,
  marketing: marketingRoutes,
  branding: brandingRoutes,
  seo: seoRoutes,
  security: securityRoutes,
  webhooks: webhooksRoutes,
};

/** Every route as a flat list, for the backend binder, documentation and tests. */
export const routeList: readonly RouteDef[] = Object.values(routes).flatMap((table) =>
  Object.values<RouteDef>(table),
);

export * from './auth.routes';
export * from './users.routes';
export * from './catalog.routes';
export * from './playback.routes';
export * from './engagement.routes';
export * from './wallet.routes';
export * from './monetization.routes';
export * from './notifications.routes';
export * from './studio.routes';
export * from './captions.routes';
export * from './characters.routes';
export * from './ai.routes';
export * from './localization.routes';
export * from './quality.routes';
export * from './media.routes';
export * from './admin.routes';
export * from './moderation.routes';
export * from './analytics.routes';
export * from './finance.routes';
export * from './marketing.routes';
export * from './branding.routes';
export * from './seo.routes';
export * from './security.routes';
export * from './webhooks.routes';
