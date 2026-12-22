'use client';

import type { AuthConfig } from '@platform/contracts';
import { authRoutes } from '@platform/contracts/dist/routes/auth.routes';
import { useQuery } from '@tanstack/react-query';
import { useI18n } from '@/i18n/provider';
import { apiFor } from '@/lib/api/client';
import { authorizationUrl, type OAuthProvider } from './oauth';

const api = apiFor({ auth: authRoutes });

/** Providers whose web client id the owner has entered. Without one there is no button at all (D-007). */
export function availableProviders(config: AuthConfig | undefined): { provider: OAuthProvider; clientId: string }[] {
  return (config?.providers ?? []).flatMap(({ provider, status, clientId }) =>
    status === 'AVAILABLE' && clientId ? [{ provider, clientId }] : [],
  );
}

/** "Continue with Google / Apple" on the sign-in and registration pages. Renders nothing until a provider is set up. */
export function OAuthButtons({ next }: { next: string }) {
  const { t } = useI18n();
  const config = useQuery({
    queryKey: ['auth', 'config'],
    queryFn: ({ signal }) => api.auth.config(undefined, { signal }),
    staleTime: 60_000,
  });
  const providers = availableProviders(config.data);
  if (providers.length === 0) return null;

  const start = (provider: OAuthProvider, clientId: string) => {
    window.location.assign(authorizationUrl(provider, clientId, next, window.location.origin, window.sessionStorage));
  };
  return (
    <div className="grid gap-3" data-testid="oauth-buttons">
      {/* Apple asks for its button to be at least as prominent as the others (HIG, App Review 4.8). */}
      {[...providers]
        .sort((a, b) => (a.provider === 'apple' ? -1 : b.provider === 'apple' ? 1 : 0))
        .map(({ provider, clientId }) => (
          <button
            key={provider}
            type="button"
            onClick={() => start(provider, clientId)}
            className={
              provider === 'apple'
                ? 'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-control bg-black px-4 text-label-lg text-white outline-offset-2 hover:bg-neutral-900 active:scale-[0.98]'
                : 'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-control border border-[#747775] bg-white px-4 text-label-lg text-[#1f1f1f] outline-offset-2 hover:bg-[#f2f2f2] active:scale-[0.98]'
            }
          >
            {provider === 'apple' ? <AppleMark /> : <GoogleMark />}
            {t(provider === 'apple' ? 'auth.continueApple' : 'auth.continueGoogle')}
          </button>
        ))}
      <p className="flex items-center gap-3 text-body-sm text-fg-subtle" aria-hidden>
        <span className="h-px flex-1 bg-line-subtle" />
        {t('auth.orEmail')}
        <span className="h-px flex-1 bg-line-subtle" />
      </p>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

function AppleMark() {
  return (
    <svg width="16" height="18" viewBox="0 0 814 1000" aria-hidden focusable="false" fill="currentColor">
      <path d="M788 341c-6 4-108 62-108 190 0 148 130 200 134 201-1 3-21 72-69 142-43 62-88 123-156 123s-86-39-164-39c-76 0-103 41-165 41s-106-57-156-127C46 790 0 663 0 543c0-194 126-297 250-297 66 0 121 43 162 43 39 0 101-46 176-46 29 0 130 3 200 98zM554 159c31-37 53-88 53-139 0-7-1-14-2-20-50 2-110 34-146 75-28 32-55 83-55 135 0 8 1 16 2 18 3 1 8 1 13 1 45 0 102-30 135-70z" />
    </svg>
  );
}
