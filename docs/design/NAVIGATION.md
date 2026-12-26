# DASTOVIA navigation and information architecture

**Status:** v0.2 draft, 2026-12-16. Owner: UX architect. Covers brief 1 sections 7.2-7.5, 9, 12, 15 and the screens briefs 3, 4 and 5 add.
**Inputs:** `docs/design/BRAND.md`, `packages/design-tokens/tokens.json`, `docs/PRODUCT_REQUIREMENTS.md` (PRD, IDs like `FEED-006`), `docs/BUSINESS_RULES.md` (IDs like `BR-201`), decisions D-001..D-014.
**Companions:** `SCREENS.md` (every screen, screen IDs V01-V34, S01-S28, A01-A46), `COMPONENTS.md`, `USER_FLOWS.md`.
**Authority:** endpoint paths written here and in SCREENS.md are *proposed*. `packages/contracts/src/routes.ts` is authoritative once it exists; reconcile names there, not here.

Token names in this doc are semantic paths from `tokens.json` (for example `size.tabbar-height`, `breakpoint.md`, `surface.1`). External claims carry a source URL (section 13).

---

## 0. Navigation principles

| # | Principle | Consequence |
|---|---|---|
| P1 | Content first, one hand | The app opens on the feed. The web opens on the landing page (SEO, brief 3), with "Start watching" one tap away. |
| P2 | Server decides access | No route is "the locked screen". Lock state is a render state of the player/feed returned by the access resolver (BR-200, BR-201). Guards on routes protect *accounts and roles*, never content entitlement. |
| P3 | Tabs navigate, they don't act | Apple HIG: "Use a tab bar to support navigation, not to provide actions" ([HIG tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars)). Unlock, buy and watch-ad are never tabs. |
| P4 | Every state has a URL | Shareable: series, episode (player), genre, collection, search query, wallet sub-pages. Transient: sheets use `?sheet=` so browser/Android back closes them. |
| P5 | Two taps to language | Audio language and subtitles are reachable in 2 taps from any playing video (BRAND section 12): tap the screen, tap `languages`. |
| P6 | Consistent help | Help sits in the same place on every surface: Profile > Help (app, mobile web), rail footer (desktop), `?` icon in Studio/Admin top bar (WCAG 2.2 SC 3.2.6, [WCAG 2.2](https://www.w3.org/TR/WCAG22/)). |
| P7 | Context survives auth | Any auth wall returns the user to the exact screen and sheet that triggered it (locked Ep 11 reopens its unlock sheet with real offers). |
| P8 | Price before tap | Every control that spends or earns shows the amount on the control itself (BRAND section 3). |

---

## 1. Surfaces and shells

| Surface | Client | Shell by breakpoint (`breakpoint.*`) | Primary nav |
|---|---|---|---|
| Viewer, web | Next.js 16 (D-002, D-005) | compact and sm (<840): top app bar `size.topbar-height` 56 + bottom tab bar `size.tabbar-height` 56 + safe area. md (840-1199): left rail `size.sidebar-collapsed` 72 (icon + 12px caption label). lg (≥1200): sidebar `size.sidebar-width` 264. xl (≥1600): sidebar 264, content capped at `size.content-max` 1440 and centred | 5 tabs (compact) / rail (md+) |
| Viewer, app | Flutter (Android, iOS) | Phones: bottom navigation bar, 5 destinations. Tablets ≥840 wide: navigation rail (Flutter's `NavigationRail` is "meant for layouts with wide viewports", typically three to five destinations: [API](https://api.flutter.dev/flutter/material/NavigationRail-class.html)) | 5 tabs |
| Creator Studio | Next.js, `/studio` (D-005) | Desktop-first. lg+: global sidebar 264 + project sub-nav 240 + work area. md: sidebar collapses to 72. compact/sm: "review mode" only (approvals, queue, costs; editors show a "Use a larger screen" notice) | Sidebar + episode pipeline stepper |
| Super Admin | Next.js, `/admin` (D-005) | Desktop-first. lg+: grouped sidebar 264 + content + optional detail drawer 480. md: sidebar 72. compact/sm: read-only dashboards, approvals inbox, moderation decisions; config editors blocked with notice | Grouped sidebar + command palette |

Media chrome (player, locked overlay) is always the dark theme (`tokens.json` theme description). Admin may use the light theme (BRAND 5.3).

---

## 2. Viewer information architecture

```
DASTOVIA viewer
├── Landing (web only, public)                       V01
├── For You  ── vertical feed [For You | Following | Trending]   V02
│     └── series mode (player) /series/:slug/ep/:n   V10 (+ locked state V11)
├── Discover
│     ├── Home (rails)                               V03
│     ├── Trending                                   V04
│     ├── Explore (genre grid + filters)             V05
│     │     ├── Genre page                           V07
│     │     ├── Collection page (editorial)          V07
│     │     └── Language page                        V34
│     └── Search                                     V06
├── Rewards (registered; guests see a preview)
│     ├── Rewards hub (check-in, watch ad, tasks preview) V13
│     ├── Tasks                                      V14
│     └── Ad reward flow                             V15
├── My List
│     ├── Continue watching                          V21
│     ├── Favorites                                  V20
│     ├── Following (series)                         V20 (tab)
│     ├── Watch history                              V19
│     └── Unlocked episodes                          V19 (tab)
├── Profile
│     ├── Wallet ── Coin store / History             V12, V17
│     ├── Premium                                    V16
│     ├── Notifications inbox                        V22
│     ├── Settings ── Language / Account / Security / Playback / Notifications / Privacy / Delete   V23, V24, V29
│     ├── Help & support, report history             V28
│     └── Legal
├── Series details (full screen, from anywhere)      V08
│     └── Episode list                               V09
└── Auth: Login / Register (+ age gate, consent, merge) / Password recovery / Verify email   V25-V27
```

Cross-cutting entry points: coin balance chip (Discover, Rewards, Profile headers; tap → Wallet), bell with unread badge (Discover header; Profile row), search (feed top bar, Discover header, desktop rail).

---

## 3. Mobile app bottom tabs (decision)

**Decision N-D1: keep the founder's five tabs**, in this order: **For You · Discover · Rewards · My List · Profile**.

| Tab | Icon (Lucide, BRAND 7) | Root route | Why it earns a tab | Guest behaviour |
|---|---|---|---|---|
| For You | `house` (filled when active) | `/feed` | Core loop; cold start target (NFR-PERF-01) | Full access to free content |
| Discover | `compass` | `/discover` | Browse/search; houses Home, Trending, Explore, Search, so the brief's separate "Home/Trending/Explore" screens don't consume tabs | Full access |
| Rewards | custom `coin` / `coins` | `/rewards` | Daily check-in is the main D1/D7 retention lever (RWD-001); rewards must be one tap away to work | Preview screen: what you can earn + "Create a free account" (BR-757). No claim buttons |
| My List | `bookmark` | `/my-list` | Continue watching and favorites are the return path (J-18) | Works on the guest session (GUEST-002); banner "Sign up to keep this on all devices" |
| Profile | `user-round` | `/profile` | Wallet, Premium, settings, help | Sign-in card + language, playback, privacy, help, legal |

Alternatives considered and rejected:
- *Search as a tab*: search is a task, not a destination; it lives in Discover's header and the feed top bar (1 tap from both).
- *Wallet as a tab*: spending happens in context (locked sheet). Balance is always visible as a chip; Rewards already shows the balance header.
- *Notifications as a tab*: low frequency; the bell badge suffices (NOTIF-001).

Tab behaviour rules:
- Each tab keeps its own stack (go_router `StatefulShellRoute.indexedStack`: "separate Navigators for each of its nested branches"; switching uses `goBranch` and restores the branch stack, [API](https://pub.dev/documentation/go_router/latest/go_router/StatefulShellRoute-class.html)). The same rule applies on web via per-tab scroll and filter restoration in `sessionStorage`.
- Re-tapping the active tab: pops to the tab root; if already at root, scrolls to top; on For You at the top item, refreshes the feed (new `feed_session_id`).
- Android system back on a tab root that isn't For You goes to For You; back on For You root exits.
- Feed and full-screen player hide the tab bar? **No** on the For You root (TikTok pattern, one-handed switching); **yes** in series-mode player and Series details (immersive, root-level routes).
- Badges: Rewards shows a dot when today's check-in or a task reward is claimable (from `GET /rewards/summary`). Profile shows a dot when premium is in `grace`/`on_hold` (BR-616) or when legal re-acceptance is pending (BR-1411). No numeric badges except the bell.
- Tab labels are always visible (never icon-only) and may wrap to 2 lines in long locales; never truncated (BRAND 3).

---

## 4. Web viewer chrome by breakpoint

```
compact / sm  (<840)                         md (840-1199)                          lg+ (>=1200)
+--------------------------+    +----+--------------------------------+   +------------+-----------------------------------------+
| [logo]   [search] [bell] |    |logo|                  [coins] [ava] |   | DASTOVIA      |                       [search] [coins][ava]|
|                          |    | FY |                                |   | For You    |                                          |
|        page content      |    | Dis|      page content              |   | Discover   |   page content (max 1440, centred at xl) |
|                          |    | Rew|      (feed = centred 9:16      |   | Rewards    |   feed = centred 9:16 column, full      |
|                          |    | MyL|       column + side rail)      |   | My List    |   viewport height, action rail beside   |
|                          |    | Not|                                |   | Notifs     |   it, not over it (BRAND 11)            |
+--------------------------+    | Pro|                                |   | Profile    |                                          |
|ForYou Disc Rew MyList Pro|    | ?  |                                |   | --------   |                                          |
+--------------------------+    +----+--------------------------------+   | Premium CTA|                                          |
 bottom tabs 56 + safe area      rail 72, label caption 12px               | Help  Lang |                                          |
                                                                           +------------+-----------------------------------------+
```

- The top app bar on compact is hidden on `/feed` (the feed draws its own transparent top bar over `overlay.media-top`).
- Desktop rail adds two items not in the mobile tab bar: **Search** (lg: inline field in the top bar instead) and **Notifications**. Rail footer: Premium upsell card (hidden for premium users), Help, UI language.
- Coin balance chip (`CoinBalance`, COMPONENTS.md) sits top-right on md+; on compact it appears in Discover/Rewards/Profile headers only.
- Skip link "Skip to content" is the first focusable element on every page; the rail is a `nav` landmark with `aria-current="page"`.

---

## 5. Web route map (Next.js App Router)

### 5.1 URL rules

**Decision N-D2: viewer URLs are locale-prefixed; Studio and Admin are not.** Needed for localized, hreflang-linked public pages (brief 3: "correct localized URLs, hreflang relationships"). Studio and Admin take the UI language from the account preference.

| Locale (NFR-I18N-01) | URL segment | hreflang |
|---|---|---|
| en-US | `en` | `en-US` (also `x-default`) |
| en-GB | `en-gb` | `en-GB` |
| ru, it, de, es, fr, ar, tr, kk, ky, ja, ko, hi | same 2-letter code | same |
| uz-Latn | `uz` | `uz-Latn` |
| zh-Hans | `zh` | `zh-Hans` |

- Bare paths (`/`, `/series/x`) are redirected by `proxy.ts` to `/{locale}/...`. Locale order: `app_locale` cookie > account preference (cookie mirrors it) > `Accept-Language` best match > `en`. In Next.js 16 the `middleware` convention is deprecated and renamed `proxy`; it runs before routes render and defaults to the Node.js runtime ([proxy.js](https://nextjs.org/docs/app/api-reference/file-conventions/proxy)).
- A shared link in another language is **never** auto-redirected. If the account UI language differs from the URL locale, show a dismissible banner "View in Русский?" (switches segment, same path).
- Series slugs: `{localized-title-slug}-{shortId}` (shortId = 6 base32 chars of series ID). Resolution is by shortId; a stale or foreign-language title part 308-redirects to the canonical slug for that locale. Titles can change without breaking links.
- `<html lang dir>` comes from the locale; `ar` sets `dir="rtl"` (NFR-I18N-03).
- Query keys: `sheet` (`episodes|lang|report|share|unlock|speed`), `next` (post-auth return path, same-origin relative paths only, validated), `ref` (share attribution), `utm_*`.

### 5.2 File tree

```
apps/web/src/
  proxy.ts                          locale redirect (skips /studio, /admin, /go, /api, sitemaps, robots); coarse auth-cookie presence check for /studio, /admin, (account) paths
  app/
    layout.tsx                      fonts (BRAND 6), tokens CSS, theme
    robots.ts                       allow public pages; disallow /studio, /admin, /api, /go and the account paths; lists every sitemap file
    sitemaps/{series,episodes,genres,collections,languages}/sitemap.ts   split with generateSitemaps; indexable URLs only (UR-10)
    go/[code]/route.ts              tracked short link: records the click (C-LINK), redirects to a DASTOVIA path
    [locale]/
      layout.tsx                    i18n provider, <html lang dir>, consent (CMP) bootstrap
      (marketing)/page.tsx          V01 landing                              SSR+ISR  index
      (viewer)/layout.tsx           ViewerShell (tabs/rail), guest-session bootstrap, player singleton host
      (viewer)/feed/page.tsx        V02
      (viewer)/discover/page.tsx    V03            .../trending/page.tsx V04   .../explore/page.tsx V05
      (viewer)/discover/genre/[slug]/page.tsx       V07   .../collection/[slug]/page.tsx V07
      (viewer)/discover/language/[lang]/page.tsx    V34
      (viewer)/search/page.tsx      V06
      (viewer)/series/[slug]/page.tsx               V08 + public layer V30
      (viewer)/series/[slug]/episodes/page.tsx      V09
      (viewer)/series/[slug]/ep/[n]/page.tsx        V10 (+ V11 state); a document request renders V31 (player in flow + text)
      (viewer)/rewards/page.tsx     V13   rewards/tasks/page.tsx V14   rewards/ad/page.tsx V15
      (viewer)/my-list/[[...tab]]/page.tsx          V19-V21 (tabs: continue|favorites|following|history|unlocked)
      (viewer)/profile/page.tsx     V18
      (viewer)/@modal/default.tsx   null
      (viewer)/@modal/(.)login/page.tsx             V25 as modal over current page
      (viewer)/@modal/(.)register/page.tsx          V26 as modal
      (viewer)/@modal/(.)series/[slug]/episodes/page.tsx   V09 as side drawer (md+) / sheet (compact)
      (account)/layout.tsx          guard G-ACCOUNT (server)
      (account)/wallet/page.tsx     V12   wallet/history/page.tsx V12b   wallet/coins/page.tsx V17
      (account)/premium/page.tsx    V16   (guests may view plans; purchase requires account, handled in-page)
      (account)/notifications/page.tsx              V22
      (account)/settings/page.tsx   settings index  settings/language V23 (guest-allowed, see 5.3)  settings/account V24
      (account)/settings/{playback,notifications,privacy,delete-account}/page.tsx   V24 sub-pages   settings/security V29   settings/devices → security#devices
      (auth)/login/page.tsx         V25   register/page.tsx V26   forgot-password V27   reset-password V27b   verify-email
      (help)/support/page.tsx       V28   support/new   support/tickets/[id]   report/[type]/[id] (deep-linkable report form)
      (help)/legal/[doc]/page.tsx   terms|privacy|guidelines|licenses        SSR  index
      (help)/copyright-notice/page.tsx   public DMCA/EU notice form (BR-1320)
      (help)/delete-account/page.tsx     public deletion instructions page for users without the app (BR-1430, PRD J-20 [S6])
      (system)/legal/accept/page.tsx     blocking re-acceptance (BR-1411)
      (system)/account-suspended/page.tsx   (AUTH-008)
      (system)/unavailable/page.tsx      region not served (J-01 F3)
    studio/                         section 9
    admin/                          section 10
    not-found.tsx, error.tsx, global-error.tsx
```

Intercepting routes give modal login/register and an episodes drawer that keep the page behind them, while a direct visit or refresh renders the full page ("when navigating ... by clicking a shareable URL or by refreshing the page, the entire ... page should render instead of the modal", [intercepting routes](https://nextjs.org/docs/app/api-reference/file-conventions/intercepting-routes)). The `(.)` matcher counts route segments, not `@slot` folders or route groups; verify the exact matcher level during implementation.

### 5.3 Route table (viewer)

Guard codes are defined in section 8. Render: SSR = server-rendered per request, ISR = server-rendered + revalidated (≤ 60 s, NFR-PERF-11), CSR = client data after SSR shell. Index = robots policy (brief 3: never index wallet, payment, history, private profiles).

| Path (after `/{locale}`) | Screen | Guard | Render | Index |
|---|---|---|---|---|
| `/` | V01 Landing | G-PUBLIC | ISR | yes |
| `/feed?mode=for_you\|following\|trending` | V02 Feed | G-GUEST | SSR shell + CSR | no (`noindex`) |
| `/discover` | V03 Home | G-GUEST | SSR + CSR rails | yes (guest variant) |
| `/discover/trending` | V04 Trending | G-GUEST | ISR | yes |
| `/discover/explore` | V05 Explore | G-GUEST | ISR | yes |
| `/discover/genre/{slug}`, `/discover/collection/{slug}` | V07 with public layer V32, V33 | G-GUEST | ISR | yes, through the index gate; filter and sort variants `noindex` |
| `/discover/language/{lang}` | V34 Language landing | G-GUEST | ISR | yes, through the index gate |
| `/search?q=&genre=&lang=&status=` | V06 Search | G-GUEST | CSR | no |
| `/series/{slug}` | V08 Series with public layer V30 | G-GUEST | ISR (public), CSR overlay for per-user lock state | yes, through the index gate; 18+ `noindex` |
| `/series/{slug}/episodes` | V09 Episode list | G-GUEST | ISR + CSR states | no: canonical is `/series/{slug}`, which lists the same episodes |
| `/series/{slug}/ep/{n}` | V10 Player / V11 Locked; direct visit V31 | G-GUEST | ISR text and metadata + CSR player | free episodes through the index gate; all others `noindex,follow`, not in sitemaps (N-D7) |
| `/rewards`, `/rewards/tasks` | V13, V14 | G-GUEST (preview) / claims need G-ACCOUNT | CSR | no |
| `/rewards/ad?purpose=coins\|unlock&episode={id}` | V15 | G-ACCOUNT | CSR | no |
| `/my-list/{continue\|favorites\|following\|history\|unlocked}` | V19-V21 | G-GUEST (`following`, `unlocked`: G-ACCOUNT) | CSR | no |
| `/profile` | V18 | G-GUEST | CSR | no |
| `/wallet`, `/wallet/history`, `/wallet/coins` | V12, V17 | G-ACCOUNT | CSR | no |
| `/premium` | V16 | G-GUEST (view) / G-ACCOUNT (buy) | SSR + CSR | no |
| `/notifications` | V22 | G-ACCOUNT | CSR | no |
| `/settings/language` | V23 | G-GUEST | CSR | no |
| `/settings/security` (`/settings/devices` redirects to `#devices`) | V29 | G-ACCOUNT; changes G-REAUTH | CSR | no |
| `/settings`, `/settings/{account,notifications,privacy,delete-account}` | V24 | G-ACCOUNT (`privacy` also guest: "Clear data on this device", GUEST-005) | CSR | no |
| `/settings/playback` | V24 | G-GUEST | CSR | no |
| `/login`, `/register`, `/forgot-password`, `/reset-password?token=`, `/verify-email?token=` | V25-V27 | G-ANON (signed-in users are sent to `next` or `/feed`) except verify/reset (any) | SSR | no |
| `/support`, `/support/new`, `/support/tickets/{id}` | V28 | G-PUBLIC / tickets G-ACCOUNT | SSR | `/support` yes |
| `/report/{series\|episode}/{id}` | V28 report form | G-GUEST (rate-limited, SOC-004) | CSR | no |
| `/legal/{doc}`, `/copyright-notice`, `/delete-account` | legal | G-PUBLIC | SSR | yes |
| `/legal/accept` | re-acceptance | G-ACCOUNT | SSR | no |
| `/r/{code}` | referral landing (P2) | G-PUBLIC | SSR | no |
| `/go/{code}` (no locale prefix) | campaign short link, no screen: 302 to the target in the visitor's locale | G-PUBLIC | route handler | no (robots disallow) |

**Index gate (UR-10, SCREENS V30-V34 contract).** "Yes" above means the route *may* be indexed. A page is indexable only when its content is published, its text in that locale is human-reviewed and it is not thin; otherwise it is served `noindex,follow` and left out of sitemaps and hreflang sets. Sitemap files use Next.js `sitemap.ts` with `generateSitemaps` and per-URL language alternates ([docs](https://nextjs.org/docs/app/api-reference/functions/generate-sitemaps); Google's limit of 50,000 URLs per sitemap is noted there).

---

## 6. Mobile route map (go_router)

go_router (latest 18.2.1, publisher flutter.dev) supports path/query templates, sub-routes, redirection and multiple navigators via `ShellRoute` ([pub.dev](https://pub.dev/packages/go_router)). **Decision N-D3: app paths equal the web paths minus the `/{locale}` prefix**, so a universal/app link maps by stripping one segment (section 7).

```
GoRouter(
  initialLocation: '/feed',
  refreshListenable: sessionNotifier,          // auth, entitlement, legal-accept, suspension changes
  redirect: globalGuard,                       // section 8.3
  routes: [
    StatefulShellRoute.indexedStack(builder: AppShell /* NavigationBar or NavigationRail */, branches: [
      Branch(For You):  /feed                       V02   (?mode=for_you|following|trending)
      Branch(Discover): /discover                   V03
                        /discover/trending          V04
                        /discover/explore           V05
                        /discover/genre/:slug       V07
                        /discover/collection/:slug  V07
                        /discover/language/:lang    V34
                        /search                     V06   (?q=)
      Branch(Rewards):  /rewards                    V13
                        /rewards/tasks              V14
      Branch(My List):  /my-list/:tab               V19-V21  (tab default 'continue')
      Branch(Profile):  /profile                    V18
                        /wallet  /wallet/history  /wallet/coins     V12, V17
                        /premium                    V16
                        /notifications              V22
                        /settings  /settings/:section               V23, V24, V29 (security)
                        /support  /support/new  /support/tickets/:id   V28
    ]),
    // root navigator: full screen, no tab bar
    /series/:slug                                   V08
    /series/:slug/episodes                          V09
    /series/:slug/ep/:n                             V10 / V11 (?sheet=unlock|episodes|lang|report|share|speed)
    /rewards/ad                                     V15 (?purpose=coins|unlock&episode=)  modal page, opaque
    /auth                                           V25/V26 entry sheet (?from=<path>&reason=locked|rewards|follow|purchase)
    /login  /register  /forgot-password  /reset-password  /verify-email   V25-V27
    /merge                                          guest-merge prompt (post-auth, BR-750)
    /report/:type/:id                               V28 report sheet
    /legal/:doc  /legal/accept                      legal, re-acceptance
    /account-suspended  /unavailable  /update-required (min_app_version)
  ])
```

- Sheets (`?sheet=`) are pushed as modal pages so Android back and iOS swipe-down close them and the URL reflects them (P4).
- The player singleton lives above the shell (`VideoSurfaceHost`), so moving between `/feed` and `/series/:slug/ep/:n` hands the same decoder over without a restart (FEED-002, NFR-PERF-10: ≤ 3 players alive, 1 decoder playing).
- Studio and Admin are web-only. Staff signed in on mobile see "Open Creator Studio on the web" in Profile (opens the external browser at `/studio`).

---

## 7. Deep links

### 7.1 Link types

| Type | Format | Handling |
|---|---|---|
| Verified web links | `https://{WEB_ORIGIN}/{locale}/...` (origin TBD: brand provisional) | iOS Universal Links: `apple-app-site-association` at `/.well-known/apple-app-site-association` (no `.json` extension) plus the `applinks:` Associated Domains entitlement ([Flutter iOS cookbook](https://docs.flutter.dev/cookbook/navigation/set-up-universal-links)). Android App Links: `/.well-known/assetlinks.json` plus an `android:autoVerify="true"` intent filter ([Flutter Android cookbook](https://docs.flutter.dev/cookbook/navigation/set-up-app-links)). Both cookbooks route with go_router |
| Push / in-app inbox | payload `{ "path": "/series/x-ab12cd/ep/12", "nid": "<uuid>" }` | No PII or tokens in payloads (BR-1505). `nid` marks the inbox item read and emits `notification_open` |
| Email (verify, change of address, reset) | `https://{WEB_ORIGIN}/{locale}/verify-email?token=` / `verify-email?purpose=email-change&token=` (same page, calls `POST /me/email/confirm`) / `reset-password?token=` | Opens the app if installed (verified link), else web. Tokens single-use (AUTH-001, J-06) |
| Store subscription management | Google: `https://play.google.com/store/account/subscriptions?sku={productId}&package={package}` ([Play Billing](https://developer.android.com/google/play/billing/subscriptions)). Apple: StoreKit `AppStore.showManageSubscriptions(in:)` sheet ([StoreKit AppStore](https://developer.apple.com/documentation/storekit/appstore)); fallback URL `https://apps.apple.com/account/subscriptions` (reported working by a developer; no Apple guidance found: [forum](https://developer.apple.com/forums/thread/747106)) | Used by V16 Manage, grace/on-hold banners (J-13), deletion flow (BR-1431) |
| OAuth return | Platform SDK callbacks (Sign in with Apple, Google) | No custom-scheme deep link needed when native SDKs are used (implementation detail for the mobile lead) |

**AASA / assetlinks path scope:** app handles `/{locale}/feed`, `/discover*`, `/search*`, `/series/*`, `/rewards*`, `/my-list*`, `/wallet*`, `/premium`, `/notifications`, `/settings*`, `/support*`, `/report/*`, `/verify-email`, `/reset-password`, `/r/*`. Excluded (always web): `/go/*` (the click must reach the server before the redirect), `/studio*`, `/admin*`, `/api*`, `/legal/*`, `/copyright-notice`, `/delete-account`, `/` landing.

### 7.2 Mapping and fallbacks

| Incoming web path | App route | If guard fails | If target missing |
|---|---|---|---|
| `/{l}/series/{slug}` | `/series/{slug}` | n/a | "This series isn't available" (unpublished, geo, rating) with Discover CTA |
| `/{l}/series/{slug}/ep/{n}` | `/series/{slug}/ep/{n}` | n/a (lock is a state) | Same; ep > count → series page |
| `/{l}/series/{slug}/ep/{n}?sheet=unlock` | same + unlock sheet | guest → sheet shows "Create a free account" | n/a |
| `/{l}/wallet*`, `/notifications` | same | guest → `/auth?from=…&reason=wallet` | n/a |
| `/{l}/rewards` | `/rewards` | guest sees preview | n/a |
| `/{l}/premium?plan=annual` | `/premium` (plan preselected) | guest → plans visible, buy → auth | unknown plan → default |
| `/{l}/r/{code}` (P2) | `/register?ref={code}` (code stored until registration, BR-477) | signed-in: toast "Referral codes apply to new accounts" | invalid code ignored |
| any other `/{l}/…` | strip `/{l}` | per route | `/feed` + toast |

Locale in an incoming link sets content metadata language for that view only; it does not change the app's UI language.

---

## 8. Auth and role guards

### 8.1 Guard definitions

| Code | Passes when | On failure |
|---|---|---|
| G-PUBLIC | always | n/a |
| G-GUEST | guest session or account exists; the shell creates a guest session (`POST /guest-sessions`, J-01) on first load | session creation fails 3× → error state; public pages still render (J-01 F2) |
| G-ANON | no account session | redirect to `next` or `/feed` |
| G-ACCOUNT | registered, `account.state = active` | web: 307 to `/{l}/login?next={path}` (modal if in-app navigation); app: `/auth?from=` sheet |
| G-ADULT | G-ACCOUNT and age ≥ 18 | web coin/premium checkout hidden; explanation "Purchases on the web need an adult account" (BR-409, BR-1403). Store purchases are governed by store parental controls |
| G-LEGAL | no pending MAJOR legal re-acceptance | `/legal/accept?next=` before any purchase, reward claim or unlock (BR-1411) |
| G-ACTIVE | account not `suspended` / `pending_deletion` | `suspended` → `/account-suspended` (notice, appeal, export only; AUTH-008). `pending_deletion` → "Restore your account?" interstitial (BR-1430) |
| G-STAFF | G-ACCOUNT, has any staff role (creator, moderator, finance, owner or derived), MFA enrolled and verified this session, staff session fresh (≤ 12 h, ≤ 30 min idle, ROLE-003) | non-staff: **404** (do not reveal the surface). No MFA: `/admin/mfa` or `/studio/mfa` enrolment (same enrolment flow as V29, not skippable). Stale: re-auth modal in place (no data loss; unsaved editor state kept in memory) |
| G-PERM(#n) | G-STAFF and permission row #n of PRD 2.2 is Y/O/R/L for one of the user's roles | page renders the **permission-denied** state (403) with the missing permission name and "Ask an owner"; nav item hidden |
| G-REAUTH | password/OAuth re-entered ≤ 5 min ago | inline re-auth dialog. Used for: delete account, data-export download (BR-1432), two-step sign-in changes (V29), API key create/rotate, role changes, kill switches, payout-impacting finance actions, connecting a social account and its automation switch (A37), revoking staff sessions and releasing quarantined files (A45) |

### 8.2 Web enforcement layers

1. `proxy.ts`: locale negotiation; for `/studio/*`, `/admin/*` and `(account)` paths, redirects when **no** session cookie is present. Presence only: no authorization logic here. Next.js itself advises verifying auth inside each Server Function rather than relying on Proxy alone ([proxy.js](https://nextjs.org/docs/app/api-reference/file-conventions/proxy)).
2. Server layouts (`(account)/layout.tsx`, `studio/layout.tsx`, `admin/layout.tsx`, and per-page `G-PERM`) call `GET /me` (roles, permissions, MFA state, legal state) and render 404/403/redirect.
3. **Backend RBAC on every endpoint is the only authority** (NFR-SEC-01, deny by default). UI permission checks only hide controls; every hidden control is also rejected server-side.

### 8.3 App enforcement (`globalGuard`)

Order: `/update-required` (min app version) → `/unavailable` (region) → G-ACTIVE → G-LEGAL (only for routes tagged `money|reward|unlock`) → route meta `requiresAccount` → allow. `refreshListenable` re-runs guards when the session, entitlement or legal state changes (for example a refresh-token reuse revokes all sessions, J-05 F2, and the user lands on `/login` with "Signed out for your security").

### 8.4 Return-to-context after auth (P7)

`next` / `from` carries the full path including `?sheet=`. After login or registration: (1) guest-merge prompt if eligible (BR-750) → (2) G-LEGAL → (3) navigate to `next` → (4) the screen re-fetches resolver output. Example: guest on Ep 11 → register → merge → `/series/x/ep/11?sheet=unlock` now shows coins/ad/premium offers (J-03 step 3).

### 8.5 Staff session timing

Warn 2 minutes before idle expiry with a dialog "You'll be signed out in 2:00 for inactivity" and **Stay signed in** (WCAG 2.2 SC 2.2.1 Timing Adjustable: the user can extend; [WCAG 2.2](https://www.w3.org/TR/WCAG22/)). The 12 h absolute limit is a security exception and is stated on sign-in.

### 8.6 Permission rows for briefs 3-5 (extends PRD 2.2; rows 1-39 unchanged)

Legend as PRD 2.2. Guest, Viewer and Premium are "-" on every row. Two derived roles (PRD 2.1 style bundles, not new code paths): **marketing_manager** and **security_analyst**; `content_manager` and `ai_ops` gain the rows noted. `packages/contracts/src/permissions.ts` is the authority for key names.

| # | Permission | Suggested key | Creator | Moderator | Finance | Marketing manager | Owner |
|---|---|---|---|---|---|---|---|
| 40 | Corporate brand kit: create and edit drafts | `brand.corporate.edit` | - | - | - | Y | Y |
| 41 | Corporate brand kit: approve and activate a version | `brand.corporate.approve` | - | - | - | - | Y |
| 42 | Production branding and promo assets: create, edit, approve | `brand.production.manage` | O | - | - | Y | Y |
| 43 | Campaigns, posts, calendar, links, experiments: create and edit | `marketing.campaign.edit` | O | - | - | Y | Y |
| 44 | Approve campaigns and posts for publication | `marketing.campaign.approve` | - | - | - | - (grantable) | Y |
| 45 | Connect social accounts; automation switch | `marketing.account.manage` | - | - | - | - | Y (G-REAUTH) |
| 46 | Record marketing spend | `marketing.spend.record` | - | - | Y | - | Y |
| 47 | View marketing, SEO, media library and brand kits | `marketing.read` | O | - | R | R | R |
| 48 | SEO: metadata, review gate, redirects, editorial pages | `seo.manage` | - | - | - | Y (also content_manager) | Y |
| 49 | Model benchmarks: run, rate, publish a recommendation | `ai.benchmark.manage` | L (rate only) | - | - | - | Y (ai_ops R) |
| 50 | Security center: sessions, flags, scans, sign-in, webhooks | `security.center` | - | R (risk flags) | R (risk flags of payments) | - | Y (security_analyst Y, except staff sessions and scan release) |
| 51 | System health, queues and capacity | `system.health.read` | - | - | - | - | Y (ai_ops R, security_analyst R) |

Rows 16 and 15 cover the quality director: deciding a review is 16, starting premium generation is 15 plus budget. Locking or superseding a character identity is 16. Approving spend (33), publishing episodes (19) and publishing campaigns (44) stay three separate permissions.

---

## 9. Creator Studio IA and routes (`/studio`, desktop-first)

### 9.1 Structure

```
+--------------+-----------------+--------------------------------------------------------------+
| STUDIO       | PROJECT         |  top bar: project switcher | episode switcher | budget meter |
| Overview     | "Contract Bride"|           | job tray (running n) | ? help | avatar             |
| Projects     | Overview        +--------------------------------------------------------------+
| New series   | Writer          |  Episode pipeline stepper (episode routes only):             |
| Quality      | Story Bible     |  Script G1 > Breakdown > Storyboard G3 > Shots > Generate    |
| Queue        | Characters      |  > Quality G4 > Voice > Audio > Dub G7 > Lip sync > Subtitles|
| History      | Locations       |  > Timeline > Render and master > QC G5 > Rights G6          |
| Costs        | Voices          |  > Publish G8                                                |
| Voices*      | Episodes  >     +--------------------------------------------------------------+
| Templates(R) | Branding        |  work area                                                   |
|              | Campaign        |                                                              |
| (rail 264)   | Costs           |                                                              |
|              | History         |                                                              |
|              | Settings        |                                                              |
+--------------+-----------------+--------------------------------------------------------------+
 * Voices: shared licensed voice library + consent records (BR-1335)
```

Stepper item states: PENDING (outline), RUNNING (spinner), SUCCEEDED (check), FAILED (error icon), STALE (warning icon, BR-1003); gate chips show `G1 approved` / `G1 pending` / `G1 changes requested`. Each item is a link to its stage route and has a **Resume** action when not SUCCEEDED (BR-1006: resume re-runs only non-SUCCEEDED or input-changed stages).

### 9.2 Route table

Rows 40-51 are in section 8.6. Base `/studio`; `{p}` = project ID, `{e}` = episode ID. Guards: all G-STAFF + G-PERM. Creator rows use **O** (own/assigned projects), owner **Y** (PRD 2.2 rows 13-19, 33-35; 8.6 rows 42, 43).

| Path | Screen | Permission (PRD 2.2 row) |
|---|---|---|
| `/studio` | S01 Production overview | 13 or 14 |
| `/studio/new` | S02 New series wizard | 13 |
| `/studio/p/{p}` | project overview (S01 filtered) | 14 |
| `/studio/p/{p}/writer` | S03 AI screenwriter | 14, 15 |
| `/studio/p/{p}/episodes/{e}/script` | S04 Story editor | 14; submit G1 = 16 |
| `/studio/p/{p}/bible` | S05 Story Bible | 14 |
| `/studio/p/{p}/characters` | S06 Character library | 14 |
| `/studio/p/{p}/characters/{c}` | S07 Character reference manager | 14; approve G2 = 16 |
| `/studio/p/{p}/characters/{c}/identity` | S25 Identity lock and version compare | 14; generate 15; approve and lock 16 |
| `/studio/p/{p}/locations` | S08 Location library | 14 |
| `/studio/p/{p}/episodes/{e}` | episode pipeline overview (stepper + summary) | 14 |
| `/studio/p/{p}/episodes/{e}/scenes` and `/scenes/{s}` | S09 Scene editor | 14; generate = 15; approve G4 = 16 |
| `/studio/p/{p}/episodes/{e}/storyboard` | S10 Storyboard | 14, 15 |
| `/studio/p/{p}/episodes/{e}/shots` | S11 Shot list | 14 |
| `/studio/p/{p}/episodes/{e}/shots/{sh}/prompt` | S12 Prompt editor (also a drawer in S09) | 14; templates read = 35 |
| `/studio/p/{p}/episodes/{e}/generate` | S13 Video generation | 15 |
| `/studio/p/{p}/episodes/{e}/quality` and `/studio/quality` (all projects) | S26 Quality director review board | view 14; decide 16; premium 15 |
| `/studio/p/{p}/voices` | S14 Voice casting | 14 |
| `/studio/p/{p}/episodes/{e}/audio` | S15 Audio studio | 14, 15 |
| `/studio/p/{p}/episodes/{e}/dubbing` | S16 Dubbing | 14, 15; approve G7 = 17 |
| `/studio/p/{p}/episodes/{e}/lipsync` | S17 Lip sync | 15 |
| `/studio/p/{p}/episodes/{e}/subtitles/{lang}` | S18 Subtitle editor | 14 |
| `/studio/p/{p}/episodes/{e}/timeline` | S19 Editing timeline | 14 |
| `/studio/queue` (tab Renders = `/studio/renders`) | S20 Rendering queue | 34 (O) |
| `/studio/p/{p}/episodes/{e}/qc` | S21 Quality review | 14 |
| `/studio/costs` and `/studio/p/{p}/costs` | S22 Production costs | 33 (R own) |
| `/studio/p/{p}/episodes/{e}/publish` | S23 Publishing (G6 checklist, submit) | 18 |
| `/studio/history` and `/studio/p/{p}/history` | S24 Generation history | 14 (O) |
| `/studio/p/{p}/branding` | S27 Film branding kit | 42 (O) |
| `/studio/p/{p}/campaign` and `/campaign/{id}` | S28 Campaign builder | 43 (O); approval in A39 = 44 |

Moderators, finance and localization reviewers have no Studio nav except: `localization_reviewer` gets `/studio/review` (a filtered list of language versions IN_REVIEW, opening S16 in review mode, row 17). `marketing_manager` gets Branding and Campaign of every project and read access to its approved scenes, nothing else in Studio.

---

## 10. Super Admin IA and routes (`/admin`, desktop-first)

### 10.1 Sidebar groups (items hidden when the user lacks the permission)

| Group | Items → route (screen) | Permission rows (PRD 2.2) |
|---|---|---|
| Overview | Dashboard `/admin` (A01) · Approvals inbox `/admin/approvals` (A33) | 38 · any L-permission |
| Content | Series `/admin/series` (A05) · Episodes `/admin/episodes` (A06) · Upload `/admin/episodes/upload` (A06b) · Publishing queue `/admin/publishing` (A34) · Categories `/admin/categories` (A07) · Languages `/admin/languages` (A08) · Video assets `/admin/assets` (A15) | 21, 22 · 21 · 21 · 19, 20 · 21 · 36 · 21 |
| People | Users `/admin/users` (A02, detail `/admin/users/{id}`) · Guests `/admin/guests` (A03) · Roles & permissions `/admin/roles` (A04) | 25 · 25 · 27 |
| Trust & safety | Moderation `/admin/moderation` (A16) · Copyright `/admin/copyright` (A17) | 23 · 24 |
| AI | Providers `/admin/ai/providers` (A09) · Models `/admin/ai/models` (A10) · API keys `/admin/ai/keys` (A11) · Generation settings `/admin/ai/settings` (A12) · Prompt templates `/admin/ai/prompts` (A13) · Production jobs `/admin/ai/jobs` (A14) · Benchmarks `/admin/ai/benchmarks` (A43) | 32 · 32 · 32 · 32, 33 · 35 · 34 · 49 |
| Monetization | Coin economy `/admin/economy` (A18) · Promotions `/admin/promotions` (A35) · Rewards `/admin/rewards` (A19) · Advertising `/admin/ads` (A20) · Subscriptions `/admin/subscriptions` (A21) | 22 · 22, 29 · 22 · 36 · 22 |
| Finance | Payments `/admin/payments` (A22) · Refunds `/admin/refunds` (A23) · Revenue `/admin/finance/revenue` (A24) · Production expenses `/admin/finance/expenses` (A25) · Profitability `/admin/finance/profitability` (A26) | 28, 31 · 30 · 31 · 31 · 31 |
| Infrastructure | Storage `/admin/infra/storage` (A27) · CDN `/admin/infra/cdn` (A28) | 36 (R for finance) |
| Growth | Marketing `/admin/marketing` (A36) · Campaigns `/admin/marketing/campaigns` (A39, detail `/{id}`) · Calendar `/admin/marketing/calendar` (A38) · Media library `/admin/marketing/library` (A40) · Experiments `/admin/marketing/experiments` (A41) · Social accounts `/admin/marketing/accounts` (A37) · SEO `/admin/seo` (A42) · Brand kits `/admin/brand` (A44) | 47 · 43, 44 · 43 · 47 · 43 · 45, 47 · 48 · 40, 41, 47 |
| Engagement | Notifications `/admin/notifications` (A29) | 36 |
| Insights | Reports `/admin/reports` (A30) | 38 |
| System | Audit logs `/admin/audit` (A31) · Platform settings `/admin/settings` (A32) · Security center `/admin/security` (A45) · System health `/admin/system/health` (A46) | 37 · 36 · 50 · 51 |

### 10.2 Admin chrome rules

- **Environment banner** (always visible, top): `PRODUCTION` (status.danger.subtle + text), `STAGING` (status.warning.subtle), `DEV` (status.info.subtle). Prevents acting in the wrong environment (BR-806).
- **Test-data watermark**: when the owner-only "Show test data" toggle is on, a sticky `TEST DATA INCLUDED` bar (status.warning) sits on every chart and export (BI-007, BR-805).
- **Command palette** (Ctrl/Cmd+K): search users by email, user ID or store transaction ID (J-46), series, episodes, jobs, audit IDs; quick actions filtered by permission.
- **Detail drawer pattern**: list rows open a 480px right drawer (`?drawer={id}`, shareable); "Open full page" for deep work.
- **Four-eyes**: actions above BR-853 thresholds don't execute; they create an approval request (A33) and show "Sent for approval to another admin". Self-approval is blocked (BR-854).
- **Reason capture**: every override opens a dialog requiring `reason_code` + `reason_text ≥ 10 chars` (BR-852) before the confirm button enables.
- **Destructive confirmation**: type-to-confirm (the entity name) for remove content, revoke key, delete role. Stopping a kill switch is for an emergency: one press with a ready reason, then G-REAUTH.

---

## 11. Cross-surface links

| From | To | Rule |
|---|---|---|
| Viewer Profile (staff) | `/studio`, `/admin` | Shown only if `/me.roles` has a staff role; opens in same tab on web, external browser on app |
| Admin episode/series | Viewer page "Preview as viewer" | Uses admin preview tokens (BR-206) inside an embedded preview player; never a viewer token |
| Studio S23 Publish | Admin A34 Publishing queue | Submission creates a G8 request; Studio shows status read-only |
| Admin A16 case | Viewer content | Opens the review player (row 3: moderator R) |
| Studio S28 Submit | Admin A39 Approvals | Creates one decision item per campaign and per post; Studio shows the result read-only |
| Admin A43 recommendation | Admin A10 routing | "Apply to routing" opens A10 with the change pre-filled; nothing changes until saved there |
| Admin A42 page row | Viewer page | Opens the public URL in a new tab as a guest would see it |
| Admin A45 risk flag | A02 user, A16 case, A19 rewards | Links carry the flag ID; the decision is recorded once, on the flag |
| Campaign link `/go/{code}` | Viewer route | Click recorded, then 302; the target keeps `utm_*` for analytics |
| Viewer report | Admin A16 | Report ID shown to the reporter in V28 history |
| Notifications (push/inbox) | Any viewer route | Section 7 payload `path` |

---

## 12. Back, state and scroll rules

| Situation | Rule |
|---|---|
| Feed → Series → back | Returns to the same feed item at the same playback position (item index + position kept in memory and `sessionStorage`; feed cursor reused, no reshuffle) |
| Sheet open + back | Closes the sheet only (`?sheet=` popped) |
| Player in series mode, swipe up | Next episode; URL `…/ep/{n+1}` via `router.replace` (no history spam); back leaves series mode to where it was entered |
| Auth modal over a page + back | Closes the modal; no navigation |
| Locked card in feed dismissed | Feed continues; same series' locked card suppressed 24 h (BR-912) |
| Studio editor with unsaved changes + navigation | Confirm dialog "Discard changes to Scene 4?" (Discard / Keep editing). Autosave drafts every 10 s where the entity allows drafts |
| Admin filters | Encoded in the URL query (shareable views); last view per list remembered per user |
| Web hard refresh on any viewer route | Renders the full page version (no modal), same state from URL |

---

## 13. Proposed decisions for the record (orchestrator to add to DECISIONS.md)

| ID | Decision | Why |
|---|---|---|
| N-D1 | Mobile tabs: For You / Discover / Rewards / My List / Profile; Search and Notifications are header entries | Brief proposal holds up: rewards retention loop needs a tab; Discover absorbs Home/Trending/Explore |
| N-D2 | Viewer web URLs are locale-prefixed `/{locale}/…`; Studio/Admin unprefixed | hreflang + localized URLs (brief 3); D-005 unchanged in spirit |
| N-D3 | App route paths = web paths minus locale | One mapping rule for universal/app links |
| N-D4 | Locked episode is a state of the player/feed, not a route | Server-authoritative access (BR-200); shareable episode URLs work for everyone |
| N-D5 | Series slug = localized title + shortId; resolve by shortId with 308 to canonical | Rename-safe links, per-locale canonical URLs |
| N-D6 | Non-staff visiting `/admin` or `/studio` get 404; staff without permission get 403 state | Don't reveal admin surface; tell staff exactly what is missing |
| N-D7 | One URL per series, episode and genre: V30-V33 are server-rendered layers of V08, V10 and V07. Free episodes are indexable, locked and premium ones are `noindex,follow` | No duplicate pages; crawlers and direct visitors get the same HTML; a locked page can't satisfy a searcher |
| N-D8 | Language landing pages live at `/discover/language/{lang}` | Fits the existing Discover tree and the app-link scope (`/discover*`) |
| N-D9 | `/settings/security` replaces `/settings/devices` and adds two-step sign-in for viewers | One place for account safety; same enrolment flow for staff and viewers (brief 3.1) |
| N-D10 | Marketing and SEO sit in one Admin group "Growth"; campaign building stays in Studio, approval and publishing in Admin | Mirrors S23 → A34: producers prepare, a different person approves |
| N-D11 | Permission rows 40-51 and the derived roles marketing_manager and security_analyst | Briefs 3-5 add duties no existing role has; approval rights stay with owner by default |
| N-D12 | Tracked links use `/go/{code}` and may only target DASTOVIA paths | Click recording without an open redirect |

## 14. Sources

- Apple HIG, tab bars (navigation not actions; avoid More tab): https://developer.apple.com/design/human-interface-guidelines/tab-bars (read via https://developer.apple.com/tutorials/data/design/human-interface-guidelines/tab-bars.json)
- Flutter `NavigationRail` (wide viewports; 3-5 destinations): https://api.flutter.dev/flutter/material/NavigationRail-class.html
- go_router package (18.2.1, features): https://pub.dev/packages/go_router · `StatefulShellRoute`: https://pub.dev/documentation/go_router/latest/go_router/StatefulShellRoute-class.html
- Flutter deep linking overview: https://docs.flutter.dev/ui/navigation/deep-linking · Android App Links: https://docs.flutter.dev/cookbook/navigation/set-up-app-links · iOS Universal Links: https://docs.flutter.dev/cookbook/navigation/set-up-universal-links
- Next.js 16 `proxy.js` (middleware renamed; Node.js runtime; verify auth in Server Functions): https://nextjs.org/docs/app/api-reference/file-conventions/proxy
- Next.js `generateSitemaps` and `sitemap.ts` language alternates (checked in `node_modules/next/dist/docs`): https://nextjs.org/docs/app/api-reference/functions/generate-sitemaps
- Google structured data, hreflang and spam policy sources: SCREENS section 7
- Next.js intercepting routes: https://nextjs.org/docs/app/api-reference/file-conventions/intercepting-routes
- Google Play subscription management deep link: https://developer.android.com/google/play/billing/subscriptions
- StoreKit `AppStore` (manage subscriptions sheet): https://developer.apple.com/documentation/storekit/appstore · fallback URL report: https://developer.apple.com/forums/thread/747106
- WCAG 2.2 (SC 2.2.1, 3.2.6): https://www.w3.org/TR/WCAG22/
