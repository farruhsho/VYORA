# VYORA screen specifications

**Status:** v0.1 draft, 2026-12-16. Owner: UX architect. Brief sections 7.2 (viewer), 7.3 (Creator Studio), 7.4 (Super Admin), 9, 12, 15.
**Read with:** `NAVIGATION.md` (routes, guards G-*), `COMPONENTS.md` (component names used verbatim), `USER_FLOWS.md`, `BRAND.md`, `tokens.json`, PRD (IDs like `FEED-006`) and `BUSINESS_RULES.md` (IDs like `BR-204`).
**Rule:** every control below names the backend capability it calls (section 1). A control without a working capability is not shippable (brief 7.4: "All visible controls must eventually have real behavior"; CLAUDE.md definition of done).

## Contents
0. How to read · 1. Capability index · 2. Analytics events · 3. Viewer screens V01-V28 · 4. Creator Studio S01-S24 · 5. Super Admin A01-A35 · 6. Traceability · 7. Sources

---

## 0. How to read

### 0.1 Screen block template
Each screen has: **Route** (web path after `/{locale}` for viewer; app go_router path) · **Guard** (NAVIGATION 8) · **Purpose** · **Layout** per breakpoint (`compact` <600, `sm` 600-839, `md` 840-1199, `lg` ≥1200; ASCII wireframe for key screens) · **Components** · **Controls → action** (capability ID from section 1) · **Data** · **States** · **A11y** (only what's beyond the baseline 0.3) · **Events** (section 2; `(S)` = emitted by the server).

### 0.2 Standard states (referenced by code)
| Code | Meaning | Default treatment |
|---|---|---|
| L | Loading | Skeleton only after 300 ms (`motion.delay.skeleton`); keep previous data visible while refetching; no full-screen spinners except the player |
| E | Empty | EmptyState `first-use` or `no-results`, one next step (BRAND 3 copy rules) |
| Err | Error | EmptyState `error`: what happened + fix + Retry + Help + reference ID (`request_id`, `mono-md`). Never "Error 500" or "Oops" |
| Off | Offline | Banner "You're offline" + cached data read-only. **Money, reward and unlock actions fail closed** (disabled with reason, NFR-AVAIL-03). Progress events queue (≤ 500, BR-763) |
| Lock | Content locked | Resolver LOCKED / LOCKED_PREMIUM → V11 |
| Deny | Not allowed | 401 → auth (G-ACCOUNT behaviour); 403 → EmptyState `permission`; suspended/pending deletion → G-ACTIVE route; geo/rating/unpublished → "This isn't available" page (BR-262 copy "Not available in your current region") |
| Deg | Degraded | NFR-AVAIL-03: recommendation failure → popularity feed (silent); search failure → title search + note; ads SDK failure → ad CTAs hidden; wallet DB down → unlock fails closed, free content plays |

### 0.3 Accessibility baseline (applies to every screen; WCAG 2.2 AA, NFR-A11Y-01)
One `h1` per page; landmarks (`header`, `nav`, `main`, `footer`); skip link; visible focus (2px `border.focus`); logical focus order; targets ≥ 44 (player 48; admin dense ≥ 24); text resizes to 200% and reflows at 320 CSS px (SC 1.4.10) without losing actions; RTL mirroring for `ar`; reduced motion (BRAND 9.4); every async result announced in a polite live region (SC 4.1.3); every icon-only control has a name; colour never the only signal; Flutter: `Semantics` labels, `textScaler`, TalkBack/VoiceOver custom actions for swipe-only interactions.

### 0.4 Copy
All copy in this doc is EN source strings in BRAND voice. Numbers shown (prices, amounts, limits) are **examples from config defaults** (BUSINESS_RULES 19); screens always render server values.

---

## 1. Capability index (proposed REST, `/api/v1`)

Authoritative names will live in `packages/contracts/src/routes.ts`. Every mutating money/reward call carries an `Idempotency-Key` (BR-354). "Rules" = the BR/PRD IDs the endpoint enforces.

### 1.1 Identity, session, profile
| ID | Endpoint | Purpose | Rules |
|---|---|---|---|
| C-GUEST | `POST /guest-sessions` | Create/refresh device-bound guest session | GUEST-002, BR-751 |
| C-REG | `POST /auth/register` | Email registration (+ age, consents) | AUTH-001, BR-1401, BR-1410 |
| C-LOGIN | `POST /auth/login` | Email login (+ MFA step for staff) | AUTH-002, AUTH-010 |
| C-OAUTH | `POST /auth/oauth/{apple\|google}` | Social sign-in/up | AUTH-003 |
| C-MFA | `POST /auth/mfa/totp/{enroll,verify}` | Staff TOTP | ROLE-003 |
| C-REFRESH / C-LOGOUT | `POST /auth/refresh`, `POST /auth/logout`, `POST /auth/logout-all` | Session rotation, sign-out | AUTH-004, AUTH-006 |
| C-VERIFY | `POST /auth/verify-email`, `POST /auth/verify-email/resend` | Email verification | AUTH-001 |
| C-RESET-REQ / C-RESET | `POST /auth/password/forgot`, `POST /auth/password/reset` | Recovery | AUTH-005, J-06 |
| C-REAUTH | `POST /auth/reauth` | Fresh-auth stamp (5 min) | G-REAUTH |
| C-ME | `GET /me` | Profile, roles, permissions, flags, legal state, entitlement summary | NAVIGATION 8 |
| C-ME-UPDATE | `PATCH /me` | Display name, avatar preset | PROF-001 |
| C-PREFS | `GET/PATCH /me/preferences` | UI language, content languages, subtitles, autoplay, data saver, auto-unlock, shortcuts, personalization | PROF-002, BR-215, BR-909 |
| C-MERGE-PREVIEW / C-MERGE | `GET /me/guest-merge/preview`, `POST /me/guest-merge {guest_session_id, accept}` | Merge prompt | BR-750..756 |
| C-CONSENT | `POST /me/legal-acceptances` | Terms/Privacy acceptance | BR-1410..1412 |
| C-DEVICES | `GET /me/sessions`, `DELETE /me/sessions/{id}` | Device list, revoke | AUTH-007, BR-1420 |
| C-EXPORT | `POST /me/exports`, `GET /me/exports/{id}` | Data export | BR-1432 |
| C-DELETE | `POST /me/deletion`, `POST /me/deletion/restore` | Account deletion / restore | BR-1430, BR-1431 |

### 1.2 Catalog, feed, playback, engagement
| ID | Endpoint | Purpose | Rules |
|---|---|---|---|
| C-LANDING | `GET /landing?locale=` | Landing hero + rails (public, cached) | SER-006 |
| C-FEED | `GET /feed?mode=for_you\|following\|trending&cursor=` | Ranked feed page of 10 with per-item `access` | FEED-007..010, BR-900..913 |
| C-FEED-FEEDBACK | `POST /feed/feedback {item, type: not_interested\|hide_series}` | Negative feedback | FEED-009, BR-910 |
| C-WHY | `GET /feed/items/{id}/why` | Top 2 ranking signals | BR-911 |
| C-HOME | `GET /home` | Curated + algorithmic rails | SER-003 |
| C-TRENDING | `GET /catalog/trending?genre=&lang=` | 7-day ranking | J-16 |
| C-CATALOG | `GET /catalog/series?genre=&audio=&subs=&status=&sort=&cursor=` | Filtered browsing | SER-004, SRCH-002 |
| C-CATEGORIES / C-CATEGORY | `GET /catalog/categories`, `GET /catalog/categories/{slug}` | Genres and collections | SER-004 |
| C-SEARCH | `GET /search?q=&filters`, `GET /search/suggest?q=`, `GET /search/trending` | Search | SRCH-001..003 |
| C-SERIES | `GET /series/{slug}` | Public series metadata | SER-001 |
| C-EPISODES | `GET /series/{id}/episodes` | Episode list with per-actor access state | SER-002, BR-201 |
| C-ACCESS | `GET /episodes/{id}/access` | Resolver output + offers + balance hint | BR-201..204 |
| C-PLAY | `POST /episodes/{id}/playback-token` | Signed token + manifest URL (only on ALLOW) | PLAY-001, BR-200 |
| C-PROGRESS | `POST /progress` (batch) | Progress reports | BR-760..763 |
| C-STREAM-HB | `POST /playback/heartbeat`, `POST /playback/streams/stop-others` | Concurrent stream lease | BR-1421 |
| C-UNLOCK | `POST /episodes/{id}/unlock {expected_price}` + Idempotency-Key | Coin unlock | BR-205, BR-210..213 |
| C-LIKE | `PUT/DELETE /episodes/{id}/like` | Like toggle | SOC-001 |
| C-FAV | `PUT/DELETE /me/favorites/{seriesId}`, `GET /me/favorites` | Favorites (My List) | SOC-001 |
| C-FOLLOW | `PUT/DELETE /me/follows/{seriesId} {notify}`, `GET /me/follows` | Follow + new-episode alerts | SOC-002 |
| C-REPORT | `POST /reports`, `GET /me/reports` | Content reports | SOC-004, BR-1310 |
| C-HISTORY | `GET /me/history`, `DELETE /me/history/{id}`, `DELETE /me/history` | Watch history | PROF-003 |
| C-CONTINUE | `GET /me/continue-watching`, `DELETE /me/continue-watching/{seriesId}` | Continue watching | J-18 |
| C-UNLOCKS | `GET /me/unlocks` | Unlocked episodes | J-05 |

### 1.3 Wallet, store, premium, rewards, ads
| ID | Endpoint | Purpose | Rules |
|---|---|---|---|
| C-WALLET | `GET /wallet` | Balance by bucket, debt, next expiry, frozen flag | WAL-001, BR-302, BR-710 |
| C-LEDGER | `GET /wallet/ledger?type=&cursor=` | Transaction history | WAL-002 |
| C-PACKS | `GET /store/coin-packs?platform=&region=` | Coin catalog (+ first-purchase eligibility) | WAL-004, BR-405, BR-408 |
| C-CHECKOUT-WEB | `POST /payments/web/checkout {product_id, eu_withdrawal_ack?}` | PSP checkout session (coins) | BR-409, BR-410 |
| C-IAP-VERIFY | `POST /payments/apple/transactions`, `POST /payments/google/purchases` | Verify and credit store purchases | BR-401..407 |
| C-PAYMENT-STATUS | `GET /payments/{id}` | Poll pending web/store payment | J-08 |
| C-PLANS | `GET /store/plans?platform=&region=` | Premium plans | PREM-001 |
| C-ENTITLEMENTS | `GET /me/entitlements` | Premium state(s) | PREM-003, BR-610 |
| C-SUB-WEB | `POST /subscriptions/web/checkout`, `POST /subscriptions/web/{id}/{cancel,resume,change-plan}` | Web subscriptions | PREM-008, BR-613, BR-614 |
| C-RESTORE | `POST /payments/restore {platform}` | Restore purchases | PREM-005, BR-624 |
| C-PROMO | `POST /promo-codes/redeem {code}` | Promo code | BR-220..225 |
| C-REWARDS | `GET /rewards/summary` | Daily state, caps remaining, ad eligibility, top tasks, badge flags | RWD-004 |
| C-DAILY | `POST /rewards/daily/claim` | Daily bonus (key `daily:{user}:{day}`) | BR-450..457 |
| C-TASKS | `GET /rewards/tasks`, `POST /rewards/tasks/{id}/claim` | Tasks | BR-460..465 |
| C-AD-ELIG | `GET /ads/rewarded/eligibility?purpose=` | Pre-check caps/region/consent | BR-501, BR-510..516 |
| C-AD-SESSION | `POST /ads/rewarded/sessions {purpose: COINS\|EPISODE_UNLOCK, episode_id?}` | Server ad session (nonce) | BR-502 |
| C-AD-STATUS | `GET /ads/rewarded/sessions/{id}` | OPEN/CREDITED/EXPIRED/REJECTED + unlock progress | BR-506 |
| C-AD-WEB-GRANT | `POST /ads/rewarded/sessions/{id}/client-grant` | Web client attestation (flagged off) | BR-520 |
| (provider → server) | `GET /ads/ssv/{provider}` | SSV callback | BR-503..508 |
| C-REFERRAL | `GET /me/referral`, `POST /referrals/apply` (P2) | Referral | BR-470..479 |

### 1.4 Notifications, support, legal
| ID | Endpoint | Purpose | Rules |
|---|---|---|---|
| C-INBOX | `GET /me/notifications?category=&cursor=`, `POST /me/notifications/read {ids\|all}` | Inbox | NOTIF-001 |
| C-NOTIF-PREFS | `GET/PATCH /me/notification-preferences` | Categories, quiet hours | BR-1500..1504 |
| C-PUSH-TOKEN | `POST /me/push-tokens` | Register FCM/APNs token | NOTIF-001 |
| C-HELP | `GET /support/articles?q=&category=` | Help center | PROF-005 |
| C-TICKET | `POST /support/tickets`, `GET /support/tickets`, `GET /support/tickets/{id}`, `POST /support/tickets/{id}/messages` | Tickets | PROF-005 |
| C-COPYRIGHT-NOTICE | `POST /copyright/notices` (public) | Rights-holder notices | BR-1320 |
| C-LEGAL | `GET /legal/{doc}?locale=` | Versioned legal docs | PROF-006 |

### 1.5 Studio and AI gateway (all require G-STAFF + permission)
| ID | Endpoint | Purpose | Rules |
|---|---|---|---|
| C-PROJECTS | `GET/POST /studio/projects`, `GET/PATCH /studio/projects/{p}` | Projects (+ series draft, Bible v1) | STU-001, STU-002 |
| C-PIPELINE | `GET /studio/episodes/{e}/pipeline`, `POST /studio/episodes/{e}/stages/{stage}/resume` | Stage states, resume | STU-021, BR-1006 |
| C-ESTIMATE | `POST /ai/estimate {task_type, inputs, model?}` | Cost estimate + reserve preview + approval need | BR-1202..1204 |
| C-AI-JOB | `POST /ai/jobs`, `GET /ai/jobs/{id}`, `POST /ai/jobs/{id}/{cancel,retry}`, `POST /ai/jobs/{id}/rating`, `GET /ai/jobs?filters` | Any AI task (script.*, image.*, character.*, video.*, tts, translate, lip_sync, upscale, audio.*) | AIE-001, AIE-006, BR-1220..1232 |
| C-APPROVAL | `POST /studio/approvals {gate, artifact_version}`, `POST /studio/approvals/{id}/decide {approve\|changes, comment}` | Gates G1-G4, G6, G7 | BR-1000..1008 |
| C-BIBLE | `GET /studio/projects/{p}/bible`, `PUT .../bible/draft`, `POST .../bible/versions` | Story Bible versions | STU-005 |
| C-SCRIPT | `GET/PUT /studio/episodes/{e}/script/draft`, `GET .../scripts`, `POST .../scripts/{v}/restore` | Screenplay versions | STU-004, BR-1002 |
| C-CHAR | `GET/POST /studio/projects/{p}/characters`, `GET/PATCH /studio/characters/{c}`, `POST .../lock`, `POST .../versions/{v}/restore` | Characters | STU-007 |
| C-CHAR-REF | `POST /studio/characters/{c}/references` (upload), `PATCH .../references/{r} {role, canonical, rejected}` | Reference sets | brief 4 |
| C-LOC | `GET/POST /studio/projects/{p}/locations`, `PATCH /studio/locations/{id}` | Locations | STU-008 |
| C-SCENES | `GET /studio/episodes/{e}/scenes`, `PATCH /studio/scenes/{s}`, `POST /studio/scenes/{s}/generate`, `POST /studio/scenes/{s}/versions/{v}/select` | Scenes | STU-009, BR-1007 |
| C-STORYBOARD | `GET/POST /studio/episodes/{e}/storyboard` | Frames | STU-010 |
| C-SHOTS | `GET/PATCH /studio/episodes/{e}/shots`, `PUT /studio/shots/{sh}/prompt` | Shots, prompts | STU-010 |
| C-VOICES | `GET /studio/voices`, `PUT /studio/characters/{c}/voices/{lang}`, `GET /studio/voice-consents` | Casting + consent records | STU-012, BR-1335 |
| C-AUDIO | `GET/PATCH /studio/episodes/{e}/audio`, `POST .../audio/mix` | Stems, mix, loudness | STU-012, BR-1014 |
| C-LANGVER | `GET/POST /studio/episodes/{e}/language-versions`, `PATCH /studio/language-versions/{id}/lines/{line}` | Dubbing/localization | STU-013, BR-1100..1110 |
| C-SUBS | `GET/PUT /studio/language-versions/{id}/subtitles` | Subtitle cues (versioned) | STU-015 |
| C-TIMELINE | `GET/PUT /studio/episodes/{e}/timeline` | Edit decision list | STU-016 |
| C-RENDER | `POST /studio/episodes/{e}/renders {kind}`, `GET /studio/renders`, `POST /studio/renders/{id}/{cancel,retry}`, `GET .../logs` | Render queue | STU-017 |
| C-QC | `GET /studio/episodes/{e}/qc-reports`, `POST .../qc-runs` | QC (G5) | BR-1010 |
| C-RIGHTS | `GET/PUT /studio/episodes/{e}/rights-checklist`, `POST .../submit` | G6 | BR-1015 |
| C-SUBMIT | `POST /studio/episodes/{e}/submit-publication` | Create G8 request | STU-019 |
| C-COSTS | `GET /studio/costs?scope=&group_by=` | Costs | STU-018, BR-1207, BR-1208 |

### 1.6 Admin (all `/admin/*`, G-STAFF + G-PERM)
| ID | Endpoint group | Screens |
|---|---|---|
| C-KPI | `GET /admin/analytics/overview`, `GET /admin/alerts` | A01 |
| C-USERS | `GET /admin/users?q=`, `GET /admin/users/{id}`, `POST .../{suspend,restore,revoke-sessions,password-reset,mark-test}`, `POST .../coin-grants`, `POST .../unlock-grants`, `DELETE .../unlocks/{id}`, `POST .../comp-entitlements` | A02 |
| C-GUESTS | `GET /admin/guests/stats`, `GET /admin/guests/{id}`, `DELETE /admin/guests/{id}` | A03 |
| C-ROLES | `GET /admin/roles`, `PUT /admin/roles/{id}`, `PUT /admin/users/{id}/roles` | A04 |
| C-ADM-SERIES | `GET/POST /admin/series`, `PATCH /admin/series/{id}`, `PATCH /admin/series/{id}/access`, `POST /admin/series/bulk` | A05 |
| C-ADM-EPISODES | `GET/POST /admin/episodes`, `PATCH /admin/episodes/{id}`, `POST /admin/uploads` (resumable), `POST /admin/uploads/{id}/manifest`, `POST /admin/episodes/{id}/{unpublish,remove}` | A06 |
| C-ADM-CATEGORIES / C-ADM-LANGUAGES | `/admin/categories`, `/admin/home-rails`, `/admin/languages`, `/admin/localization/auto-publish-policies` | A07, A08 |
| C-PROVIDERS / C-MODELS / C-KEYS / C-ROUTING / C-BUDGETS / C-PROMPTS | `/admin/ai/providers` (+ `/test`), `/admin/ai/models`, `/admin/ai/providers/{id}/keys` (write-only), `/admin/ai/routing/{task_type}`, `/admin/ai/budgets`, `/admin/ai/prompt-templates` | A09-A13 |
| C-JOBS | `/admin/ai/jobs` (+ `/pause`, `/resume`, `/cancel`, `/priority`, `/reconcile`, `/dlq`) | A14 |
| C-ASSETS | `/admin/assets` (+ `/repackage`, `/download-url`) | A15 |
| C-MOD | `/admin/moderation/cases` (+ `/actions`, `/appeals`) | A16 |
| C-COPYRIGHT | `/admin/copyright/{notices,counter-notices,strikes,rights-records}` | A17 |
| C-ECONOMY / C-PROMOS / C-REWARDS-CFG / C-ADS-CFG / C-PLANS-ADM | `/admin/economy/*`, `/admin/promotions`, `/admin/rewards/*`, `/admin/ads/*`, `/admin/subscriptions/*` | A18-A21, A35 |
| C-PAYMENTS / C-REFUNDS | `/admin/payments`, `/admin/refunds` (+ `/preview`), `/admin/disputes` | A22, A23 |
| C-FIN | `GET /admin/finance/{revenue,expenses,profitability}`, `POST /admin/finance/manual-costs` | A24-A26 |
| C-EXPORT-JOB | `POST /admin/exports {report, filters}`, `GET /admin/exports/{id}` | all exports (async, BR-805) |
| C-INFRA | `GET /admin/infra/{storage,cdn}`, `POST /admin/infra/cdn/purge`, `POST /admin/infra/storage/cleanup` | A27, A28 |
| C-CAMPAIGNS | `/admin/notifications/{campaigns,templates}` | A29 |
| C-REPORTS | `GET /admin/analytics/{viewer,content,financial,production}` | A30 |
| C-AUDIT | `GET /admin/audit-logs`, `GET /admin/audit-logs/verify` | A31 |
| C-SETTINGS | `/admin/settings/*`, `/admin/flags`, `/admin/kill-switches`, `/admin/legal-documents`, `/admin/test-accounts`, `/admin/integrations` | A32 |
| C-APPROVALS | `GET /admin/approvals`, `POST /admin/approvals/{id}/decide` | A33 |
| C-PUBLISH | `GET /admin/publishing/queue`, `POST /admin/episodes/{id}/{publish,schedule,request-changes}` | A34 |

---

## 2. Analytics events

**Envelope** (BI-001): `event_name`, `event_version`, `actor_id`, `actor_type` (guest/user), `session_id`, `platform` (web/android/ios), `app_version`, `country`, `locale`, `ts_client`, `ts_server`, `is_test`, `screen_id`, `properties`. Every screen emits `screen_view {screen_id, referrer_screen}` (not repeated below). **Money, access and reward events are server-authoritative (S)**; client duplicates are UI telemetry only and never used for KPIs (BI-001). No raw search text, emails or free-text in analytics (send lengths/counts).

| Domain | Events (properties) |
|---|---|
| Session | `session_start` (S), `app_open {cold\|warm, startup_ms}`, `guest_session_created` (S) |
| Feed | `feed_impression {item_id, series_id, position, mode, feed_session_id, weights_version}`, `feed_swipe {direction, dwell_ms}`, `feed_feedback {type}`, `why_shown`, `continue_card_click`, `locked_card_dismiss` |
| Playback | `playback_start {episode_id, access_source, audio_lang, sub_lang, quality_cap, startup_ms}`, `playback_pause`, `playback_seek {from_s, to_s}`, `playback_complete` (S, ≥ 90 %), `playback_error {code}`, `rebuffer {duration_ms}`, `next_episode_click`, `autoplay_next {cancelled}`, `subtitle_change {lang\|off}`, `audio_track_change {lang}`, `quality_change`, `stream_limit_hit` (S) |
| Discovery | `home_rail_impression {rail_id}`, `home_item_click {rail_id, series_id, position}`, `trending_item_click {rank}`, `category_view {slug}`, `search_submit {query_len, filters, result_count}`, `search_result_click {position}`, `search_no_results`, `series_view {series_id, source}`, `episode_tile_click {episode_n, access}` |
| Engagement | `like_toggle {on}`, `favorite_toggle {on}`, `follow_toggle {on, notify}`, `share_initiated {target}`, `share_completed`, `report_submit` (S) `{category}` |
| Access/monetization | `locked_episode_view {episode_id, status, offers, balance_vs_price: none\|below\|enough, source}`, `unlock_offer_tap {offer}`, `episode_unlocked` (S) `{source, coins_spent}`, `unlock_failed {code}`, `coin_store_view {source, shortfall}`, `coin_purchase_start {product_id}`, `coin_purchase_credited` (S) `{product_id, coins, platform, store}`, `coin_purchase_failed {code}`, `paywall_view {source}`, `purchase_start {plan}`, `subscription_activated` (S), `subscription_state_changed` (S) `{from, to}`, `restore_result` (S), `promo_redeemed` (S) |
| Rewards/ads | `daily_claimed` (S) `{streak, amount}`, `task_claimed` (S) `{task_id}`, `ad_reward_prompt_view {purpose}`, `ad_requested`, `ad_impression`, `ad_start`, `ad_complete`, `reward_verified` (S), `reward_credited` (S), `ad_no_fill`, `ad_closed_early` (BR-509) |
| Account | `signup_view {reason}`, `signup_completed` (S) `{method}`, `login_success` (S) `{method}`, `login_failed {code}`, `merge_prompt_shown`, `merge_completed` (S) `{items}`, `merge_declined`, `password_reset_completed` (S), `account_delete_request` (S), `data_export_request` (S), `ui_language_change {from, to}` |
| Notifications | `notification_open {category, nid}`, `push_permission_result {granted}` |
| Studio | `studio_job_submitted` (S) `{task_type, est_usd, model}`, `gate_decision` (S) `{gate, decision}`, `stage_resumed` (S), `publish_submitted` (S) |
| Admin | No product analytics; every mutating action writes an **audit record** (S) per BR-850/851. Screens list the audited actions |

---

## 3. Viewer screens (web + Flutter)

Shared viewer chrome: NAVIGATION 4 (web) and 3 (app). Media surfaces are always dark.

### V01 Landing page
- **Route:** web `/` (ISR, indexable). App: none (app opens on V02). **Guard:** G-PUBLIC.
- **Purpose:** search/social entry; get a visitor watching in one tap.
- **Layout:** compact: TopAppBar (logo, "Sign in", language Select) → hero (16:9 key art or muted 9:16 trailer, `overlay.media-bottom` scrim, `display-xl` "Stories Without Limits.", body "Start free. Stay for the ending.", primary "Start watching", secondary "Browse series") → Rails: "Trending now" (SeriesPoster `ranked`), "New this week", 3 genre rails → "Every story, in your language" strip (endonyms of languages with published audio, counts from catalog) → "How unlocking works" (3 cards: "First N episodes free" (N from config), "Coins or a short ad", "Premium: every episode, no ads") → app store links (hidden until store URLs are configured) → footer (Help, Legal, Copyright notice, Delete account info, language). md+: hero split (copy start, 9:16 trailer column end), posters 176, no app rail (marketing layout).
- **Components:** TopAppBar, Button, SeriesPoster, Rail, LanguagePicker `ui`, Badge.
- **Controls → action:** Start watching → `/feed` (C-GUEST on first load) · Browse series → `/discover` · poster → `/series/{slug}` · See all → V04/V07 · Sign in → V25 · language → switch locale segment, set `vy_locale` · hero trailer pause/mute (local).
- **Data:** C-LANDING (ISR 60 s), public config (free count).
- **States:** L: SSR (no skeleton), images on dominant colour. E: no published series → hero hidden, "New stories are on the way" + Sign up for news? (no: only Help/Legal; avoid collecting emails without a purpose). Err: `error.tsx` with Retry. Deny: region not served → `/unavailable`.
- **A11y:** trailer has a visible pause (SC 2.2.2); reduced motion → poster only; `h1` = brand line.
- **Events:** `landing_cta_click {cta}`, `home_item_click {rail_id}` (shared).

### V02 Vertical video feed
- **Route:** web `/feed?mode=for_you|following|trending`; app `/feed` (For You tab root). **Guard:** G-GUEST.
- **Purpose:** endless 9:16 discovery + continuation (FEED-001..011, brief 9.1).

```
compact (360x800)                                       lg (1440x900)
+----------------------------------+   +-----------+---------------------------------------------------------+
| Following [For You] Trending  (Q)|   | VYORA     |  Following [For You] Trending      [Search...] (140c) (Av)|
|                                  |   | >For You  |                  +--------------------+               (^)|
|                                  |   |  Discover |                  |                    |  (heart) 12.4K   |
|           9:16 VIDEO             |   |  Rewards  |                  |     9:16 VIDEO     |  (save)  Save    |
|                         (heart)  |   |  My List  |                  |  h = 100vh - 32px  |  (eps)   Episodes|
|                          12.4K   |   |  Notifs   |                  |                    |  (share) Share   |
|                         (save)   |   |  Profile  |                  |::::::: scrim ::::::|  (...)   More    |
|                         (eps)    |   |           |                  | Title  [AI-GENER.] |                  |
|                         (share)  |   | [Premium] |                  | Ep 3 . Free [+Fol] |                  |
|                         (...)    |   | Help Lang |                  | [Next episode >]   |               (v)|
|::::::::: media-bottom :::::::::::|   |           |                  | (CC)(Aa)(vol)      |                  |
| The Contract Bride  [AI-GENER.]  |   |           |                  | =====o------  0:42 |                  |
| Ep 3 . Free        [+ Follow]    |   |           |                  +--------------------+                  |
| She married him for reven... more|   +-----------+---------------------------------------------------------+
| [Next episode >]   (CC)(Aa)(vol) |    Action rail sits beside the column (inline-end), not over the video.
| =========o-----------  0:42/1:58 |    (^)/(v) = previous/next item buttons (single-pointer alternative).
+----------------------------------+
|ForYou Discover Rewards MyList Pro|
+----------------------------------+
```
- **Layout:** compact/sm: full-bleed VerticalVideoPlayer, transparent top bar with Tabs `segmented` + search, ActionRail inline-end (inset 12, gap 20, within 35-85% height per BRAND 8 safe zone), caption block on bottom scrim, progress bar above the tab bar. md+: centred column (height = viewport − 32, width = height × 9/16, radius 16) + ActionRail beside it + prev/next IconButtons at the far inline-end edge; keyboard ↑/↓ when focused.
- **Components:** VerticalVideoPlayer + overlay controls (COMPONENTS 6.2), Tabs `segmented` (media), IconButton `rail`, Button (Follow, Next episode), Badge `ai`, LockedEpisodeSheet, EpisodesSheet, LanguagePicker `track`, Sheet (report, share, why), Toast.
- **Controls → action:**

| Control | Action |
|---|---|
| Swipe / wheel / ↑↓ / prev-next buttons | Move one item; active item plays, others pause; preload next item within data budget (FEED-003, NFR-PERF-07); fetch next page (C-FEED) when 3 items remain |
| Mode tabs | C-FEED `mode`; Following for guests → EmptyState "Follow series to see their new episodes here" + "Create a free account" |
| Tap video | Toggle chrome (compact); centre button play/pause |
| Like / double-tap | C-LIKE (optimistic, rollback on error with Toast) |
| Save | C-FAV |
| Episodes | EpisodesSheet (C-EPISODES) |
| Share | native share / copy link (canonical episode URL + `ref`) |
| Overflow: Report / Not interested / Hide series / Why this video | report Sheet → C-REPORT · C-FEED-FEEDBACK (applies on next page) · C-WHY |
| + Follow | C-FOLLOW; guest → `/auth?reason=follow`; first follow → push explanation then OS prompt (NOTIF-002) |
| Series title | V08 |
| Next episode | C-ACCESS(next) → series mode V10 `…/ep/{n+1}` or LockedEpisodeSheet |
| CC / Aa (languages) | LanguagePicker `track` (2 taps from playing video); persist C-PREFS |
| Sound | global mute toggle; web first item shows "Tap for sound" pill (muted autoplay) |
| Locked card (≤ 1 per 10 items, BR-912) | "See unlock options" → LockedEpisodeSheet (C-ACCESS) · "Not now" → next item, suppress series 24 h |
| Continue card (position 1, BR-905) | "Continue Ep 5 · 0:42" → V10 at saved position |
| Interstitial (mobile, non-premium) | Only at an episode boundary after the 3rd completed episode, ≤ 1 per 3 boundaries, ≥ 5 min apart, labelled "Ad" (BR-530..534). Never mid-episode. Web: none in v1 (not defined in BR; ads owner to decide) |

- **Data:** C-FEED (items with `access`; ALLOW items get a token via C-PLAY when they become next), C-PROGRESS, C-STREAM-HB.
- **States:** L: poster (dominant colour → thumbnail) + spinner after 500 ms. E: "No stories in your languages yet" + "Add a language" (V23) + "Show all languages". Err: in-frame error + Retry. Deg: popularity feed silently. Off: cached posters, Banner offline, playback stops after buffer. Lock: locked card. Deny: stream limit (BR-1421) "You're watching on 2 other devices" + "Stop other streams" (C-STREAM-HB); account restricted → G-ACTIVE.
- **A11y:** web `role="feed"` of `article`s labelled "Episode 3, The Contract Bride"; Flutter custom semantics actions "Next video", "Previous video", "Like"; chrome never hides focused controls; captions follow preference.
- **Events:** `feed_impression`, `feed_swipe`, `playback_*`, `like_toggle`, `favorite_toggle`, `follow_toggle`, `share_*`, `feed_feedback`, `why_shown`, `locked_episode_view {source: feed}`, `locked_card_dismiss`, `continue_card_click`, `subtitle_change`, `audio_track_change`.

### V03 Home (Discover root)
- **Route:** web `/discover`; app `/discover`. **Guard:** G-GUEST.
- **Purpose:** browse curated and personal rails (SER-003).
- **Layout:** compact: TopAppBar `large` "Discover" with SearchBar `header`, bell (badge), CoinBalance `chip` (registered) → Tabs `pill` [Home · Trending · Explore] → featured hero (single item, manual "Next" button; no auto-rotation) → "Continue watching" rail (if any) → admin rails (Editor's picks, collections) → "Trending" ranked rail → "New releases" → genre rails → "Premium exclusives" (if any). md+: rails with scroll buttons, 6-8 posters visible; hero 16:9 with copy at start.
- **Components:** TopAppBar, SearchBar, CoinBalance, Tabs, Rail, SeriesPoster (`hero`, `rail`, `ranked`), ContinueWatchingCard, Badge.
- **Controls → action:** search → V06 · bell → V22 · coin chip → V12 · tabs → V04/V05 · hero "Play Ep 1"/"Continue" → V10 (C-ACCESS) · hero "Details"/poster → V08 · continue card → V10 at position · card overflow "Remove" → C-CONTINUE delete (Undo toast) · "See all" → V07.
- **Data:** C-HOME, C-CONTINUE, C-WALLET (chip), C-INBOX unread count.
- **States:** L: 3 skeleton rails. E: catalog empty → "New stories are on the way". A failing rail is hidden (others render). Err: full EmptyState only if C-HOME fails. Off: app shows last cached Home + Banner.
- **A11y:** each rail = `section` + `h2`; scroll buttons named "More in Trending".
- **Events:** `home_rail_impression`, `home_item_click`, `continue_card_click`.

### V04 Trending
- **Route:** `/discover/trending` (both). **Guard:** G-GUEST.
- **Purpose:** series ranked by 7-day distinct viewers (J-16).
- **Layout:** compact: genre Chips (`filter`, from categories) + audio-language Select → list of SeriesPoster `ranked` rows (rank numeral `display-md`, poster 72×108, title, genre · episodes, "Rising" label when up ≥ 5 places). md+: 4-6 column ranked grid.
- **Controls → action:** chip/select → C-TRENDING `genre`,`lang` · row → V08 · row play icon → V10 Ep 1 or continue.
- **States:** E: "No trending series in Қазақша yet" + "Show all languages". Others standard.
- **Events:** `trending_item_click {rank}`, `trending_filter_change`.

### V05 Explore
- **Route:** `/discover/explore`. **Guard:** G-GUEST.
- **Purpose:** browse by genre, language, status (SER-004).
- **Layout:** genre tile grid (textless art + localized name on scrim; 2 cols compact, 4 md, 6 lg) → "Browse by language" tiles (endonyms) → editorial collections → filterable results (FilterBar: audio language, subtitle language, status Completed/Ongoing, sort Popular/New/A-Z) as poster grid with cursor pagination.
- **Controls → action:** genre tile → V07 · language tile → C-CATALOG `audio=` · filters → C-CATALOG · poster → V08.
- **Events:** `category_view`, `explore_filter_apply`.

### V06 Search
- **Route:** `/search?q=&genre=&lang=&status=` (both). **Guard:** G-GUEST.
- **Purpose:** find series by any localized title, genre (SRCH-001..003).
- **Layout:** SearchBar `page` (autofocus). Before typing: Recent searches (device-local, removable, "Clear all") + Trending searches + genre Chips. Typing: suggestions (series, genres). Results: count + filter button (Sheet on compact, start column on lg) + SeriesPoster `compact-row` list (compact) / grid (md+).
- **Controls → action:** type → C-SEARCH suggest (debounced 250 ms) · submit → C-SEARCH · recent item → re-run · remove recent → local · filters → C-SEARCH filters · result → V08 · result "Play" → V10.
- **States:** E (no results): "No results for 'xyz'" + popular series rail (J-16 F1). Deg: search service down → title prefix search + note "Showing title matches only" (J-16 F2). Off: recent searches only.
- **A11y:** `h1` "Results for 'xyz'"; result count announced.
- **Events:** `search_submit {query_len, result_count}`, `search_result_click`, `search_no_results`.

### V07 Genre categories (genre and collection pages)
- **Route:** `/discover/genre/{slug}`, `/discover/collection/{slug}` (both). **Guard:** G-GUEST. ISR, indexable.
- **Purpose:** all series in a genre or editorial collection.
- **Layout:** header (`display-md` name, localized description, count; collections: 16:9 hero art) → Tabs `underline` sort [Popular · New · A-Z] → filters (audio language, status) → poster grid (2/3/5/7 columns by breakpoint), cursor pagination.
- **Controls → action:** sort/filter → C-CATEGORY · poster → V08.
- **States:** E: "No Thriller series in your languages yet" + "Show all languages". Deny: unknown slug → 404 page with Explore link.
- **Events:** `category_view {slug, type}`, `home_item_click {rail_id: category}`.

### V08 Series details
- **Route:** web `/series/{slug}`; app `/series/:slug` (root, no tab bar). **Guard:** G-GUEST. ISR public + CSR per-user states.
- **Purpose:** decide to watch; see episodes and their states (SER-001, SER-002, LANG-004).

```
compact                                   lg
+--------------------------------+   +--------------------------------------------------------------------+
| (<)                  (share)(...)|  | rail |  +-----------+  The Contract Bride               [AI-GENERATED]|
|   16:9 trailer / key art        |   |      |  |  POSTER   |  16+ . Romance, Revenge . 62 episodes . Ongoing |
|   (pause)(mute)                 |   |      |  |   2:3     |  Audio: English, Русский +4  Subtitles: 12      |
|:::::::::: scrim ::::::::::::::::|   |      |  |  320 px   |  She married him for revenge. He married her to |
| The Contract Bride   (display)  |   |      |  | (sticky)  |  hide a secret.                         More    |
| 16+ . Romance . 62 ep . Ongoing |   |      |  +-----------+  [ Continue Ep 5 . 0:42 ] (Save)(Follow)(Share)|
| [AI-GENERATED]                  |   |      |                 First 10 episodes free. How unlocking works  |
| Audio: English, Русский +4  >   |   |      |  [Episodes] More like this  Details                            |
| She married him for revenge...  |   |      |  1-30  31-62                                                   |
| [   Continue Ep 5 . 0:42     ]  |   |      |  [1][2][3][4][5*][6][7][8][9][10][11 L 50][12 L 50] ...        |
| (Save)   (+Follow)   (Share)    |   |      |  legend: Free . Unlocked . Premium . Locked (price)            |
| First 10 episodes free.  How?   |   +--------------------------------------------------------------------+
| [Episodes] More like this Details
| 1-30  31-62                     |
| [1 ][2 ][3 ][4 ][5*][6 ]        |
| [7 ][8 ][9 ][10][11L][12L]      |
+--------------------------------+
```
- **Layout:** compact: 16:9 trailer/key art with scrim, title `display-lg`, meta row (rating Badge, genres, count, status), AI Badge (BR-1336), language availability row (opens Sheet), synopsis 3 lines + "More", primary CTA (Play Ep 1 / Continue Ep N · time / Play Ep N for next), Save / Follow / Share, free-episodes note with "How unlocking works", Tabs [Episodes · More like this · Details]; Episodes tab: range Tabs for > 30 episodes + EpisodeTile `number` grid (6 per row). md: same, 8-10 tiles per row. lg: two columns: sticky 2:3 poster (320) + CTAs start; content end; EpisodeTile `list` with thumbnails optional toggle.
- **Components:** TopAppBar `transparent-media`, Badge, Button, IconButton, Tabs, EpisodeTile, SeriesPoster, Sheet, LanguagePicker (read-only list).
- **Controls → action:** Play/Continue → V10 (C-ACCESS then C-PLAY or V11) · Save → C-FAV · Follow → C-FOLLOW (guest → auth) · Share → share sheet · episode tile → V10 (locked tiles open V10 with `?sheet=unlock`) · language row → Sheet listing published audio/subtitle languages with BR-1107 labels · "How unlocking works" → help article (C-HELP) · overflow Report → C-REPORT · More like this poster → V08 · trailer pause/mute (local; trailers always free, BR-108).
- **Data:** C-SERIES (public), C-EPISODES (per-actor access), C-CONTINUE (this series).
- **States:** L: header + tile skeletons. E: no published episodes yet → "Coming 20 Dec" + "Follow to get notified". Err: standard. Off: cached metadata; tiles show cached states, unlock disabled. Deny: unpublished/geo/rating → full-page "This series isn't available in your current region" (or rating/unpublished variants) + Discover link.
- **A11y:** episode grid is a list; tile names include state and price ("Episode 11, locked, 50 coins").
- **Events:** `series_view {source}`, `episode_tile_click`, `favorite_toggle`, `follow_toggle`, `share_initiated`, `trailer_play`.

### V09 Episode list
- **Route:** `/series/{slug}/episodes` (page); EpisodesSheet in the player (`?sheet=episodes`); md+ side drawer via intercepted route. **Guard:** G-GUEST.
- **Purpose:** jump to any episode and see each one's state (SER-002).
- **Layout:** header ("62 episodes · 10 free", AI Badge) → range Tabs → "Go to episode" number Input (long series) → "Hide watched" Switch → EpisodeTile grid (`number`, compact) or `list` (md+) → legend → footer (registered, not minor): Switch "Auto-unlock the next episode with coins" (BR-215, default off) with note "You'll see the price each time. Max 20 a day."
- **Controls → action:** tile → V10 / V11 · go to episode → scroll + focus tile · auto-unlock → C-PREFS.
- **Data:** C-EPISODES. **States:** standard; Lock: tiles only.
- **Events:** `episode_list_open {source}`, `episode_tile_click`, `settings_change {key: auto_unlock}`.

### V10 Full-screen player (series mode)
- **Route:** web `/series/{slug}/ep/{n}`; app `/series/:slug/ep/:n` (root, no tab bar). Sheets via `?sheet=`. **Guard:** G-GUEST.
- **Purpose:** watch an episode with full controls; swipe through the series.

```
compact                                    lg (series mode)
+----------------------------------+   +---------------------------------------------------------------------+
| (<) The Contract Bride      (...)|   | (<) The Contract Bride . Ep 12        +----------------+ EPISODES   |
|                                  |   |                                       |                | 1-30 31-62 |
|           9:16 VIDEO             |   |      (heart)                          |   9:16 VIDEO   | [10][11]   |
|                        (heart)   |   |      (save)                           |                | [12*][13 L]|
|                        (save)    |   |      (share)                          |                | ...        |
|        ( || )                    |   |                                       |  "subtitle"    |            |
|                        (share)   |   |                                       | Ep 12 . The ring          |
|     "Subtitle line on 60% box"   |   |                                       | [Next ep >] (CC)(Aa)(HD)  |
|::::::::::::::::::::::::::::::::::|   |                                       | ====o----- 0:42 / 1:58    |
| Ep 12 . The ring   [AI-GENERATED]|   |                                       +----------------+            |
| [Next episode >]                 |   +---------------------------------------------------------------------+
| (||)(vol)        (CC)(Aa)(HD)(..)|    lg: EpisodesSheet docked as a 360 px side panel; rail beside the column
| ==========o--------  0:42 / 1:58 |
+----------------------------------+
```
- **Layout:** compact: full-bleed; top bar (back, series title `title-sm`, overflow); ActionRail (Like, Save, Share; Episodes moves to the controls row); subtitles at `component.player.subtitle-bottom-offset` above the caption block; controls row (play/pause, mute, CC, languages, quality, overflow: speed (P2), report); progress with time. md: centred column + rail beside. lg: + docked EpisodesSheet panel (360). Web: fullscreen button (F key).
- **Components:** VerticalVideoPlayer + overlay controls, EpisodesSheet, LanguagePicker `track`, LockedEpisodeSheet, Sheet, Toast, Banner.
- **Controls → action:** play/pause/seek (local; C-PROGRESS every 10 s and on pause/background/close) · swipe up/down or next/prev → `…/ep/{n±1}` (C-ACCESS → C-PLAY) · end → 3 s countdown card with Cancel → next (PLAY-004; button only under reduced motion) · next locked → V11 for next · CC/Aa → LanguagePicker (switch tracks in place ≤ 1 s; C-PREFS) · quality → Auto/720p/1080p (1080p shows crown for non-premium → V16, PLAY-008) · like/save/share/report as V02 · back → where series mode was entered.
- **Data:** C-ACCESS, C-PLAY (token TTL 10 min, silent refresh), C-PROGRESS, C-STREAM-HB, C-EPISODES (sheet), C-PREFS.
- **States:** L: poster + spinner (≥ 500 ms). Err (PLAY-007): network → "We couldn't load this episode. Check your connection and try again." + Retry; token → one silent refresh, then the network message; decode → "This episode can't play on this device." + Help; not found → "This episode isn't available." + series link. Off: pause at end of buffer + Banner. Lock: V11. Deny: stream limit, geo, rating, suspended (as V02). Missing chosen audio for this episode → original audio + Toast "German audio isn't available for this episode" (J-15 F1).
- **A11y:** Esc exits fullscreen; `aria-live` "Episode 12 playing" on episode change; captions on by preference; all gestures have buttons.
- **Events:** `playback_start`, `playback_pause`, `playback_seek`, `playback_complete` (S), `playback_error`, `rebuffer`, `next_episode_click`, `autoplay_next`, `quality_change`, `subtitle_change`, `audio_track_change`, `stream_limit_hit` (S).

### V11 Locked episode
- **Route:** not a route: a state of V02/V10 when C-ACCESS returns LOCKED/LOCKED_PREMIUM (NAVIGATION N-D4); deep link `…/ep/{n}?sheet=unlock`. **Guard:** G-GUEST (offers differ by actor).
- **Purpose:** explain the lock calmly and offer every permitted way in (BR-201..205, J-03, J-07, J-21).

```
compact (registered, 40 coins, price 60)          md+ (dialog over the player column, max 440)
+----------------------------------+              +-------------------------------+
| (<) The Contract Bride      (...)|              |          [ LOCK 64 ]          |
|  episode cover under solid 82%   |              |     Episode 12 is locked      |
|  ink overlay (no blur)           |              | You have 40 coins. This       |
| +------------------------------+ |              | episode needs 60.             |
| |         [ LOCK 64 ]          | |              | [ Get coins                 ] |
| |    Episode 12 is locked      | |              | [ Watch an ad to unlock 0/3 ] |
| | You have 40 coins. This      | |              | [ (crown) Get Premium:      ] |
| | episode needs 60.            | |              | [   every episode, no ads   ] |
| | [ Get coins                ] | |  primary     | approx. EUR 0.59 (EU only)    |
| | [ Watch an ad to unlock 0/3] | |  secondary   |           Not now             |
| | [ (crown) Get Premium:     ] | |  premium     +-------------------------------+
| | [   every episode, no ads  ] | |
| |  approx. EUR 0.59 (EU only)  | |   balance >= price: primary = "Unlock for 60 coins"
| |           Not now            | |   guest: primary = "Create a free account", secondary = "Sign in"
| +------------------------------+ |   LOCKED_PREMIUM: only the Premium CTA (+ early-access date)
+----------------------------------+
```
- **Components:** LockedEpisodeSheet (COMPONENTS 5.3), CoinBalance `inline`, PriceTag, Button, AdRewardButton, Banner, Toast.
- **Controls → action:**

| Control | Action |
|---|---|
| Unlock for N coins | C-UNLOCK `{expected_price: N}` + Idempotency-Key (UUIDv4 created when the sheet opens, reused on retry: J-07 F4) → `{balance_after, playback_token}` → unlock animation → play. 402 → switch to Get coins. 409 PRICE_CHANGED → Banner "The price changed to 70 coins" + updated CTA. 200 ALREADY_ENTITLED → play |
| Get coins | V17 `?shortfall={price-balance}&return={this URL}?sheet=unlock` (smallest covering pack highlighted, J-07 F1) |
| Watch an ad to unlock (n/K) | V15 `purpose=unlock&episode=` (C-AD-ELIG pre-check; disabled with reason text if ineligible) |
| Get Premium | V16 `?return=` |
| Create a free account / Sign in (guest) | V26 / V25 with `next` = this URL (modal on web); after auth + merge, sheet reopens with real offers (NAVIGATION 8.4) |
| Not now | Close sheet; feed → next item (BR-912 24 h suppression); player → cover stays with "See unlock options" button |
| How unlocking works | help article (C-HELP) |
- **Data:** C-ACCESS (offers incl. `euEquivalent`, early date), C-WALLET, C-AD-ELIG, C-AD-STATUS (ad progress).
- **States:** L: CTA skeletons, disabled. Unlocking: primary loading, others disabled. Ad in progress: "Ad 2 of 3 watched · finish within 48 min" (BR-214). Off: all CTAs disabled + "You're offline". Err: Retry + Help. Wallet frozen (423) → coin CTA hidden, Banner "Your wallet is under review. Free and Premium episodes still play." Deny variants: geo/rating/account restricted → no purchase CTAs.
- **A11y:** dialog; focus to title; price inside each CTA name; no timers or urgency copy (BRAND 2).
- **Events:** `locked_episode_view`, `unlock_offer_tap`, `episode_unlocked` (S), `unlock_failed`, `signup_view {reason: locked}`.

### V12 Coin wallet (+ transaction history)
- **Route:** web `/wallet`, `/wallet/history`; app same (Profile branch). **Guard:** G-ACCOUNT.
- **Purpose:** show the server balance honestly and where coins came from and went (WAL-001, WAL-002).

```
compact                                        lg
+----------------------------------+   +-----------+----------------------------+---------------------------------+
| (<) Wallet                    (?)|   | rail      | BALANCE                    | TRANSACTIONS   [All][Purchased]|
|  140 coins            (numeric-lg)|  |           |  140 coins                 |  [Earned][Spent][Expired]       |
|  Purchased 100 . Bonus 40        |   |           |  Purchased 100 . Bonus 40  | 16 Dec  Unlock Ep 12   -60  140 |
|  20 bonus coins expire 20 Dec    |   |           |  20 bonus expire 20 Dec    | 16 Dec  Daily bonus    +10  200 |
|  [         Get coins          ]  |   |           |  [ Get coins ]             | 15 Dec  Ad reward      +10  190 |
|  (Earn free coins) (Redeem code) |   |           |  Earn free coins           | 14 Dec  Coins purchase +550 180 |
| +------------------------------+ |   |           |  Redeem a code             | ...            [Load more]      |
| | (crown) Premium: every       | |   |           |  Premium card              |                                 |
| | episode, no ads          (>) | |   |           |                            |                                 |
| +------------------------------+ |   +-----------+----------------------------+---------------------------------+
|  Recent                  See all |
|  Unlock Ep 12 . Bride   -60  140 |
|  Daily bonus            +10  200 |
|  Ad reward              +10  190 |
|  Coins have no cash value and    |
|  can't be transferred. Terms     |
+----------------------------------+
```
- **Layout:** compact: CoinBalance `header` → Get coins (primary) → Earn free coins / Redeem a code → Premium upsell card (non-premium) → recent 5 LedgerRows + "See all" → footer note (BR-301). History page: Tabs [All · Purchased · Earned · Spent · Expired] + LedgerRow list (cursor). lg: two panes (balance + actions | ledger).
- **Components:** CoinBalance, Button, Card, LedgerRow, Tabs, Pagination `cursor`, Modal (redeem), Banner, Sheet (row detail).
- **Controls → action:** Get coins → V17 · Earn free coins → V13 · Redeem a code → Dialog Input → C-PROMO (success Toast `reward` "+50 coins"; errors: invalid, expired, PROMO_EXHAUSTED, 429 PROMO_RATE_LIMIT "Too many attempts. Try again in an hour.") · ledger tab → C-LEDGER `type` · row → detail Sheet (type, amount, balance after, date, source, reference ID copyable, for spends "Paid with 30 bonus + 30 purchased coins", for bonus lots expiry) · "Report a problem with this transaction" → V28 ticket prefilled (category Payments, reference) · Premium card → V16.
- **Data:** C-WALLET, C-LEDGER.
- **States:** L: balance skeleton 3ch, rows skeleton. E: "No transactions yet. Claim your daily bonus or unlock an episode to get started." Off: last balance + "Updated 5 min ago", actions disabled. Debt (BR-710): row "Coin debt: 30. New coins repay it first." + "Why?" help. Frozen (BR-358: spend returns 423 WALLET_FROZEN): Banner "Your wallet is under review. You can still watch free and Premium episodes."; UX proposal (finance to confirm, BR is silent): hide Get coins while frozen so users don't buy coins they can't spend. Minor on web: Get coins hidden + "Purchases on the web need an adult account" (BR-409).
- **Events:** `coin_store_view {source: wallet}` (on tap), `promo_redeemed` (S), `ledger_filter_change`.

### V13 Rewards
- **Route:** web `/rewards`; app Rewards tab root. **Guard:** G-GUEST (preview); claims G-ACCOUNT + G-LEGAL.
- **Purpose:** daily check-in, rewarded ads, tasks in one place (RWD-001..004).
- **Layout:** compact: CoinBalance `chip` + "Earned today 40 of 300" (BR-460) → CheckInStrip (7 days) → Watch-ad Card with AdRewardButton "Watch an ad · +10 coins" + "6 left today" → Tasks preview (3 TaskRows) + "All tasks" → (P2) Invite friends card → "How rewards work" link (cap, bonus expiry 30 days). md+: 2-column (check-in + ads | tasks). Guest preview: same layout, amounts from public config, all claim buttons replaced by one primary "Create a free account to start earning" (BR-757). Premium: ad card hidden (BR-532).
- **Components:** CheckInStrip, AdRewardButton, TaskRow, CoinBalance, Card, Toast `reward`, Banner.
- **Controls → action:** Claim (today) → C-DAILY → Toast "+10 coins" + balance count-up; claim not open yet → disabled "Next bonus in 3 h 20 min" (BR-454) · Watch an ad → V15 `purpose=coins` · task Claim → C-TASKS claim · task Go → deep link to where the task happens · All tasks → V14.
- **Data:** C-REWARDS, C-WALLET.
- **States:** L: strip and rows skeleton. E: no tasks → section hidden + "New tasks soon". Off: claims disabled. Deny/limits (copy is generic, no fraud signals disclosed: BR-545): 409 DEVICE_ALREADY_CLAIMED → "Today's bonus was already claimed on this device." · EARN_CAP_REACHED → "You've reached today's earning limit. Come back tomorrow." · held for review (BR-541) → "Your reward is being checked. This can take up to 7 days." · suspended (BR-324) → Banner, no claims.
- **Events:** `daily_claimed` (S), `task_claimed` (S), `ad_reward_prompt_view`.

### V14 Tasks
- **Route:** `/rewards/tasks` (both). **Guard:** G-GUEST (view) / G-ACCOUNT (claim).
- **Purpose:** full task catalog with progress (BR-461..465).
- **Layout:** Tabs [Daily · Weekly · One-time] → TaskRow list (title, progress "2 of 3 episodes", reward PriceTag, reset "Resets in 5 h" in reward timezone, Claim/Go) → collapsed "Claimed today" → note "Unclaimed rewards lapse when the task resets."
- **Controls → action:** Claim → C-TASKS claim · Go → deep link (e.g., `/feed`, a series).
- **States:** E: "No tasks right now. Check back tomorrow." Others as V13.
- **Events:** `task_claimed` (S), `task_go_tap {task_id}`.

### V15 Advertising reward screen
- **Route:** web `/rewards/ad?purpose=coins|unlock&episode=`; app `/rewards/ad` (root modal). **Guard:** G-ACCOUNT, G-LEGAL. Web additionally requires flag `ads.web_rewarded.enabled` (default off, BR-520) and a mobile-optimized page: Google Publisher Tag rewarded ads "are only supported on mobile optimized pages where zoom is neutral", and the slot "may return null" on unsupported pages ([GPT rewarded](https://developers.google.com/publisher-tag/samples/display-rewarded-ad)). Desktop web never shows rewarded CTAs.
- **Purpose:** a voluntary, disclosed, server-verified ad reward (BR-500..520, J-09).
- **Layout (one Sheet, 4 states):** (1) **Offer**: icon `tv-minimal-play`, title "Watch a short ad to get +10 coins" or "Ad 2 of 3 to unlock Episode 12", body "Coins arrive after the ad ends and we confirm it. Closing early gives nothing.", primary "Watch ad", ghost "Not now", caps line "6 left today". (2) **Loading** "Loading ad…" + Cancel (10 s timeout). (3) **Provider ad** (full-screen SDK UI, not ours). (4) **Result**: confirming ("Confirming your reward…", spinner) → credited (Toast `reward` "+10 coins", balance count-up; unlock purpose: "Episode 12 unlocked" → return and play, or "2 of 3 done. Finish within 58 min.") / pending ("Reward pending. We'll add it as soon as it's confirmed." + inbox notification on credit) / not earned ("Watch the full ad to get the reward.") / no fill ("No ads available right now. Try again later.").
- **Controls → action:** Watch ad → C-AD-SESSION `{purpose}` → load provider ad with `user_id` + `custom_data = ad_session_id` (mobile SSV, BR-503; [AdMob SSV](https://developers.google.com/admob/android/ssv)) → on close poll C-AD-STATUS every 2 s for 30 s, then rely on inbox/push. Web: on `RewardedSlotGrantedEvent` → C-AD-WEB-GRANT (credit `CLIENT_ATTESTED`, BR-520). Not now / Cancel → close (session expires unused; no penalty). Done → `return` path.
- **Data:** C-AD-ELIG, C-AD-SESSION, C-AD-STATUS, C-AD-WEB-GRANT, C-WALLET.
- **States:** ineligible (from C-AD-ELIG / 429/409): AD_CAP_HOURLY / AD_COOLDOWN → "Come back in 12 min"; AD_CAP_DAILY → "You've reached today's ad limit. Back tomorrow."; SESSION_IN_PROGRESS → "Finish your current ad first."; EARN_CAP_REACHED → as V13; consent unresolved (EEA/UK/CH) → CMP dialog first (ADS-007, BR-501). Off: "You need a connection to watch ads." Client reward callback never credits on mobile; UI waits for server CREDITED (BR-506).
- **A11y:** state changes announced; Offer is a dialog with focus on the title; provider ad accessibility is the SDK's.
- **Events:** `ad_reward_prompt_view`, `ad_requested`, `ad_impression`, `ad_start`, `ad_complete`, `reward_verified` (S), `reward_credited` (S), `ad_no_fill`, `ad_closed_early`.

### V16 Subscription (Premium)
- **Route:** web `/premium?plan=&return=`; app `/premium`. **Guard:** G-GUEST (view); buy: G-ACCOUNT + G-LEGAL (+ G-ADULT on web).
- **Purpose:** clear paywall and subscription management (PREM-001..009, J-12, J-13).
- **Layout:** compact: `display-md` "Premium" → benefits list (icons + text, from plan flags: every eligible episode, no ads, Premium series, early access, up to 1080p where available) → PlanCard radio group (Weekly / Monthly / Annual / custom) each with store price string, period and renewal terms under the price → trial terms if any → primary "Subscribe for $4.99/month" (label includes price and period) → legal block "Premium: all episodes, no ads. Renews at the price shown until you cancel. Cancel anytime in {platform path}." + Terms + Privacy links → "Restore purchases" (apps). md+: plans in a row, benefits beside. **Subscribed state:** PremiumStatusCard (plan, platform, "Renews 16 Jan" or "Access until 16 Jan", auto-renew state) + Manage + benefits; grace/on-hold Banner "Payment failed. Update your payment method to keep Premium." + store link (J-13).
- **Components:** PlanCard, Button, Banner, PremiumStatusCard, Modal (double-billing warning), Toast.
- **Controls → action:** plan select (local) · Subscribe → iOS StoreKit / Android Play Billing → C-IAP-VERIFY; web → C-SUB-WEB checkout (PSP) → return page polls C-ENTITLEMENTS until `active` (≤ 5 s target, J-12 S) → "Premium is on" → `return` · double-billing check before purchase: if another entitlement is `active` with auto-renew (BR-611) → blocking Modal "You already have Premium through Google Play. Buying here would charge you twice." [Keep current plan] [Buy anyway] · Restore → C-RESTORE · Manage → Google Play deep link / StoreKit manage sheet / web: C-SUB-WEB (cancel, resume, change plan; upgrade immediate, downgrade at period end: BR-613) · Cancel (web) → confirm "Premium stays on until 16 Jan" → C-SUB-WEB cancel.
- **Data:** C-PLANS, C-ENTITLEMENTS.
- **States:** L: plan skeletons. E: no plans for platform/region → "Premium isn't available in your region yet." Pending (Google) → "Payment pending. Premium starts when your payment completes." (BR-602). Store cancelled → no change, no error. Verify failed → "We couldn't verify this purchase. Contact support with reference VY-…" Off: buy disabled. Deny: guest → auth; minor on web → "Purchases on the web need an adult account."; iOS: no links to web checkout (BR-400).
- **Events:** `paywall_view {source}`, `purchase_start {plan, platform}`, `subscription_activated` (S), `purchase_failed {code}`, `restore_result` (S), `subscription_state_changed` (S), `double_billing_warning_shown`.

### V17 Coin purchases (coin store)
- **Route:** web `/wallet/coins?shortfall=&return=`; app `/wallet/coins`. **Guard:** G-ACCOUNT, G-LEGAL, web G-ADULT.
- **Purpose:** buy coin packs with the platform's billing (WAL-004, BR-400..415, J-08).
- **Layout:** CoinBalance `inline` → first-purchase Card if eligible (BR-408, "First purchase: 300 coins" + store price) → CoinPackCard grid (2 cols compact, 3 sm, 5 lg: coins `numeric-md`, store price string; covering pack shows chip "Covers Episode 12") → notes: "Purchased coins never expire. Bonus coins expire after 30 days." (BR-320/321, days from config) · "Coins have no cash value." → EU web only: ConsentCheckbox (unticked) "I agree that my coins are delivered immediately and that I lose my right of withdrawal once they're delivered." (BR-410; Pay disabled until ticked).
- **Controls → action:** pack → iOS StoreKit / Android Play Billing → C-IAP-VERIFY → credited → success Toast + balance → `return` (locked sheet re-checks C-ACCESS); web → C-CHECKOUT-WEB → PSP → return `/wallet/coins?payment={id}` → C-PAYMENT-STATUS polling ("Payment processing…"; credit only after the signed webhook).
- **Data:** C-PACKS, C-WALLET, C-PAYMENT-STATUS.
- **States:** L: pack skeletons. E: no packs in region → "Coins aren't available in your region yet." Pending (Google, BR-407) → "Payment pending. Coins arrive when it completes." Verify fail → reference + support. Daily web limit (BR-409) → "You've reached today's purchase limit." Refund-abuse block (BR-713) → "Web purchases are unavailable for this account. Contact support." App killed mid-purchase → next launch Toast "Your 550 coins were added" (server re-delivery, J-08 F2). Off: disabled.
- **Events:** `coin_store_view`, `coin_purchase_start`, `coin_purchase_credited` (S), `coin_purchase_failed`.

### V18 Profile
- **Route:** web `/profile`; app Profile tab root. **Guard:** G-GUEST.
- **Purpose:** identity, money, settings, help hub.
- **Layout:** registered: header (Avatar `xl`, display name, email, Premium Badge) + "Edit profile" → Banners (verify email, premium grace/on-hold, legal minor update) → Wallet Card (CoinBalance + Get coins) → Premium Card (PremiumStatusCard or upsell) → list rows: Notifications (unread), Settings (Language, Playback, Notifications, Privacy, Account, Devices), Help & support, Legal, "Open Creator Studio on the web" / "Open Admin" (staff only), Sign out. Guest: sign-in Card "Sign up to keep your progress on all devices and unlock more episodes" (Create account / Sign in) → Language, Playback, Privacy ("Clear data on this device"), Help, Legal.
- **Controls → action:** Edit profile → Sheet (display name, preset avatar) → C-ME-UPDATE · Resend verification → C-VERIFY resend · rows → routes · Sign out → C-LOGOUT → `/feed` as new guest session · Studio/Admin → external browser.
- **Data:** C-ME, C-WALLET, C-ENTITLEMENTS, C-INBOX (count).
- **States:** standard; Off: cached profile, money actions disabled.
- **Events:** `profile_edit_save`, `verify_email_resend`.

### V19 Watch history (+ Unlocked)
- **Route:** `/my-list/history`, `/my-list/unlocked` (both). **Guard:** G-GUEST (history), G-ACCOUNT (unlocked).
- **Purpose:** what I watched, clearable (PROF-003); what I own (J-05).
- **Layout:** My List Tabs `underline` [Continue · Favorites · Following · History · Unlocked] → History: groups (Today, Yesterday, This week, Earlier) of rows (thumb, series, "Ep 4 · 80% watched", time) → "Clear all history". Unlocked: series rows "12 episodes unlocked" → expandable episode list with source (Coins / Ad / Promo / Gift from support). Guest Banner: "Sign up to keep your history on all devices."
- **Controls → action:** row → V10 at position · row overflow Remove → C-HISTORY delete (Undo Toast) · Clear all → confirm Modal → C-HISTORY delete all · Unlocked row → V08.
- **Data:** C-HISTORY, C-UNLOCKS.
- **States:** E: "Nothing here yet. Episodes you watch will show up here." / "No unlocked episodes yet." Cleared: EmptyState `cleared`.
- **Events:** `history_item_remove`, `history_clear_all`.

### V20 Favorites (+ Following)
- **Route:** `/my-list/favorites`, `/my-list/following`. **Guard:** G-GUEST (favorites), G-ACCOUNT (following).
- **Purpose:** saved series; followed series and their alerts.
- **Layout:** sort Select (Recently added / Recently watched / A-Z) + "Edit" → SeriesPoster grid with progress; edit mode: multi-select + "Remove (3)". Following: rows with series + Switch "New episode alerts".
- **Controls → action:** poster → V08 · Remove → C-FAV delete (Undo) · follow alert Switch → C-FOLLOW `{notify}` (if OS permission off → explanation + system settings link) · Unfollow → C-FOLLOW delete.
- **States:** E: "Nothing in Favorites yet. Tap the bookmark on any series to save it here." / "Follow a series to get its new episodes first."
- **Events:** `favorite_toggle`, `follow_toggle`.

### V21 Continue watching
- **Route:** `/my-list/continue` (My List default) + rail in V03. **Guard:** G-GUEST.
- **Purpose:** resume in one tap across devices (J-18, BR-762).
- **Layout:** ContinueWatchingCard list (full-width on compact, 3-4 per row md+), ordered by last watched; "Up next" label when the next episode is the target; next-locked variant shows lock + price.
- **Controls → action:** card → V10 at server position (or next ep at 0) · locked next → V10 `?sheet=unlock` · Remove → C-CONTINUE delete (Undo).
- **Data:** C-CONTINUE. **States:** E: "Start a series and it will show up here." + "Browse series". Off: cached list.
- **Events:** `continue_card_click`, `continue_remove`.

### V22 Notifications
- **Route:** `/notifications` (both). **Guard:** G-ACCOUNT.
- **Purpose:** in-app inbox (NOTIF-001).
- **Layout:** Tabs [All · New episodes · Rewards · Account] → NotificationRow list (cursor) → "Mark all as read" → gear → `/settings/notifications`. Card when OS push is off and user follows ≥ 1 series: "Turn on notifications to know when new episodes drop" (NOTIF-002).
- **Controls → action:** row → its `path` + C-INBOX read · mark all → C-INBOX read all · turn on → OS prompt → C-PUSH-TOKEN.
- **States:** E: "No notifications yet."
- **Events:** `notification_open`, `push_permission_result`.

### V23 Language settings
- **Route:** `/settings/language` (both). **Guard:** G-GUEST (stored on guest session, GUEST-002).
- **Purpose:** UI language and content language preferences, independently (LANG-001, LANG-003).
- **Layout:** "App language" LanguagePicker `ui` (16 endonyms, current checked) → "Watch in" LanguagePicker `content-order` (ordered list, Add language, Move up/down, remove) with explainer "We pick audio and subtitles in this order." → "Subtitles" radio (Off / Always on / When the audio isn't in my first language) → "Subtitle style" (size S/M/L/XL, background on/off, preview on a sample frame).
- **Controls → action:** app language → web: navigate to the same path under the new locale segment + `vy_locale` cookie + C-PREFS; app: relocalize in place (RTL flip for `ar`) + C-PREFS · content order / subtitles / style → C-PREFS (immediate, Toast "Saved").
- **States:** Off: changes queued locally and synced.
- **A11y:** every option has `lang` set; reorder has button alternative (SC 2.5.7).
- **Events:** `ui_language_change`, `settings_change {key}`.

### V24 Account settings (and settings sub-pages)
- **Route:** `/settings` index; `/settings/account`, `/settings/playback`, `/settings/notifications`, `/settings/privacy`, `/settings/devices`, `/settings/delete-account`. **Guard:** G-ACCOUNT (playback and privacy also guest).
- **Purpose:** account security and preferences (PROF-002, AUTH-006/007, J-19, J-20).
- **Layout and controls:**

| Section | Controls → action |
|---|---|
| Account | Email (change → new address + C-REAUTH → verification) · Password change (current + new → C-RESET flow variant; other sessions revoked) · Linked sign-ins Apple/Google (link/unlink; last method can't be removed) · Date of birth (read-only; "Contact support to correct") · Marketing emails Switch → C-NOTIF-PREFS · Sign out of all devices → confirm → C-LOGOUT all |
| Playback | Autoplay next episode · Data saver (NFR-PERF-07/08) · Cellular quality cap · Auto-unlock next episode with coins (BR-215; hidden for minors) · Keyboard shortcuts on/off (web, SC 2.1.4) · Reduce motion (in-app) · Personalized recommendations (off = BR-909 mode) → C-PREFS |
| Notifications | Per-category Switches (New episodes, Rewards reminders, Coin expiry reminders, Promotions; Security/Account shown as always on) + quiet hours (default 22:00-08:00, BR-1502) → C-NOTIF-PREFS |
| Privacy | Re-open consent choices (CMP) · personalized ads status (read-only explanation for minors, BR-1404) · Download my data → C-EXPORT (1 per 7 days; G-REAUTH to download) · Guest: Clear data on this device → C-GUEST delete + local wipe (GUEST-005) |
| Devices | Session list (device, platform, last active, "This device") → Sign out device → C-DEVICES delete (AUTH-007, BR-1420) |
| Delete account | Consequences page: purchased balance shown explicitly ("You'll lose 100 purchased coins", BR-325), active store subscription warning + Manage link (BR-1431), 30-day restore window → C-REAUTH → confirm (Button `danger` "Delete account") → C-DELETE → signed out → confirmation with restore instructions |
- **States:** standard; Err on save → inline FormField error, previous value restored.
- **Events:** `settings_change {key}`, `password_change` (S), `data_export_request` (S), `account_delete_request` (S).

### V25 Login
- **Route:** web `/login?next=&reason=` (modal when intercepted); app `/login`, or `/auth` sheet (method choice) from walls. **Guard:** G-ANON.
- **Purpose:** sign in without friction or cognitive tests (NFR-A11Y-07).
- **Layout:** logo, `headline-md` "Sign in", context line from `reason` ("Sign in to unlock Episode 12") → "Continue with Apple" (always on iOS when social login exists, AUTH-003) → "Continue with Google" → divider → Email + Password (show/hide) → "Forgot password?" → primary "Sign in" → "New here? Create an account". md+: centred card 440.
- **Controls → action:** Apple/Google → C-OAUTH · Sign in → C-LOGIN → (staff) TOTP step (Input `code`) → C-MFA verify → merge prompt if eligible (C-MERGE-PREVIEW/C-MERGE) → G-LEGAL → `next`.
- **States/errors:** wrong credentials → generic "Email or password is incorrect." (AUTH-002) · throttled → "Too many attempts. Try again in 2 minutes." · suspended → `/account-suspended` · pending deletion → "Your account is scheduled for deletion on 15 Jan. Restore it?" → C-DELETE restore · device limit (BR-1420) → Sheet "You're signed in on 5 devices. Sign out one to continue." (oldest preselected) → C-DEVICES delete → retry · OAuth cancelled → back silently · Off: "You're offline."
- **A11y:** `autocomplete` set; no CAPTCHA puzzles (abuse handled by rate limits, SC 3.3.8); errors announced and linked to fields.
- **Events:** `login_success` (S), `login_failed {code}`, `merge_prompt_shown`, `merge_completed` (S), `merge_declined`.

### V26 Registration
- **Route:** web `/register?next=&reason=&ref=`; app `/register`. **Guard:** G-ANON.
- **Purpose:** create an account with age gate, consent, and keep guest progress (J-04, BR-1401, BR-1410, BR-750).
- **Layout:** Stepper `wizard` (compact one step per screen; md+ one card with sections): (1) Method: Apple / Google / Email. (2) Email + password (rules list from server policy) + optional display name. (3) AgeGate: month + year, neutral wording. (4) Consents: ConsentCheckbox Terms + Privacy (required, unticked), separate marketing opt-in (unticked). (5) Create account → merge prompt → `next`.
- **Controls → action:** Create account → C-REG (or C-OAUTH then age + consent steps) → verification email sent (user can keep watching) → C-MERGE-PREVIEW → merge Modal → C-MERGE → G-LEGAL → `next`.
- **States/errors:** below min age → neutral refusal page "We can't create an account right now." (no DOB stored, device blocked 24 h: BR-1401) · email already registered → same success screen "Check your email to continue" (email tells the owner to sign in or reset; no account enumeration, J-04 F1) · OAuth cancelled → step 1 · merge conflict → Toast "This device's progress was already saved to another account" (BR-753) · Off: disabled.
- **A11y:** step headings; errors focus first invalid field; consent links open in a Sheet without losing input (SC 3.3.7).
- **Events:** `signup_view {reason}`, `signup_completed` (S), `merge_*`.

### V27 Password recovery
- **Route:** `/forgot-password`, `/reset-password?token=` (both; reset link is a verified app link). **Guard:** G-ANON (forgot), any (reset).
- **Purpose:** recover access safely (AUTH-005, J-06).
- **Layout:** Forgot: Email → "Send reset link" → confirmation "If an account exists for this email, we've sent a link. It expires in 30 minutes." + Resend (enabled after 60 s). Reset: New password + Confirm → "Set new password".
- **Controls → action:** Send → C-RESET-REQ · Set → C-RESET → signed in, other sessions revoked → Toast "Password changed. Other devices were signed out." → `/feed`.
- **States:** link expired/used → "This link has expired. Send a new one." · rate limited (> 5/h) → "Too many requests. Try again later."
- **Events:** `password_reset_completed` (S), `reset_link_invalid`.

### V28 Reporting and support
- **Route:** `/support` (help center), `/support/new`, `/support/tickets/{id}`, `/report/{type}/{id}` (and report Sheet in V02/V08/V10). **Guard:** G-PUBLIC (help, new ticket with email for guests), G-ACCOUNT (ticket history), G-GUEST (report, rate-limited).
- **Purpose:** self-help, contact, and content reporting (PROF-005, SOC-004, BR-1310/1311).
- **Layout:** Help: SearchBar + categories (Playback · Coins & payments · Premium · Account · Safety) + top articles + "Contact us" + "My tickets" + "My reports". New ticket: category Select → subcategory → description → attachments (screenshot) → for Payments: platform + store transaction ID field (PROF-005) + auto-filled reference from V12 → email (guests). Ticket: thread, status, reply box. **Report Sheet:** categories in plain language mapped to BR-1310 priorities: "Sexual content involving a minor" (P0), "Violence, terrorism or self-harm" (P0/P2), "Copyright or stolen content" (P1; rights holders get a link to `/copyright-notice`), "Real person, privacy or deepfake" (P1), "Hate or harassment" (P2), "Sexual content" (P2), "Spam or misleading" (P3), "Other" (P3) → optional details → Submit.
- **Controls → action:** search → C-HELP · Submit ticket → C-TICKET create → "We got it. Ticket T-4821." · reply → C-TICKET message · Report → C-REPORT → acknowledgement "Thanks. We'll review this. Report R-1234." (BR-1311); decisions for P0-P2 appear in "My reports".
- **States:** rate limit (10 reports/day) → "You've sent a lot of reports today. Try again tomorrow." · E: "No tickets yet." · Off: drafts kept locally.
- **A11y:** Help entry is in the same place everywhere (NAVIGATION P6, SC 3.2.6).
- **Events:** `help_search {query_len}`, `ticket_submit` (S), `report_submit` (S).

---

## 4. Creator Studio screens (web, desktop-first, `/studio`)

**Shared Studio chrome** (NAVIGATION 9): global sidebar, project sub-nav, top bar (project switcher, episode switcher, BudgetMeter, job tray with running count, help, avatar), episode pipeline Stepper on episode routes. **Guard:** G-STAFF + G-PERM (rows listed in NAVIGATION 9.2). compact/sm: review mode only (S01, approvals, S20, S22 read-only; editors show EmptyState "Use a screen at least 840 px wide to edit scenes").
**Shared Studio states:** Deny → EmptyState `permission` (403) · Budget not set (BR-1201) → Banner on every paid action "Platform AI budget is USD 0. Paid generation is blocked until a super admin sets a budget." (super admin: link to A12; creator: "Ask a super admin") · Gate blocked (409 GATE_NOT_PASSED) → action disabled with the gate named · Stale (BR-1003) → warning Banner naming the upstream change, with "Regenerate" and "Keep (needs re-approval)" · Job states use JobStatus · Editors autosave drafts every 10 s and on blur; unsaved-change guard on navigation.
**Shared Studio rules:** every paid action shows CostEstimate first (BR-1202..1204) and, above the approval threshold, becomes "Request approval"; auto-retry/fallback are server-side and visible as "Attempt 2 of 2" (BR-1221..1225); CONTENT_REJECTED never offers "Retry same prompt", only "Edit prompt" (BR-1222); no client ever resubmits a job in UNKNOWN_NEEDS_RECONCILE (BR-1226).
**Events:** Studio emits `studio_job_submitted` (S), `gate_decision` (S), `stage_resumed` (S), `publish_submitted` (S) plus `screen_view`; all mutations are also audit records where BR-850 applies (AI budget, approvals).

### S01 Production overview
- **Route:** `/studio` (and `/studio/p/{p}` filtered). **Perm:** 13/14.
- **Purpose:** what's in production, what's blocked, what needs me (STU-001).
- **Layout:** lg: StatCard row (Active projects · Episodes in production · Awaiting my approval · Jobs needing review · AI spend this month vs budget) → board of KanbanColumn by project stage (Development · Pre-production · Production · Post-production · Localization · Review · Published) with project cards (poster, title, "Ep 7 of 20", mini BudgetMeter, blockers count, next gate GateChip) · toggle Board/Table → side panel "My approvals" (gate requests) + "Needs attention" (FAILED_NEEDS_REVIEW, UNKNOWN_NEEDS_RECONCILE, STALE artifacts, budget ≥ 80 %). md: board scrolls horizontally; panel below.
- **Controls → action:** New series → S02 · card → project overview · card "Move to…" (stage is derived from pipeline state, so moves are only allowed where a manual stage exists, e.g. Archive) → C-PROJECTS PATCH · approval row → artifact screen in approve mode · attention row → job drawer (C-AI-JOB retry/cancel) · filters (owner, genre, stage) · search.
- **Data:** C-PROJECTS (overview view), `GET /studio/approvals?assignee=me` (C-APPROVAL), C-AI-JOB (`state=failed_needs_review,unknown_needs_reconcile`), C-COSTS (month).
- **States:** E: "Create your first series" + New series. Budget-not-set Banner. Standard L/Err.
- **A11y:** board columns are lists with counts; "Move to…" menu replaces drag (SC 2.5.7).

### S02 New series wizard
- **Route:** `/studio/new`. **Perm:** 13.
- **Purpose:** project + draft series + Story Bible v1 in one guided flow (STU-002, J-30).
- **Layout:** Stepper `wizard`, 5 steps, footer Back / Next / "Save draft and exit". (1) **Basics:** working title, genres (Chip multi), target audience, rating (ALL/13+/16+/18+), original language, planned episodes, target length (default 60-120 s), cadence. (2) **Visual style:** presets (default "Cinematic photoreal": founder feedback in CLAUDE.md), moodboard upload (each image needs a rights source: owned/licensed), aspect 9:16 (fixed, read-only). (3) **Budget:** project budget USD (cannot exceed platform remaining), per-episode budget, routing preset (Quality/Economy/Speed; default from A12), approval threshold shown (BR-1204). (4) **Concepts:** "Generate 3 concepts" (CostEstimate → `script.concept`) → 3 concept Cards (logline, synopsis, arcs, cliffhanger plan) with originality result (BR-1330) → Select / Edit / Regenerate. (5) **Review:** summary + "Create project" (+ optional "Generate episode outline now").
- **Controls → action:** step change → C-PROJECTS draft PATCH · Generate → C-ESTIMATE → C-AI-JOB `script.concept` · Create → C-PROJECTS POST (creates ProductionProject, Series DRAFT, Bible v1) → S03 · outline → C-AI-JOB `script.outline`.
- **States:** budget not set → step 4 generation disabled with reason; job failed → Retry (manual, costed); originality flag → concept Card warning "Similar to a protected work: {name}." Select disabled until edited and re-checked (BR-1330 blocks or flags).
- **Events:** `studio_job_submitted` (S), `project_created` (S), `wizard_step {step}`.

### S03 AI screenwriter
- **Route:** `/studio/p/{p}/writer`. **Perm:** 14, 15.
- **Purpose:** outline and per-episode screenplay generation with a visible, bounded context (STU-003, STU-006, J-31).
- **Layout:** lg 3 panes: (start) episode outline list with status chips (No script · Draft v3 · G1 pending · Approved · Stale) + "Generate outline for all episodes"; (centre) episode brief (goal, beats, cliffhanger, target runtime) + **Context preview**: Bible summary vN, characters in this episode, last 2 episode summaries, open threads, continuity rules; token meter vs budget (default 8k); include/exclude toggles; model line "Model: as configured for script tasks" + ModelPicker override (if permitted) + CostEstimate + "Generate screenplay"; (end) result preview with automatic checks (runtime ±20 %, unknown characters, banned content, dialogue language tags) + "Open in Story editor" + "Rewrite with notes".
- **Controls → action:** Generate → C-ESTIMATE → C-AI-JOB `script.episode {context_ref}` · Rewrite → C-AI-JOB `script.rewrite` · brief save → C-SCRIPT draft · context toggles → recompute token count (server) · Open → S04.
- **States:** RUNNING (JobStatus + Cancel) · CONTENT_REJECTED → "The model refused this request (content policy). Edit the brief." · Bible changed since draft → Banner "Story Bible changed (v3 → v4) since this draft." with Regenerate / Keep.
- **Events:** `studio_job_submitted` (S) `{task_type: script.*}`.

### S04 Story editor
- **Route:** `/studio/p/{p}/episodes/{e}/script`. **Perm:** 14; submit/approve G1: 16.
- **Purpose:** edit the screenplay with versions, diff, comments; pass G1 (STU-004, BR-1002, BR-1003).
- **Layout:** lg: (start 240) scene outline with Move up/down; (centre) structured screenplay editor: blocks Scene heading (INT/EXT + Location picker from S08), Action, Character (picker from Bible), Dialogue (language tag), Parenthetical, Camera direction, Cliffhanger marker; live runtime estimate; (end 360) Tabs [Checks · Comments · Versions · AI assist]. Header: "Draft v5 · autosaved 10:42", GateChip G1, primary "Submit for approval" (author) or "Approve" + "Request changes" (approver).
- **Controls → action:** typing → C-SCRIPT draft PUT (autosave) · Submit → C-APPROVAL `{gate: G1, version}` (blocked while blocking checks fail, unless override with reason) · Approve → C-APPROVAL decide (binds content hash) → dialog "Update the Story Bible" with generated episode summary + new facts (editable) → C-BIBLE version · Request changes → decide `changes` + comment · Versions: select → DiffView; "Restore as new draft" → C-SCRIPT restore · AI assist: rewrite selection → C-AI-JOB `script.rewrite` (diff shown before accept) · comment → thread on block.
- **States:** approved = read-only + "Create new draft" (confirm lists dependents that become STALE: "Scenes 3, 4, 7 will need regeneration review", BR-1003) · soft lock "Dilnoza is editing" with "Take over" (P1 has no real-time co-editing) · continuity issue (J-31 F1) → Checks tab item with "Jump" and "Override with reason".
- **Events:** `gate_decision` (S), `studio_job_submitted` (S).

### S05 Story Bible
- **Route:** `/studio/p/{p}/bible`. **Perm:** 14.
- **Purpose:** the persistent memory every script call reads (brief 12.2, STU-005).
- **Layout:** start nav: Synopsis · Characters (links S06) · Relationships (table + simple graph) · Locations (links S08) · Timeline (events by episode) · Visual style (palette, lenses, grade refs) · Important events · Episode summaries (auto after G1, editable) · Unresolved plot points (open/resolved) · Continuity rules · Glossary (per-language locked names/terms, BR-1105). Centre: editor. End: version list (vN, author, date, "Used by 4 scripts") + DiffView.
- **Controls → action:** edit → C-BIBLE draft PUT · "Publish Bible v5" → C-BIBLE version POST · add rule / mark thread resolved / add glossary term (with per-language translations) → draft · "Summarize Ep N" → C-AI-JOB `script.summary` · restore version → new draft.
- **States:** after publish: notice "4 scripts were written with v4. They are not changed automatically." (STALE, never auto-regenerated).
- **Events:** `bible_version_published` (S).

### S06 Character library
- **Route:** `/studio/p/{p}/characters`. **Perm:** 14.
- **Purpose:** all characters of the series, findable, comparable (brief 4).
- **Layout:** toolbar (SearchBar `inline-filter`, role filter Main/Supporting, status Draft/In review/Approved/Locked, "New character") → grid of character Cards (canonical portrait or placeholder initials, name, role, GateChip G2, voices "3 of 5 languages", episodes count, continuity alerts) → multi-select → "Compare (3)" → CompareView.
- **Controls → action:** New → Modal (name, role, description, personality; "Adult (18+)" confirmation required) → C-CHAR POST → S07 · card → S07 · Compare → CompareView of canonical refs.
- **States:** E: "No characters yet. Add one or import from the Story Bible."
- **Events:** `character_created` (S).

### S07 Character reference manager
- **Route:** `/studio/p/{p}/characters/{c}`. **Perm:** 14; approve G2: 16.
- **Purpose:** identity profile, references, variations, voice, continuity and versions (J-32, STU-007, brief 4).
- **Layout:** header: name, ID (`mono-md`), role, GateChip G2, "Canonical v3 · locked" Badge, actions (Generate references, Approve, Lock canonical, Restore version). Tabs: **Identity** (appearance: face, hair, eyes, build, distinctive marks; personality; history; adult age range; clothing presets with images; accessories) · **References** (ReferenceGallery: front, 3/4, profile, expressions, outfits; source tag Generated/Uploaded + rights record; set canonical; reject) · **Variations** (generated angles/expressions/lighting with similarity vs canonical where a similarity model is configured, else "Not measured"; never "identical": brief 12.4) · **Voice** (per language: library voice + licence, or cloned voice + consent record ID and scope; Audition; pronunciation notes) · **Scenes** (appearances with thumbnails and continuity state per scene) · **Versions** (approved designs, DiffView, restore).
- **Controls → action:** edit → C-CHAR PATCH · Generate references → ModelPicker (`character.*`/`image.*`) + CostEstimate → C-AI-JOB → candidates → Select into references → C-CHAR-REF PATCH · upload reference (rights source required) → C-CHAR-REF POST · Approve G2 → C-APPROVAL (needs references selected + voice licence/consent ID per BR G2 evidence) · Lock canonical → C-CHAR lock · Restore → C-CHAR restore · Audition → C-AI-JOB `tts` (cheap) · assign voice → C-VOICES.
- **States:** real person named in prompt → blocked "Prompts can't name real people without a likeness release." (BR-1331) · voice consent missing for a language → Approve disabled "Russian voice needs a licensed voice or a consent record covering Russian." (BR-1109) · edit after approval → confirm "Scenes with Lena (12) will be marked stale." (BR-1003).
- **Events:** `studio_job_submitted` (S), `gate_decision` (S) `{gate: G2}`.

### S08 Location library
- **Route:** `/studio/p/{p}/locations`. **Perm:** 14.
- **Purpose:** reusable locations with references (STU-008).
- **Layout:** grid (reference image, name, "Used in 9 scenes") → DetailDrawer: references (upload/generate), description, time-of-day variants, lighting notes, continuity notes.
- **Controls → action:** New/edit → C-LOC · generate reference → C-ESTIMATE → C-AI-JOB `image.*` · upload → rights source required.
- **States:** E: "No locations yet."

### S09 Scene editor
- **Route:** `/studio/p/{p}/episodes/{e}/scenes/{s}` (list at `/scenes`). **Perm:** 14; generate 15; approve G4 16.
- **Purpose:** every brief 12.5 field per scene; generate, compare, approve, regenerate only this scene (STU-009, BR-1007).

```
+----------+------------------------------------------------------------------------------------------------------+
| STUDIO   | Contract Bride > Ep 12 > Scene 4 "The ring"      Budget [####---] 182.40 / 400 USD   Jobs (2)  (?) (Av)|
| sidebar  | Script G1 > Breakdown > Storyboard > Shots > [Generate G4] > Voice > Audio > Dub G7 > ... > Publish G8  |
|          +--------------+-----------------------------------------+---------------------------------------------+
|          | SCENES       | PREVIEW          v1   v2  [v3] Compare  | [Details]  Prompt   Generation   Review     |
|          | 1 Rooftop  OK|  +-------------+                        | Scene ID    sc_12_04                         |
|          | 2 Office   OK|  |             |                        | Location    [Penthouse, night        v]     |
|          | 3 Car   STALE|  |  9:16 take  |                        | Characters  [Lena . gala] [Arman . suit] [+]|
|          |>4 Ring    RUN|  |  360 x 640  |                        | Duration    [14] s   (script estimate 13 s)  |
|          | 5 Stairs    -|  |             |                        | Dialogue    from script v5 (read-only) Edit >|
|          | 6 Kiss      -|  +-------------+                        | Framing     [Medium close-up         v]     |
|          |              |  (play)(loop)   00:04.12 / 00:14.00     | Movement    [Slow push-in            v]     |
|          | + Add scene  |  Shots [4.1 OK] [4.2 RUN 60%] [4.3 --]  | Lighting    [Warm practicals, low key   ]   |
|          |              |                                         | Continuity  Lena: scar on left hand (Ep 3)  |
|          |              |  RUNNING . attempt 1 of 2 . 03:12       | Audio       [Rain on glass, no music    ]   |
|          |              |  Model: (router, Quality preset)        | Est. 3.20 USD . reserve 3.84 . ep left 41.00|
|          |              |  [Cancel]                               | [ Regenerate scene ]                        |
|          |              |                                         | G4  [ Approve scene ]  [ Reject with notes ]|
+----------+--------------+-----------------------------------------+---------------------------------------------+
```
- **Layout:** lg: scene list (240, status pills, thumbnails) | preview player (9:16 at 360 wide, version switcher, Compare) + shot strip + job status | inspector (420) Tabs: **Details** (scene ID, location, characters with outfit preset, duration target, dialogue (read-only link to S04), framing, movement, lighting, visual style override, audio requirements, continuity constraints (Bible rules + scene-specific)) · **Prompt** (PromptEditor, template version, variables; full page = S12) · **Generation** (ModelPicker with router recommendation and exclusion reasons, CostEstimate, budget impact, attempt history) · **Review** (safety check result BR-1333, QC flags, Approve G4 / Reject). md (840-1199): inspector becomes a drawer; scene list collapses to a Select.
- **Components:** Stepper `pipeline`, Timeline `mini`, VerticalVideoPlayer (preview, admin/studio preview token), CompareView, PromptEditor, ModelPicker, CostEstimate, JobStatus, GateChip, BudgetMeter, FormField/Select/Input, Banner.
- **Controls → action:** field edits → C-SCENES PATCH (autosave) · Generate/Regenerate scene → C-ESTIMATE → (≤ threshold) C-SCENES generate → AI jobs per shot; (> USD 5 or over episode budget) "Request approval" → C-APPROVAL budget request (BR-1204) · Cancel → C-AI-JOB cancel · version switch / Compare → C-SCENES versions select · Approve → C-APPROVAL G4 · Reject → notes, scene back to draft · "Edit prompt" → S12 drawer · "Open in timeline" → S19.
- **States:** STALE Banner "Lena's character changed (v4). Regenerate, or keep the current take (needs re-approval)." · G2 not approved for a character → Generate disabled "Approve Lena (G2) first" · FAILED transient exhausted → FAILED_NEEDS_REVIEW + "Retry (costs ~3.20 USD)" (≤ 5 manual retries/scene/day, BR-1228) · CONTENT_REJECTED → "Shot 4.2 failed: the model rejected the prompt (content policy). Edit the prompt or choose another model." (BRAND copy) · UNKNOWN_NEEDS_RECONCILE → "Waiting for the provider's status. We won't resubmit automatically." · budget exhausted (BR-1205) → Generate disabled + "Request budget".
- **A11y:** inspector fields are standard forms; player has keyboard controls; status changes announced.
- **Events:** `studio_job_submitted` (S) `{task_type: video.*, est_usd}`, `gate_decision` (S) `{gate: G4}`.

### S10 Storyboard
- **Route:** `/studio/p/{p}/episodes/{e}/storyboard`. **Perm:** 14, 15.
- **Purpose:** frames per scene before expensive video (STU-010; G3 optional per project).
- **Layout:** rows per scene → frame cards (image, shot no., framing/movement caption, notes) → per-scene "Approve storyboard" (when G3 enabled).
- **Controls → action:** Generate (scene/all) → C-ESTIMATE → C-AI-JOB `image.storyboard` (C-STORYBOARD) · replace frame (upload/regenerate) · reorder (Move up/down) · Approve G3 → C-APPROVAL.
- **States:** E: "No frames yet. Generate a storyboard from the approved script." (requires G1).

### S11 Shot list
- **Route:** `/studio/p/{p}/episodes/{e}/shots`. **Perm:** 14.
- **Purpose:** every shot with its model, prompt status and estimate.
- **Layout:** DataTable (shot, scene, duration, framing, movement, characters, location, model, prompt status Draft/Ready, estimate, JobStatus) with bulk bar.
- **Controls → action:** bulk "Generate prompts" → C-AI-JOB `script.shot_prompts` · bulk "Assign model" → C-SHOTS PATCH · bulk "Estimate" → C-ESTIMATE (sum) · bulk "Generate (n)" → C-SCENES generate (≤ 50 per action, BR-1232; more → "Needs a super admin") · row → S12.
- **States:** standard.

### S12 Prompt editor
- **Route:** `/studio/p/{p}/episodes/{e}/shots/{sh}/prompt` (also a drawer in S09). **Perm:** 14; templates read 35.
- **Purpose:** precise, safe prompts with variables and references (STU-010, AIE-012).
- **Layout:** PromptEditor (template + version, variables `{{character.lena.appearance}}` resolved from the Bible, negative prompt if the model supports it) | resolved preview | attached references (character canonical refs, location refs; per-model limits) | capability check vs selected model (9:16, duration, references, audio) | safety pre-check result | prompt history (versions with their outputs) | CostEstimate + "Generate this shot".
- **Controls → action:** Save → C-SHOTS prompt PUT (new prompt version) · template change → C-PROMPTS (read) · Generate → C-ESTIMATE → C-AI-JOB `video.*`.
- **States:** safety block (real person without release, protected franchise, minors: BR-1330..1332) → blocking error, no override for BR-1332 · capability mismatch → "This model can't do 14 s; max 10 s. Split the shot or pick another model."
- **Events:** `prompt_safety_block {rule}`.

### S13 Video generation
- **Route:** `/studio/p/{p}/episodes/{e}/generate`. **Perm:** 15.
- **Purpose:** batch generation with estimates, status and take selection (STU-011).
- **Layout:** summary bar ("18 shots ready · est. 41.20 USD · budget left 217.60 · needs approval: no") → pending table with per-row ModelPicker + estimate → primary "Generate 18 shots" → running jobs (JobStatus, attempt, provider, elapsed, Cancel) → outputs gallery with CompareView + "Use this take".
- **Controls → action:** Generate → C-ESTIMATE → C-AI-JOB batch (or approval request) · Cancel → C-AI-JOB cancel · Use take → C-SCENES versions select.
- **States:** model excluded with reason ("Unavailable: provider circuit open", BR-1230) · UNKNOWN_NEEDS_RECONCILE as S09 · E: "Nothing to generate. Prepare shots in the Shot list."
- **Events:** `studio_job_submitted` (S).

### S14 Voice casting
- **Route:** `/studio/p/{p}/voices`. **Perm:** 14.
- **Purpose:** one distinct, licensed voice per character per language (brief 13.2, STU-012, BR-1335, BR-1109).
- **Layout:** matrix characters × languages (cell: voice name, licence/consent Badge, G2 state per language, Audition) → voice library browser (filters: language, age range, timbre descriptors, licence type) → consent records panel (identity, scope projects/languages, term, revocation contact; read-only; created by super admin/legal).
- **Controls → action:** assign → C-VOICES PUT · Audition → C-AI-JOB `tts` sample · "Request voice clone" → requires an existing consent record ID with matching scope, else creates a request for a super admin.
- **States:** consent revoked → cells flagged "Consent revoked: no new generations" (BR-1335) · duplicate voice across two characters → warning "Two characters share this voice" (brief 13.2: no generic single voice).

### S15 Audio studio
- **Route:** `/studio/p/{p}/episodes/{e}/audio`. **Perm:** 14, 15.
- **Purpose:** dialogue, music, SFX, ambience as independent stems; normalized mix (STU-012, BR-1014, J-35).
- **Layout:** preview player + Timeline `review` | stems list with WaveformTrack (gain, mute, solo) | dialogue line list (speaker, text, emotion tag, TTS status, duration vs slot; > 115 % flagged) | music/SFX library picker (licensed only, licence shown) | loudness report (integrated LUFS, true peak vs −16 LUFS ±1, ≤ −1 dBTP).
- **Controls → action:** line "Generate"/"Regenerate" → C-AI-JOB `tts` · auto-retime → C-AUDIO PATCH · stem levels → C-AUDIO PATCH · "Mix and normalize" → C-AUDIO mix (render job, S20).
- **States:** loudness out of range → warning + "Normalize" · unlicensed track → cannot be added.

### S16 Dubbing (localization)
- **Route:** `/studio/p/{p}/episodes/{e}/dubbing` (reviewers also via `/studio/review`). **Perm:** 14, 15; approve G7: 17.
- **Purpose:** one visual production → many language versions, reviewed by humans (brief 13, BR-1100..1110, J-36).
- **Layout:** language versions DataTable (language endonym, audio state, subtitle state (BR-1100), QC blocking issues, lip sync Yes/No/N.A., reviewer, auto-publish policy flag) + "Add languages". Row → review mode: player with track + line table (speaker, source text, translation (editable), back-translation similarity (warning only), duration vs slot, assigned voice, glossary deviations (blocking)) + QC failure list with jump-to-timestamp + label preview ("AI voice", "AI-assisted translation", BR-1107).
- **Controls → action:** Add languages → LanguagePicker `admin-multi` → C-ESTIMATE (translate + TTS + subtitles per language) → C-LANGVER POST (pipeline job) · line edit → C-LANGVER line PATCH (new version, BR-1108) · Request changes → C-APPROVAL decide `changes` · Approve (G7) → C-APPROVAL (only localization_reviewer / super admin, or owner when `allow_self_approval`) · after approval: "Approved, waiting for publication" (publishing happens in A34).
- **States:** QC_FAILED → blocking list; original language not yet PUBLISHED → note (BR-1104); voice consent scope missing → blocked (BR-1109).
- **Events:** `gate_decision` (S) `{gate: G7, lang}`, `studio_job_submitted` (S).

### S17 Lip synchronization
- **Route:** `/studio/p/{p}/episodes/{e}/lipsync`. **Perm:** 15.
- **Purpose:** optional per scene × language when a capable model exists (J-37, brief 11.4).
- **Layout:** grid languages × scenes (state, estimate) → "Run selected" → before/after CompareView.
- **Controls → action:** Run → C-ESTIMATE → C-AI-JOB `lip_sync` (only models declaring the capability) · "Approve without lip sync" → language version flagged "no lip sync".
- **States:** no capable model → EmptyState "No lip-sync model is configured. Dubbed versions can still be approved without lip sync."

### S18 Subtitle editor
- **Route:** `/studio/p/{p}/episodes/{e}/subtitles/{lang}`. **Perm:** 14.
- **Purpose:** accurate, readable, synced subtitles per language (STU-015, BR-1106, BR-1110).
- **Layout:** player + waveform + SubtitleCueList (index, start, end with ±frame buttons, speaker, text with `dir="auto"`, CPS meter) + tools (Auto-sync to dialogue, Split, Merge, Shift all, Find/replace) + QC panel (overlaps, ±200 ms drift, missing cue for a line, reading speed > 20 cps or > 10 for zh/ja/ko) + RTL preview for Arabic.
- **Controls → action:** edits → local; "Save version" → C-SUBS PUT (new version; approval binds the hash) · Auto-sync → C-AI-JOB `stt` (forced alignment against the dubbed audio).
- **States:** blocking QC issues listed; save allowed, approval (G7) not.

### S19 Editing timeline
- **Route:** `/studio/p/{p}/episodes/{e}/timeline`. **Perm:** 14.
- **Purpose:** assemble scenes, intro/outro, transitions (STU-016; P1 = fixed-order assembly, P2 = full edit).
- **Layout:** preview player (9:16) top-centre, inspector end, Timeline `edit` bottom (video, dialogue, music, SFX, subtitle, marker tracks). P1 shows the same layout with trim/move disabled and "Assembly follows script order" note.
- **Controls → action:** clip ops (trim, move, split, ripple delete via mouse or keyboard/numeric fields) → local EDL → "Save" → C-TIMELINE PUT (versioned) · "Render preview" (low-res) / "Render final" → C-RENDER → S20.
- **States:** stale clip (scene regenerated) → hatch + "Stale"; missing scene → gap marker (blocking for QC).
- **A11y:** Timeline keyboard model (COMPONENTS 3.6); single-key shortcuts can be disabled.

### S20 Rendering queue
- **Route:** `/studio/queue` (Tabs: Renders `/studio/renders` · AI jobs). **Perm:** 34 (own).
- **Purpose:** FFmpeg assembly/packaging jobs with progress and logs (STU-017).
- **Layout:** DataTable (job ID mono, project/episode, kind Preview/Final/HLS package/Thumbnails, JobStatus with %, started, worker, actions) + logs drawer (tail, `mono-md`).
- **Controls → action:** Cancel → C-RENDER cancel · Retry (failed) → C-RENDER retry · Download preview → signed URL · "Open QC" → S21.
- **States:** E: "No renders yet." · failed → error summary + logs link.

### S21 Quality review
- **Route:** `/studio/p/{p}/episodes/{e}/qc`. **Perm:** 14.
- **Purpose:** automated QC (G5) plus human checks before submission (brief 14, BR-1010).
- **Layout:** QC report table (check, result Pass/Fail/Warn with icon, measured vs threshold, timestamps) + player with Timeline `review` markers + human checklist (story continuity, character consistency per scene (similarity where measured), flash check ≤ 3/s, subtitle readability) + GateChip G5.
- **Controls → action:** "Re-run QC" → C-QC run · issue "Jump" → player seek · "Fix" → owning stage (S09/S15/S18/S19) · checklist ticks → saved with reviewer and time.
- **States:** G5 failed: "2 blocking issues" (submission disabled) · stale report (inputs changed) → "Re-run QC".

### S22 Production costs
- **Route:** `/studio/costs`, `/studio/p/{p}/costs`. **Perm:** 33 (R own).
- **Purpose:** estimate vs actual, per job/scene/episode/language/project (STU-018, BR-1207, BR-1208).
- **Layout:** StatCards (Spent this month · Reserved · Remaining · Cost per finished minute) → Chart `area` cumulative spend vs budget → DataTable grouped by project/episode/language/provider/model/task with estimate vs actual and variance → "Export CSV".
- **Controls → action:** filters → C-COSTS · export → C-EXPORT-JOB (own scope) · "Request budget increase" → C-APPROVAL (super admin).
- **States:** E: "No costs yet." · test spend shown separately (BR-808).

### S23 Publishing
- **Route:** `/studio/p/{p}/episodes/{e}/publish`. **Perm:** 18.
- **Purpose:** prove readiness and submit for publication (G6, G8; BR-1001, BR-1015).
- **Layout:** gate checklist G1-G8 (GateChip + link to evidence) → Rights checklist G6 (BR-1015 a-f: rights records, music licences, voice consents, likeness releases, model commercial-use + terms checked ≤ 180 days, AI disclosure flags; each with evidence link) → metadata check (localized titles/synopses, poster, thumbnails, rating) → access preview (read-only from A05: "Free" / "Locked 50 coins") → language versions to include → "Submit for publication" → status timeline (Submitted → In review → Scheduled/Published, or Changes requested / SCHEDULE_FAILED).
- **Controls → action:** checklist items → C-RIGHTS PUT · "Submit rights checklist" → C-RIGHTS submit (super admin verifies in A34) · Submit → C-SUBMIT (creates G8 request).
- **States:** incomplete → Submit disabled with the missing items listed (BR-1001).
- **Events:** `publish_submitted` (S).

### S24 Generation history
- **Route:** `/studio/history`, `/studio/p/{p}/history`. **Perm:** 14 (own).
- **Purpose:** every AI job with inputs, outputs, cost and outcome (STU-020, BR-1334).
- **Layout:** DataTable (time, project, episode/scene/shot, task type, provider, model + version, attempt, JobStatus, duration, estimated vs actual cost, user) → DetailDrawer: inputs (prompt, references, seed if any, template version), outputs (asset previews), cost lines per attempt, error class, idempotency key, lineage links.
- **Controls → action:** filters → C-AI-JOB list · export (CSV/JSON) → C-EXPORT-JOB · "Rate output 1-5" → model quality rating (feeds BR-1240 `quality`) · "Reuse prompt" → S12 with this prompt.
- **States:** E: "No generations yet."
