# Web app

Next.js 16 app with three areas and one server: the viewer at `/{locale}`, Creator Studio at `/studio` and Super Admin at `/admin`. It talks to the API through `/api` on its own origin.

Next.js 16 differs from older versions. Read [AGENTS.md](AGENTS.md) before you change routing, rendering or caching.

## Start

```bash
npm run dev          # http://localhost:3000, needs the API on http://localhost:4000
npm run kit:media    # once: pictures and HLS episodes for the component kit
```

Copy `.env.example` to `.env.local` when a default does not fit.

| Variable               | Read                  | Meaning                                                                                                                                                                                                                                            |
| ---------------------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `API_INTERNAL_URL`     | at run time           | The API as this server reaches it. The browser never sees it.                                                                                                                                                                                      |
| `PUBLIC_WEB_URL`       | at run time           | Public origin for canonical addresses, hreflang and the sitemap                                                                                                                                                                                    |
| `MEDIA_ORIGINS`        | at build and run time | Hosts of posters and video. Anything else is blocked by the Content-Security-Policy.                                                                                                                                                               |
| `APP_ENV_LABEL`        | at run time           | `PRODUCTION`, `STAGING` or `DEV`. Search engines are let in only for `PRODUCTION`.                                                                                                                                                                 |
| `PAYMENT_PAGE_ORIGINS` | at build and run time | Exact origins of payment pages that receive a posted order form (`form-action`), such as `https://pay.bank.example`. No wildcard; a bad value stops the build and the start. Freedom Pay needs none: it sends the person on with a plain redirect. |

`next build` needs network access once, because `next/font` downloads the fonts and then serves them from our origin.

## Component kit

`/en/dev/kit` shows every shared component in its states, in all languages. Look there before you build a new one. Files named `*.dev.tsx` and `*.dev.ts` are routes only in `next dev` and in `npm run build:kit`. A production build does not contain them.

## Add a screen

Copy the closest working example:

| Area           | Example                                        | Shows                                                |
| -------------- | ---------------------------------------------- | ---------------------------------------------------- |
| Viewer         | `src/app/[locale]/(viewer)/discover`           | Guest session, loading, empty and error states       |
| Marketing page | `src/app/[locale]/(marketing)/page.tsx`        | Server data, SEO, structured data                    |
| Account        | `src/app/[locale]/(account)/settings/security` | Page that needs a sign-in                            |
| Studio, Admin  | `src/app/(staff)/admin/audit`                  | Permission, filters in the URL, table, cursor paging |

1. **Feature:** put the UI and its API calls into `src/features/<name>/`. A file under `src/app/` only connects it to an address.
2. **Page:** for public pages return `pageMetadata({ … })` from `generateMetadata`. It sets the canonical address, hreflang and the robots rule. Pass `index: false` until the page may appear in search.
3. **Access:** `(account)` and `(staff)` already check the session. A staff page also wraps its content in `<PermissionGate permission="…">`. Use `useSession().can('…')` to hide a button. Both only change what is drawn. The API decides what is allowed.
4. **Navigation:** set `ready: true` for the entry in `src/config/nav.ts`. A test fails when this flag and the page files disagree. New account paths also go into `src/config/areas.ts`.
5. **States:** every screen needs loading, empty, error and, for staff, no permission. `DataTable`, `EmptyState`, `ErrorState` and `LoadingRegion` cover them.

Do not add a page without a working API behind it.

### Call the API

In a client component, with the route file of one domain:

```ts
import { walletRoutes } from '@platform/contracts/dist/routes/wallet.routes';
import { apiFor } from '@/lib/api/client';

const api = apiFor({ wallet: walletRoutes });
const wallet = useQuery({
  queryKey: ['wallet'],
  queryFn: ({ signal }) => api.wallet.getWallet(undefined, { signal }),
});
```

- Types may come from `@platform/contracts`. Values must come from `@platform/contracts/dist/<file>`, because the root would pull every route into the browser. ESLint checks this.
- The client refreshes the session, sends the CSRF header and throws `ApiError`.
- A failed mutation shows a toast by itself. Set `meta: { handlesError: true }` when the form shows the error.
- Create an idempotency key with `newIdempotencyKey()` when the person starts the action, and reuse it for every retry.
- Wait for `useSession().ready` before a call that guests may make too.
- On the server use `publicApi` for data that everybody may see and `sessionApi` for data of one person.

### Video

`VerticalVideoPlayer` plays a playback grant and nothing else. `usePlayback` gets the grant, renews it, sends heartbeats and progress, and ends the session. `PlayerPager` is the swipe list and keeps at most three players. See `_kit/PlayerDemo.tsx`.

## Strings

All words live in `src/i18n/messages/<language>/<namespace>.json`. English is the source.

```tsx
const { t, format, path } = useI18n(); // client
const { t } = getI18n(locale); // server
t('access.unlockFor', { coins: t('common.coins', { n: 30 }) });
```

- **Every new key needs English and Russian.** TypeScript fails without them.
- Other languages may lag behind. A missing message shows in English, the server logs it, and the report counts it: `npm run i18n:report`, or `npm run i18n:report -- --missing ar` for the keys.
- Arabic is a draft that no native speaker has reviewed.
- Use plural forms, never `n + ' coins'`. Dates, numbers and money go through `format`.
- The product name is `{brand}` in a message and `SITE.name` in code. Never type it.
- A client component can use only the namespaces of its shell (`CLIENT_NAMESPACES` in `src/i18n/server.ts`).
- Studio and Admin exist in English and Russian. People with another language get English there.
- A new language: add its folder, then list it in `src/i18n/messages/index.ts`.

## Styles

Colours, sizes and type come from `packages/design-tokens` as Tailwind classes: `bg-surface-1`, `text-fg-muted`, `type-title-md`, `rounded-card`. Component values are variables: `bg-(--vy-button-primary-bg)`. Do not write hex values.

- Use `ms-`, `me-`, `ps-`, `pe-`, `start-` and `end-` instead of left and right, so Arabic mirrors by itself. Add `flip-rtl` to arrows.
- One `primary` button per view.
- Chinese, Japanese and Korean use the fonts of the system. Web fonts for them weigh several megabytes.

## Security

- `src/proxy.ts` sets a Content-Security-Policy with a new nonce for every document. Pages are therefore rendered per request, and Cache Components are off.
- A script of another company needs its hosts in `EXTRA` in `src/lib/security/csp.ts`. Inline scripts and event attributes do not run.
- The session lives in httpOnly cookies. No token is ever visible to a script.

## Test

```bash
npm run lint
npm run typecheck
npm test             # vitest: logic and components
npm run build
npm run build:kit    # then:
npm run test:e2e     # Playwright in the installed Chrome
```

- Unit tests sit next to the code. `test/render.tsx` renders with all providers, `test/network.ts` answers API calls.
- Browser tests run the kit build, so they see the real Content-Security-Policy. `e2e/api-stub.mts` stands in for the API. Its answers are typed by the contracts.
- `test-results/kit` and `test-results/pages` hold the screenshots in English, Russian and Arabic, at phone and desktop width. Look at them after a visual change.
- After a change run `build:kit` again. `test:e2e` does not build.
