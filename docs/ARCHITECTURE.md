# DASTOVIA architecture

Status: design baseline, 2026-12-16, amended on 2026-12-17 for founder brief 6 (rewarded unlocks, films, plans, owner, payment providers, settlements) and after an independent review of money, security and plan on the same day (section 27). Owner: Chief Software Architect. Engineers build from this file and [DATABASE.md](DATABASE.md) in parallel, so names and signatures here are binding. Change them here first. The product is DASTOVIA (D-016); code identifiers are neutral (`@platform/*`, `app_*`, `App*`, D-019).

Authorities, not repeated here: scope in [PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md), rules (`BR-*`) in [BUSINESS_RULES.md](BUSINESS_RULES.md), user rules (`UR-*`) in [design/USER_FLOWS.md](design/USER_FLOWS.md), settled decisions (`D-*`) in [DECISIONS.md](DECISIONS.md), API contract in [`packages/contracts`](../packages/contracts/README.md), tables in `apps/backend/prisma/schema.prisma` and `prisma/sql/*.sql`, build order in [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md). Permissions, settings, error codes and events live in `permissions.ts`, `settings.ts`, `errors.ts` and `events.ts` of the contracts package.

**Verified** means it was run on 2026-12-16 against PostgreSQL 17 on the dev server. **UNVERIFIED** means no source was checked. Other third-party facts link to their source or to the research file that cites it.

Contents: [1 Context](#1-context-and-containers) · [2 Process roles](#2-process-roles) · [3 Modules](#3-backend-modules) · [4 Kernel](#4-shared-kernel) · [5 Module services](#5-module-service-interfaces) · [6 Events](#6-domain-events) · [7 Request lifecycle](#7-request-lifecycle) · [8 Access](#8-access-resolver) · [9 Wallet](#9-wallet) · [10 Playback](#10-playback-and-tokens) · [11 Billing and webhooks](#11-billing-entitlements-and-webhooks) · [12 AI gateway](#12-ai-gateway) · [13 Production pipeline](#13-production-pipeline-and-gates) · [14 Characters](#14-character-identity) · [15 Quality](#15-quality-director-and-model-evaluation) · [16 Localization](#16-localization) · [17 Media](#17-media-pipeline) · [18 Growth](#18-seo-branding-and-marketing) · [19 Jobs](#19-jobs) · [20 Security](#20-security-model) · [21 Observability](#21-observability) · [22 Environments](#22-environments-and-configuration) · [23 Clients](#23-clients) · [24 Testing](#24-testing-seams) · [25 Not built yet](#25-deliberately-not-built-yet) · [26 Wave 0 corrections](#26-corrections-wave-0-made) · [27 Review log](#27-review-log)

## 1. Context and containers

```mermaid
flowchart LR
  viewer([Viewer or guest]) --> P
  creator([Creator, reviewer]) --> P
  staff([Owner and staff]) --> P
  P[DASTOVIA platform]
  P <--> stores[Apple App Store, Google Play]
  P <--> psp[Payment gateways of banks, Stripe]
  P <--> ads[AdMob, Google Ad Manager, other ad networks]
  P <-- files --- bank[Settlement reports, bank statements]
  P <--> ai[AI providers and local engines]
  P <--> social[Instagram, YouTube, TikTok]
  P --> mail[SMTP, FCM, APNs]
  P --> search[Search engines]
```

```mermaid
flowchart TB
  subgraph clients[Clients]
    web[Next.js 16 app: viewer, /studio, /admin]
    app[Flutter app: Android, iOS]
  end
  subgraph edge[Edge]
    cdn[Cloudflare: DNS, proxy, CDN]
    gate[Media gate: checks the playback token]
  end
  subgraph be[One NestJS codebase, four process roles]
    api[api]
    sch[scheduler: cron and core jobs]
    wm[worker-media: FFmpeg]
    wa[worker-ai: gateway and pipeline]
  end
  pg[(PostgreSQL 17: data and pg-boss queues)]
  obj[(Object storage: local disk or R2)]
  local[Local engines: ComfyUI, character-engine]
  web --> cdn
  app --> cdn
  cdn --> api
  cdn --> gate --> obj
  api --> pg
  sch --> pg
  wm --> pg
  wa --> pg
  wm --> obj
  wa --> obj
  wa --> ext[AI provider APIs]
  wa --> local
```

Development runs the same processes on one machine: embedded PostgreSQL on port 54329, disk storage, and the `api` process serving media through the same token check as the edge gate. Production hosting (Hetzner, Neon, R2) is a proposal in [RESEARCH_REPORT §7](RESEARCH_REPORT.md); nothing is bought without the founder's approval.

## 2. Process roles

`PROCESS_ROLE` selects what one build does. All roles load the same modules; only the role decides whether HTTP controllers are bound, which queues are consumed and whether cron runs.

| Role | HTTP | Consumes | Cron | Prisma pool | pg-boss pool | `statement_timeout` |
|---|---|---|---|---|---|---|
| `api` | all routes | nothing | no | 15 | 2 | 5 s |
| `scheduler` | health only | core queues | yes | 10 | 5 | 60 s |
| `worker-media` | health only | `media.*` | no | 5 | 3 | 60 s |
| `worker-ai` | health only | `ai.*`, `studio.*`, `localization.*` | no | 8 | 4 | 60 s |
| `all` | all routes | everything | yes | 10 | 4 | 60 s |

`all` is for development only; configuration validation refuses it in production.

**Why AI overload cannot stop playback.** Playback needs `api`, PostgreSQL and the media gate. It never waits for a job. `worker-ai` and `worker-media` have their own OS processes, CPU and memory limits, and capped connection pools; production also gives them their own database role with a `CONNECTION LIMIT`. Queue depth changes nothing in `api`, which only inserts job rows. The kill switch `ai_generation` stops new provider calls. Proof required before launch: playback-token p95 (NFR-PERF-05) with 1,000 queued AI jobs equals the idle value within 10 %.

Two or more `scheduler` processes are safe: pg-boss elects one for cron, and every consumer is idempotent.

## 3. Backend modules

### 3.1 Layout

```
apps/backend/src/
  main.ts, app.module.ts         orchestrator only
  http-app.ts                    Express settings, shared by main.ts and the tests
  config/ prisma/ common/        environment, process role, database client, errors
  cli/                           jobs-ensure, grant-owner
  kernel/                        shared kernel, one folder per service (section 4), also health checks
  modules/<name>/
    <name>.module.ts             exports only the services listed in section 5
    <name>.service.ts …          domain logic, no HTTP types
    <name>.controller.ts         binds contract routes, no logic
    jobs/ events/ adapters/      handlers and provider adapters
    *.spec.ts                    unit and integration tests
```

### 3.2 Rules

1. A module imports only modules with a **lower layer number**. That makes cycles impossible. The numbers are in `apps/backend/module-layers.json`; a lint rule on import paths and a start-up test enforce them.
2. Each table has **one writer**, its owner. Other modules call the owner's service, also for reading. Every module from layer 2 up may import `analytics`. Read-only exceptions: `analytics`, `finance` and `admin` may read any table; `access` reads `promotions`, `promotion_targets`, `rewarded_unlocks` and `plan_content_items`.
3. When a lower module needs a higher one, it declares a registry or port and the higher module registers itself at start (section 4.10).
4. Services take `tx: Tx` when they must join the caller's transaction. Nothing calls the network inside a transaction. This holds for approvals too: an executor that needs a bank writes its own row and queues a job, and the job calls the bank (BR-726).
5. Reactions in another module go through domain events (section 6), never through a direct call upward.

### 3.3 Module map

| L | Module | Responsibility | May import | Binds contract routes of | Owns tables |
|---|---|---|---|---|---|
| 0 | `kernel` | Section 4 | - | - | `audit_logs` `platform_settings` `feature_flags` `security_events` `dead_letter_jobs` `metric_samples` `email_outbox` `dev_mailbox` `integration_credentials` `staff_operations` |
| 1 | `approvals` | Four-eyes requests and their execution | kernel | admin (approvals) | `approvals` |
| 1 | `auth` | Accounts, sessions, guests, MFA, OAuth, devices, roles | kernel | auth, users (sessions, password, email change, linked accounts) | `users` `oauth_accounts` `roles` `permissions` `role_permissions` `user_role_assignments` `devices` `device_account_links` `sessions` `refresh_tokens` `guest_sessions` `email_tokens` `mfa_recovery_codes` |
| 1 | `webhooks` | Raw intake, deduplication, dispatch | kernel | webhooks | `webhook_events` `webhook_event_states` |
| 1 | `analytics` | Event ingestion, rollups, dashboards | kernel | analytics | `analytics_events` `analytics_daily_metrics` `series_stats_daily` `episode_stats_daily` |
| 2 | `users` | Profile, preferences, consent, legal, export, deletion | auth | users (rest), admin (data requests, legal documents, testers) | `profiles` `consent_records` `legal_documents` `legal_acceptances` `data_requests` `tester_allowlist` |
| 2 | `media` | Uploads, scanning, encodes, tracks, render jobs, technical QC | webhooks | media (except asset rights) | `media_assets` `episode_assets` `video_assets` `video_renditions` `audio_tracks` `subtitle_tracks` `render_jobs` `qc_reports` `upload_scans` |
| 3 | `catalog` | Series and films, seasons, episodes, taxonomy, bundles, publication state, search | media | admin (series, episodes, genres, collections, bundles, home rails) | `languages` `genres` `genre_translations` `series_genres` `collections` `collection_translations` `collection_items` `series` `series_translations` `series_country_ratings` `seasons` `episodes` `episode_translations` `content_bundles` `content_bundle_translations` `content_bundle_items` |
| 3 | `security` | Risk scoring, security center, scan release, webhook and dead-letter replay, system health | auth, media, webhooks | security | `risk_flags` |
| 3 | `rights` | Rights records, voice consents, likeness releases | media | moderation (rights records), media (asset rights) | `copyright_records` `voice_consents` `likeness_releases` |
| 3 | `ai` | AI gateway (section 12) | media, approvals, webhooks | ai | `ai_providers` `provider_credentials` `ai_models` `ai_model_prices` `ai_model_circuits` `ai_configurations` `ai_configuration_fallbacks` `prompt_templates` `prompt_template_versions` `ai_budgets` `ai_budget_reservations` `generation_jobs` `generation_attempts` `generation_cost_lines` `generation_results` `ai_safety_terms` |
| 4 | `access` | Access resolver, unlock rows, grants, entitlement state | auth, users, catalog, approvals | playback (`getEpisodeAccess`), admin (series and episode access fields, grants) | `episode_unlocks` `guest_grants` `access_grants` `entitlements` `entitlement_events` |
| 4 | `engagement` | Likes, favorites, follows, comments, shares | auth, users, catalog | engagement | `favorites` `likes` `follows` `comments` |
| 4 | `studio-core` | Projects, members, stage engine, gates, rights checklist, comments | users, catalog, rights, media, ai | studio (projects, gates, comments), admin (rights checklist) | `production_projects` `project_members` `production_stage_runs` `gate_approvals` `rights_checklists` `studio_comments` |
| 4 | `seo` | Page metadata, index gate, redirects, editorial pages | catalog, ai | seo | `seo_pages` `slug_redirects` `editorial_pages` `editorial_page_translations` `search_performance_daily` |
| 5 | `wallet` | Coins: lots, ledger, unlock purchase, debt | users, access, catalog, approvals | wallet (balance, ledger, unlocked lists), finance (wallet overrides) | `coin_wallets` `coin_lots` `coin_operations` `coin_transactions` `wallet_debt_ledger` |
| 5 | `characters` | Character Bible, identity lock, references, voices, checks | studio-core, ai, media, rights | characters | `characters` `character_relationships` `character_references` `character_provider_assets` `character_identity_versions` `character_outfits` `character_identity_checks` `voice_profiles` `character_voice_assignments` |
| 5 | `moderation` | Reports, cases, copyright, strikes, appeals, support tickets | auth, users, catalog, engagement, rights, security, media | moderation (rest), engagement (reports, tickets), admin (tickets) | `reports` `moderation_cases` `moderation_actions` `moderation_appeals` `copyright_notices` `copyright_strikes` `support_tickets` `support_ticket_messages` |
| 5 | `notifications` | Inbox, push, campaigns. Reacts to events; no module calls it | users, engagement, catalog, webhooks, approvals | notifications | `notifications` `notification_deliveries` `push_tokens` `notification_preferences` `notification_campaigns` |
| 6 | `playback` | Tokens, stream leases, progress with auto-unlock, history, the unlock endpoint | auth, users, access, wallet, catalog, media | playback (rest), wallet (`unlockEpisode`) | `playback_sessions` `watch_progress` `watch_history` |
| 6 | `rewards` | Daily bonus, tasks, referrals, promotions | wallet, access, users, catalog, security, approvals | wallet (rewards, tasks, promos, referrals), admin (promotions, codes, tasks, rewards, referrals) | `promotions` `promotion_targets` `promo_codes` `promo_redemptions` `promo_redemption_attempts` `referrals` `daily_check_ins` `tasks` `task_translations` `task_completions` `rewards` |
| 6 | `billing` | Products, plans, payment providers and routes, checkout, store purchases, renewals, subscriptions, refunds, disputes, fiscal receipts | wallet, access, users, catalog, security, webhooks, approvals, moderation (a refund may start from a support ticket) | monetization, finance (refunds, disputes), admin (products, plans, payment providers) | `subscription_plans` `subscription_plan_translations` `plan_content_items` `products` `product_store_skus` `price_points` `payment_providers` `payment_routes` `checkout_sessions` `payments` `payment_events` `saved_payment_methods` `refunds` `fiscal_receipts` `subscriptions` `fx_rates` |
| 6 | `quality` | Quality director, reviews, benchmarks, recommendations | studio-core, ai, media, characters | quality, ai (benchmarks) | `quality_reviews` `quality_review_scores` `benchmark_suites` `benchmark_prompts` `benchmark_runs` `benchmark_results` `model_recommendations` |
| 6 | `branding` | Brand kits and production brand assets | studio-core, ai, media, characters, rights | branding | `brand_kits` `brand_kit_versions` `brand_assets` |
| 7 | `discovery` | Feed, home, series page and episode list with lock state | users, access, engagement, catalog, playback, wallet | catalog, admin (ranking) | `ranking_configs` `feed_feedback` `user_genre_affinities` |
| 7 | `ads` | Ad providers, placements, ad sessions, verification, **rewarded unlocks, their limits and counter** | rewards, wallet, access, users, security, webhooks, catalog | wallet (rewarded ads), admin (ads, reward policies), finance (rewarded unlocks) | `ad_providers` `ad_placements` `ad_policy_rules` `ad_sessions` `rewarded_unlock_policies` `daily_reward_counters` `rewarded_unlocks` `advertising_events` `ad_revenue_daily` |
| 7 | `studio` | Story Bible, scripts, scenes, shots, assembly, publication | studio-core, characters, quality, ai, media, rights, catalog | studio (rest), admin (publishing queue, publish, schedule) | `story_bibles` `story_bible_versions` `episode_summaries` `locations` `location_references` `scripts` `script_versions` `scenes` `scene_characters` `scene_references` `dialogue_lines` `shots` `shot_references` `storyboards` `storyboard_frames` |
| 8 | `localization` | Translation, dubbing, subtitles, lip sync, language approval | studio, studio-core, characters, ai, media, catalog, approvals, rights | localization | `localization_jobs` `translations` `glossary_terms` `localization_auto_publish_policies` |
| 8 | `marketing` | Campaigns, posts, links, attribution, experiments | studio, studio-core, branding, characters, ai, media, catalog | marketing | `social_accounts` `marketing_campaigns` `marketing_automation_grants` `marketing_posts` `marketing_post_variants` `marketing_links` `attribution_touches` `attribution_conversions` `social_metrics_daily` `experiments` `experiment_variants` `experiment_results` |
| 8 | `finance` | Revenue reports, owner overview, imports, settlements, bank lines, cash flow, tax estimate, expenses, reconciliation | wallet, billing, ads, ai, approvals, media | finance (rest) | `expense_records` `reconciliation_runs` `reconciliation_items` `finance_imports` `provider_settlements` `provider_settlement_lines` `bank_statement_lines` `tax_rates` |
| 9 | `admin` | Composition: users, staff, roles, settings, flags, integrations, audit viewer, exports, report schedules, removal impact | any | admin (rest) | `staff_exports` `report_schedules` |

A route is bound exactly once, by the module that writes its data. Routes whose package is not planned before launch stand in `packages/contracts/src/route-plan.ts`; who builds one takes it off that list. The contract domain is an API grouping, not an owner: the brackets say which part of a shared domain each module binds.

Placements that are easy to get wrong:
- **Access configuration** (free count, tier, overrides, premium flag) is changed only through `access`, because grandfathering (BR-106) must happen in the same transaction. `CatalogService.updateSeries` and `updateEpisode` refuse those fields.
- **Films** are series rows with `content_type = FILM`, one season and one episode (BR-113). There is no film module and no second path through player, access or unlocks. Only texts and layout differ.
- **Rewarded unlocks** are written by `ads` and read by `access`. `episode_unlocks` holds permanent unlocks only. Nothing except `app_complete_rewarded_unlock()` may open access for an ad (section 9.4).
- **Entitlements** belong to `access`, not `billing`. `billing` translates provider states into entitlement transitions and calls `access`.
- **Publishing** always goes through `CatalogService.transitionEpisode`, which runs the registered publication checks and `QcService.publicationBlockers`. If one of the two required checks (`gates`, `production`) is not registered, it refuses.
- **`unlockEpisode`** is bound by `playback`, because its response carries a playback grant. `playback` calls `WalletService.unlockEpisode` and then issues the grant. `wallet` never knows about playback.
- **Scenes, shots and scripts** belong to `studio`, above `characters` and `quality`. Those two receive ids and facts as arguments and never look them up.
- **Project ownership** is needed by lower modules (`media`, `ai`, `catalog`, `rights`). They use the kernel port `PROJECT_SCOPE` (4.10), provided by `studio-core`.
- **Rights of a file** are written by `rights` and shown by `media`. `media` declares the port `AssetRightsPort`, and `rights` fills it.

## 4. Shared kernel

`KernelModule` is `@Global()`. Everything here is implemented in wave 0. Types named `Tx`, `Actor`, `RequestContext` are used throughout.

### 4.1 Actor and request context

```ts
// kernel/context/actor.ts
export type Actor = AnonymousActor | GuestActor | UserActor | SystemActor;
export interface AnonymousActor { readonly kind: 'anonymous' }
export interface GuestActor { readonly kind: 'guest'; readonly guestSessionId: string; readonly deviceId: string | null }
export interface UserActor {
  readonly kind: 'user';
  readonly userId: string;
  readonly sessionId: string;
  readonly deviceId: string | null;
  readonly status: UserStatus;
  readonly isTestAccount: boolean;
  readonly emailVerified: boolean;
  /** Last password, OAuth or MFA confirmation, from `sessions.authenticated_at`, not from the token. Used by `reauth` routes. */
  readonly authenticatedAt: Date;
  readonly isStaffSession: boolean;
  readonly mfaVerifiedAt: Date | null;
  readonly roles: readonly string[];
  /** Empty unless `isStaffSession`. Check with `permissionScope` / `hasPermission` from contracts. */
  readonly permissions: readonly PermissionKey[];
}
/** A job, cron run or webhook. `name` is the queue or source. */
export interface SystemActor { readonly kind: 'system'; readonly name: string }

// kernel/context/request-context.ts  (AsyncLocalStorage; jobs get one too)
export interface RequestContext {
  readonly requestId: string;
  readonly actor: Actor;
  readonly ip: string | null;
  readonly ipHash: string | null;
  readonly userAgent: string | null;
  /** ISO 3166-1 alpha-2 from the trusted edge header, null when unknown. */
  readonly countryCode: string | null;
  readonly platform: ClientPlatform;
  readonly appVersion: string | null;
  readonly installIdHash: string | null;
  readonly locale: string;
  /** Set by the idempotency interceptor. */
  readonly idempotency: IdempotencyContext | null;
}
export interface IdempotencyContext { readonly key: string; readonly requestHash: string }

@Injectable() export class ContextService {
  get(): RequestContext;                      // throws outside a request or job
  run<T>(ctx: RequestContext, fn: () => Promise<T>): Promise<T>;
}
export const CurrentActor: () => ParameterDecorator;   // Actor
export const CurrentUser: () => ParameterDecorator;    // UserActor, throws UNAUTHORIZED otherwise
export const Ctx: () => ParameterDecorator;            // RequestContext

/** Declared in the kernel, provided by AuthModule. */
export const ACTOR_RESOLVER = Symbol('ACTOR_RESOLVER');
export interface ActorResolver {
  /** `fresh` bypasses the 30 s session cache. Used for permission and `reauth` routes and the `money` class. */
  resolve(req: Request, opts: { fresh: boolean }): Promise<Actor>;
  /** Sessions that authentic cookies name, also ended ones. The CSRF token must belong to one of them. */
  cookieBindings(req: Request): Promise<string[]>;
}
```

`POST /auth/reauth` writes the time to the session row. The next request with the old access token already counts as confirmed, so a client needs no new token and no refresh after it.

### 4.2 Route binding and guards

Controllers do not repeat paths, guards or schemas. They bind a contract route:

```ts
// kernel/http/route.decorator.ts
export function Route(route: RouteDef): MethodDecorator;       // path, method, status, metadata
export const Input: () => ParameterDecorator;                  // validated RouteInput
export interface RouteInput<R extends RouteDef> {
  readonly params: RouteParams<R>;
  readonly query: RouteQuery<R>;
  readonly body: RouteBody<R>;
  readonly rawBody: Buffer | undefined;                        // only for rawBody routes
}
export function InternalRoute(): MethodDecorator;              // health checks and the media gate only

// example
@Controller()
export class LedgerController {
  constructor(private readonly wallet: WalletService) {}
  @Route(routes.wallet.listLedger)
  list(@Input() i: RouteInput<typeof routes.wallet.listLedger>, @CurrentUser() user: UserActor): Promise<LedgerPage> {
    return this.wallet.ledger(user.userId, i.query);
  }
}
```

Global guards run in this order for every route. A handler with neither `@Route` nor `@InternalRoute` is refused. A start-up test fails if a route is bound twice, or is bound although `route-plan.ts` lists it as not built. The client type leaves the routes of that list out, so calling one is a type error and not a 404 for a viewer.

| # | Guard | Checks | Fails with |
|---|---|---|---|
| 1 | `ActorGuard` | Resolves bearer token, cookies or guest token. A bad credential on a `public` route gives an anonymous actor | `TOKEN_EXPIRED`, `UNAUTHORIZED` |
| 2 | `RateLimitGuard` | One limit over all routes, then `RATE_LIMITS[route.rateLimit]` (20.2) | `RATE_LIMITED` |
| 3 | `CsrfGuard` | Unsafe method with cookie credentials: `Origin` in `CORS_ORIGINS`, and `X-CSRF-Token` equal to the `app_csrf` cookie and valid for this session. Skipped for bearer credentials and webhooks | `CSRF_INVALID` |
| 4 | `AccessPolicyGuard` | `route.auth`, account status (`allowRestricted`), staff session age, MFA, permission, `reauth` (`true`: at most `auth.reauth_max_age_min`, 5 min; `'report'`: `auth.reauth_report_max_age_min`, 30 min), `legalGate` | `UNAUTHORIZED`, `ACCOUNT_SUSPENDED`, `STAFF_SESSION_EXPIRED`, `MFA_ENROLLMENT_REQUIRED`, `FORBIDDEN`, `REAUTH_REQUIRED`, `LEGAL_ACCEPTANCE_REQUIRED` |

`legalGate` calls the port `LegalStatePort.hasPending(userId): Promise<boolean>`, provided by `users`. Sensitive permissions (`permissions.is_sensitive`) also need an MFA confirmation from the last 15 minutes.

The CSRF token is `nonce.HMAC-SHA256(key, sessionId + '.' + nonce)`, with a key derived from `JWT_ACCESS_SECRET` by HKDF. Binding it to the session stops cookie injection from a sibling domain.

Ownership of `ownable` permissions is checked in the service, which alone knows the resource:

```ts
export function requireScope(actor: UserActor, name: PermissionName, isOwner: boolean): void; // throws FORBIDDEN
```

### 4.3 Idempotency

`IdempotencyInterceptor` runs on `idempotent` routes. It requires a UUID in `Idempotency-Key` (`IDEMPOTENCY_KEY_REQUIRED`) and sets `ctx.idempotency` with `requestHash = sha256(route.id + canonicalJson(params, query, body))`. It stores nothing. **The service stores the key in the same transaction as the effect**, so a crash can never leave an effect without its key:

| Effect | Where the key is unique |
|---|---|
| Coin movement | `coin_operations (user_id, operation_type, idempotency_key)` |
| AI job | `generation_jobs.idempotency_key` = `{userId}:{key}:{index}`. The column is globally unique, so the user prefix is required |
| Render job | `render_jobs.idempotency_key` = `{kind}:{targetId}:{inputHash}` |
| Rewarded unlock | `rewarded_unlocks (user_id, idempotency_key)`; the completion itself is idempotent by row |
| Checkout | `checkout_sessions (user_id, idempotency_key)`. The merchant reference sent to the provider is unique, so a repeated request cannot make a second order |
| Stripe call | The same key goes to Stripe as its [idempotency key](https://docs.stripe.com/api/idempotent_requests) |
| Four-eyes request | Inside `approvals.payload`; the executor reuses it, so approving two copies of one request credits once |
| Staff action whose table has no key column: comp premium, access grant, refund, moved subscription, booked or reversed cost | `staff_operations (actor_id, route_id, idempotency_key)` through `StaffOperationsService.once(tx, effect)`. It keeps the answer 30 days |
| Provider event | `webhook_events (source, provider_key, provider_event_id)` |

`@Route(route, { keyStore })` must name one of these places for every idempotent route, or `'row-state'` when the locked row itself shows that the work is done. Without it the file does not load. Same key and same hash: the stored response. Same key and another hash: `IDEMPOTENCY_CONFLICT`.

### 4.4 Transactions

```ts
// prisma/prisma.service.ts (exists; extended)
export type Tx = Prisma.TransactionClient;
@Injectable() export class PrismaService extends PrismaClient {
  /** READ COMMITTED. Retries 40001 and 40P01 up to 3 times, so `fn` must touch only the database. */
  inTransaction<T>(fn: (tx: Tx) => Promise<T>, opts?: { timeoutMs?: number }): Promise<T>;
  /** Read replica when configured, otherwise the primary. Never used by access, wallet, auth or billing. */
  readonly replica: PrismaClient;
}
```

`inTransaction` buffers audit entries and inserts them right before commit (4.5). **Global lock order**, to prevent deadlocks: advisory locks (the staff operation key; `app_lock_four_eyes(staff, account)`; the reward counter) → business rows (approval, ad session, **payment before its refunds**, subscription, promotion, job) → `coin_wallets` → `coin_lots` → `ai_budgets` by `scope_key` → audit chain. The lock of the owner role is taken by the database at commit. Whoever grants, refunds or gives something by hand takes `app_lock_four_eyes` before it reads the sums of BR-853, otherwise two colleagues read the same sum.

### 4.5 Audit, security events, settings, flags

```ts
@Injectable() export class AuditService {
  /** Buffers the entry; `inTransaction` writes it as the last statement. Actor, IP and request come from the context. */
  record(tx: Tx, entry: AuditEntry): void;
  /** A refused sensitive action, in its own transaction. */
  recordDenied(entry: AuditEntry): Promise<void>;
}
export interface AuditEntry {
  action: string;                // '<domain>.<verb>', e.g. 'wallet.coins.grant'
  entityType: string; entityId: string | null;
  before?: Prisma.InputJsonObject; after?: Prisma.InputJsonObject;
  reasonCode?: AdminReasonCode; reasonText?: string; approvalId?: string; flagged?: boolean;
}
```

The audit trigger takes one global advisory lock until commit, to keep the hash chain linear. So the entry must come last, and **viewer actions are never written to `audit_logs`** (the coin ledger is their evidence). On an `audited` route, a success without an audit entry fails the test suite and raises an alert in production.

```ts
@Injectable() export class SecurityEventsService {
  record(e: { type: SecurityEventType; severity: SecuritySeverity; userId?: string; accountKeyHash?: string; signals?: Prisma.InputJsonObject }): void;
}
@Injectable() export class SettingsService {
  get<K extends SettingKey>(key: K): Promise<SettingValue<K>>;           // cached 30 s, contract default when no row
  getInTx<K extends SettingKey>(tx: Tx, key: K): Promise<SettingValue<K>>; // uncached
  set<K extends SettingKey>(tx: Tx, key: K, value: SettingValue<K>, reason: OverrideReason): Promise<void>; // validates, audits
  flag(key: FeatureFlagKey, subject?: { userId?: string; countryCode?: string | null }): Promise<boolean>;  // cached 10 s
  requireFlag(key: FeatureFlagKey): Promise<void>;                       // throws FEATURE_DISABLED
}
```

Settings marked `table` in the contract live in their own table and are served by the owning module, not by `SettingsService`.

### 4.6 Cache, rate limits, clock, crypto

```ts
export abstract class CacheService {                     // MemoryCache now, RedisCache later (CACHE_DRIVER)
  abstract get<T>(key: string): Promise<T | undefined>;
  abstract set<T>(key: string, value: T, ttlSeconds: number, tags?: readonly string[]): Promise<void>;
  abstract wrap<T>(key: string, ttlSeconds: number, load: () => Promise<T>, tags?: readonly string[]): Promise<T>; // single flight
  abstract delete(key: string): Promise<void>;
  abstract invalidateTag(tag: string): Promise<void>;
}
export abstract class RateLimitStore {
  abstract hit(key: string, limit: number, windowSeconds: number): Promise<{ allowed: boolean; remaining: number; retryAfterSeconds: number }>;
}
export abstract class Clock { abstract now(): Date }      // SystemClock; tests use FixedClock
@Injectable() export class CryptoService {
  seal(plaintext: string, aad: string): SealedSecret;     // AES-256-GCM, CREDENTIALS_MASTER_KEY
  open(secret: SealedSecret, aad: string): string;
  sha256Hex(value: string | Buffer): string;
  hashToken(token: string): string;                       // for opaque tokens stored hashed
  hashIp(ip: string): string;                             // HMAC with IP_HASH_SECRET
  randomToken(bytes?: number): string;                    // base64url, default 32 bytes
  safeEqual(a: string, b: string): boolean;
  newId(): string;                                        // UUIDv7
  derivedId(key: string): string;                         // UUIDv5 in our namespace: the same key gives the same id
}
export interface SealedSecret { ciphertext: Buffer; iv: Buffer; authTag: Buffer; keyVersion: number }
```

**Cache rule.** With the in-memory driver, `invalidateTag` reaches only its own process, so the TTL is the real staleness bound. Cached: settings 30 s, flags 10 s, catalog access fields 30 s (BR-107 allows 60 s), public catalog pages 60 s, session snapshots 30 s. Never cached: balances, unlocks, grants, entitlements, budgets, approvals, and permissions on staff routes. With N `api` processes an in-memory rate limit is up to N times looser. Limits that protect money or accounts (AUTH-002, BR-510, BR-221) are therefore counted in PostgreSQL by their module.

### 4.7 Jobs and outbox

```ts
@Injectable() export class JobsService {
  /** With `tx`, the job exists only if the transaction commits. Returns false for a duplicate. Throws when the queue does not exist. */
  enqueue<Q extends QueueName>(queue: Q, data: QueuePayloads[Q], opts?: EnqueueOptions): Promise<boolean>;
  enqueueMany<Q extends QueueName>(queue: Q, items: readonly { data: QueuePayloads[Q]; opts?: Omit<EnqueueOptions, 'tx'> }[], tx?: Tx): Promise<void>;
}
export interface EnqueueOptions {
  tx?: Tx;
  /** Becomes a deterministic UUIDv5 job id, so the same logical job is inserted once. */
  dedupeKey?: string;
  /** Our scale: 0 = most urgent, 9 = least. The service sends pg-boss `9 - priority`. */
  priority?: number;
  startAfter?: Date;
  /** For queues with a keyed policy: at most one waiting (`short`) or one running (`singleton`) job per key. */
  singletonKey?: string;
}
export function JobHandler(queue: QueueName): ClassDecorator;
export interface JobHandlerOf<Q extends QueueName> { handle(data: QueuePayloads[Q], job: JobContext): Promise<void> }
export interface JobContext { readonly jobId: string; readonly attempt: number; readonly signal: AbortSignal; readonly logger: Logger }
export class PermanentJobError extends Error { constructor(readonly code: string, message: string) }  // no retry, straight to dead letter

@Injectable() export class OutboxService {
  publish<E extends DomainEventName>(tx: Tx, name: E, payload: DomainEvents[E]): Promise<void>;
}
export function OnDomainEvent<E extends DomainEventName>(name: E, opts: { id: string }): MethodDecorator;
```

**The outbox is pg-boss itself.** `publish` inserts one `events.handle` job per registered subscriber in the caller's transaction, so each subscriber retries alone and no extra table is needed. `EventEmitter2` is not used across modules.

pg-boss 10.4.2 behaviour the wrapper must handle (**verified** by test or in its source):

| Behaviour | Consequence |
|---|---|
| `send()` works inside a Prisma transaction through `{ db: { executeSql: (t, v) => tx.$queryRawUnsafe(t, ...v) } }` and rolls back with it | This is the outbox |
| `insert()` (bulk) fails through Prisma: `json_to_recordset(text) does not exist` | `enqueueMany` loops over `send()` |
| `send()` to a missing queue returns `null` without an error | Queues are created by `npm run jobs:ensure` at deploy. `enqueue` throws on `null` unless a dedupe or singleton key explains it |
| A dead-lettered job gets a new id and loses its source queue | Every payload is wrapped as `{ v: 1, queue, jobId, requestId, data }` |
| `singletonKey` has no effect on a `standard` queue without `singletonSeconds` | Use `dedupeKey`, or a queue with the `short` or `singleton` policy |
| On expiry the job is retried while the old handler still runs | Handlers claim their row in the database, honour `signal`, and are idempotent |
| A worker handles one batch at a time | `concurrency: n` registers n workers with `batchSize: 1` |

### 4.8 Storage

```ts
export type StorageBucket = 'quarantine' | 'masters' | 'media' | 'public' | 'private';
export interface ObjectRef { bucket: StorageBucket; key: string }
export abstract class StorageService {                   // LocalStorage, R2Storage (STORAGE_DRIVER)
  abstract put(ref: ObjectRef, body: Readable | Buffer, opts: { contentType: string; sha256?: string; cacheControl?: string }): Promise<{ sizeBytes: number; sha256: string }>;
  abstract get(ref: ObjectRef, range?: { start: number; end?: number }): Promise<{ body: Readable; sizeBytes: number; contentType: string }>;
  abstract head(ref: ObjectRef): Promise<{ sizeBytes: number; contentType: string } | null>;
  abstract copy(from: ObjectRef, to: ObjectRef): Promise<void>;
  abstract delete(ref: ObjectRef): Promise<void>;
  /** Multipart upload. `transport` API: the parts come through our own route (local disk). SIGNED_URL: straight to R2. */
  abstract readonly uploadTransport: 'SIGNED_URL' | 'API';
  abstract startMultipart(ref: ObjectRef, contentType: string): Promise<{ multipartId: string }>;
  abstract presignPart(ref: ObjectRef, multipartId: string, partNumber: number, sizeBytes: number, ttlSeconds: number): Promise<{ url: string; headers: Record<string, string> }>;
  abstract writePart(ref: ObjectRef, multipartId: string, partNumber: number, body: Readable): Promise<{ etag: string }>;   // API transport only
  abstract listParts(ref: ObjectRef, multipartId: string): Promise<{ partNumber: number; etag: string; sizeBytes: number }[]>;
  abstract completeMultipart(ref: ObjectRef, multipartId: string, parts: readonly { partNumber: number; etag: string }[]): Promise<void>;
  abstract abortMultipart(ref: ObjectRef, multipartId: string): Promise<void>;
  abstract presignDownload(ref: ObjectRef, opts: { ttlSeconds: number; filename?: string }): Promise<string>;
}
```

Keys never contain user input. `masters` uses content-addressed keys (`{sha256[0:2]}/{sha256}`) that are never overwritten, because R2 has no object versioning ([source](https://developers.cloudflare.com/r2/api/s3/api/)). Only `public` is readable without a token.

### 4.9 Validation, HTTP, mail, metrics

- **Content hash.** `contentHash(value: Prisma.InputJsonValue): string` is SHA-256 over canonical JSON (sorted keys). Gates, idempotency and stage inputs all use it.
- **Validation.** `ZodValidationPipe` (exists) parses params, query and body with the route's schemas. An unrecognized key gives `UNKNOWN_FIELD` (400), anything else `VALIDATION_FAILED` (422).
- **Errors.** `new AppError(code: ErrorCode, details?: ErrorDetails<C>)`. Status and message come from `ERRORS`; free-form codes are not possible. `AllExceptionsFilter` also maps database errors (DATABASE.md §3.5).
- **SafeHttpClient.** The only way to call an address that did not come from our own configuration (section 20.3).

```ts
@Injectable() export class SafeHttpClient {
  request(url: string, opts: SafeRequestOptions): Promise<SafeResponse>;
  download(url: string, to: ObjectRef, opts: SafeRequestOptions & { maxBytes: number; contentTypes: readonly string[] }): Promise<{ sha256: string; sizeBytes: number; contentType: string }>;
}
export interface SafeRequestOptions { method?: string; headers?: Record<string, string>; body?: string | Buffer; allowedHosts: readonly string[]; timeoutMs: number; signal?: AbortSignal }
@Injectable() export class MailService {
  queue(tx: Tx, mail: { toUserId?: string; toEmail: string; template: MailTemplateKey; locale: string; params: Prisma.InputJsonObject }): Promise<void>; // email_outbox row + mail.send job
}
@Injectable() export class MetricsService {
  count(metric: MetricName, labels?: Record<string, string>, by?: number): void;
  observe(metric: MetricName, value: number, labels?: Record<string, string>): void;
}
```

**Integration credentials.** `IntegrationVault` in the kernel owns `integration_credentials`: one sealed row per field (`name`) of a payment provider, store, ad network or other service, found by `integration_key` (a key of `ADMIN_INTEGRATIONS`, or `gateway-{payment_providers.key}`), AAD `integration:{key}:{name}`. The admin integration routes write it (permission per key: `integrationPermission()` in the contracts), adapters read it, no route returns a value. The AI gateway keeps its own `provider_credentials`.

```ts
@Injectable() export class IntegrationVault {
  get(key: string): Promise<Readonly<Record<string, string>> | null>;                          // null = AWAITING_CONFIGURATION; cached 60 s
  set(tx: Tx, key: string, fields: Record<string, string>, reason: OverrideReason): Promise<void>; // new version, old one revoked, audited without values
  revoke(tx: Tx, key: string, reason: OverrideReason): Promise<void>;
}
```

The values in the environment (section 22.1) are only the fallback for a first start without a database row.

### 4.10 Registries: how a lower module reaches a higher one

The lower module declares the registry; higher modules call `register` in `onModuleInit`. Registries are plain in-memory lists and are sealed when the application has started.

| Registry (owner) | Contribution | Registered by |
|---|---|---|
| `ApprovalExecutors` (approvals) | `{ action: ApprovalAction; execute(tx: Tx, approval: ApprovedCommand): Promise<{ resultRef: string }> }` | wallet, access, billing, finance, admin (owner role, protections), localization, notifications |
| `GuestMergeContributors` (auth) | `{ key: string; preview(guestSessionId): Promise<number>; merge(tx: Tx, guestSessionId: string, userId: string): Promise<void> }` | users, access, engagement, playback, discovery |
| `UserDataContributors` (users) | `{ key: string; export(userId): AsyncIterable<ExportFile>; erase(tx: Tx, userId: string): Promise<void> }` | every module with personal data |
| `WebhookHandlers` (webhooks) | Section 11.3 | billing, ads, media, ai, notifications |
| `PublicationChecks` (catalog) | `{ key: string; check(tx: Tx, episodeId: string): Promise<PublicationBlocker[]> }` | studio-core (`gates`: G5 to G8), studio (`production`: G1 to G4 of the episode's own characters and scenes) |
| `ArtifactDependants` (studio-core) | `{ key: string; markStale(tx: Tx, changed: ArtifactRef): Promise<ArtifactRef[]> }` | studio, localization, branding, marketing |
| `AdOfferPolicy` (access) | `{ offer(viewer: ViewerContext, episode: EpisodeAccessFacts): Promise<RewardedAdOffer \| null> }`, where `RewardedAdOffer` is the `REWARDED_AD` member of the contract's `AccessOffer`. `null`: not offered here at all. `blockedBy`: offered, but the person's limit is used up | ads |
| `ApprovalInboxes` (approvals) | `{ count(actor: UserActor): Promise<number> }` per kind: decisions that live on other screens, for the badge | ai, studio-core, branding, marketing |
| `RetentionTasks` (kernel) | `(tx: Tx, batch: number) => Promise<number>` per table, run by `retention.purge` (DATABASE.md §5) | every module with rows that expire |
| `StageHandlers` (studio-core) | Section 13.2 | studio, characters, localization, quality, branding, marketing |
| `AiAdapters` (ai) | Section 12.2 | ai itself |

**Ports** are single providers behind a symbol, looked up at first use (`kernel/ports/ports.ts`, `PortsService.find` and `require`):

| Port | Answers | Provided by |
|---|---|---|
| `ACTOR_RESOLVER` | Who calls (4.1) | auth |
| `ACCOUNT_STATE` | Two-step sign-in, end of a suspension, date of a deletion, for refusals | auth |
| `REGISTRATION_POLICY` (auth) | Documents that a new account must accept | users |
| `LEGAL_STATE` | Legal versions that block money, rewards and unlocks (BR-1411) | users |
| `ANALYTICS_CONSENT` | May events of this person be stored | users |
| `USER_DIRECTORY` | Names for lists of lower modules | users |
| `ANALYTICS_TRACKER` | `track` for modules of layer 1 | analytics |
| `PROJECT_SCOPE` | `requireMember(actor, projectId, permission)`, `memberProjectIds(userId)` | studio-core |
| `ASSET_RIGHTS` (media) | Rights of a file | rights |

## 5. Module service interfaces

Only these classes are exported from their modules. Argument and result types not shown are DTOs of the owning module or types from `@platform/contracts`.

```ts
// L1 approvals ------------------------------------------------------------------------------------
/** Who may decide follows from the action: APPROVAL_PERMISSIONS in the contracts (BR-853). The request cannot choose it. */
export interface ApprovalRequest { action: ApprovalAction; payload: Prisma.InputJsonObject; targetUserId?: string; reason: OverrideReason }
export interface ApprovedCommand { id: string; action: ApprovalAction; payload: Prisma.JsonObject; requestedById: string; decidedById: string; isOwnerDecision: boolean }
export class ApprovalsService {
  request(tx: Tx, req: ApprovalRequest): Promise<{ approvalId: string; expiresAt: Date }>;   // SELF_TARGET_FORBIDDEN when the target is the requester
  /** An owner who asks is also the decider: creates and executes at once, `is_owner_decision = true` (BR-859). Never for the owner's own account. */
  requestOrDecide(tx: Tx, req: ApprovalRequest): Promise<{ status: 'PENDING' | 'EXECUTED'; approvalId: string; resultRef: string | null }>;
  /** Locks the row, checks the second person, runs the executor in the same transaction, audits. A refusal by a business rule ends as FAILED with the error code; after an unexpected error the request stays open. A decided request never changes again (database). */
  decide(approvalId: string, decision: 'APPROVE' | 'REJECT', note: string | null): Promise<{ status: ApprovalStatus; resultRef: string | null }>;
}

// L1 auth -----------------------------------------------------------------------------------------
export class AccountsService {
  findActive(userId: string): Promise<AccountView | null>;
  setStatus(tx: Tx, userId: string, status: UserStatus, reason: string): Promise<void>;       // also revokes sessions when not ACTIVE
  anonymize(tx: Tx, userId: string): Promise<void>;                                           // deletion day 30
}
export class SessionsService {
  list(userId: string): Promise<SessionView[]>;
  revoke(tx: Tx, sessionId: string, reason: SessionRevokeReason): Promise<void>;
  revokeAll(tx: Tx, userId: string, reason: SessionRevokeReason, exceptSessionId?: string): Promise<number>;
}
export class DevicesService {
  touch(installIdHash: string, info: DeviceInfo): Promise<DeviceView>;
  setRisk(tx: Tx, deviceId: string, score: number, rewardsBlockedUntil: Date | null): Promise<void>;
}
export class RolesService {
  permissionsOf(userId: string): Promise<{ roles: string[]; permissions: PermissionKey[] }>;
  assign(tx: Tx, userId: string, roleKey: string): Promise<void>;                             // the caller routes `owner` through approvals; OWNER_PROTECTED (BR-860)
  /** LAST_OWNER, OWNER_PROTECTED. The database checks again at commit, so two owners who remove each other cannot both succeed. */
  revoke(tx: Tx, userId: string, roleKey: string): Promise<void>;
}

// L1 analytics, L2 users -------------------------------------------------------------------------
export class AnalyticsService {
  track<E extends ServerEventName>(tx: Tx | null, name: E, props: EventProperties<E>, subject: { userId?: string; guestSessionId?: string; isTest: boolean }): Promise<void>;
  /** Ranking signals for discovery, from `series_stats_daily`, which `analytics.rollup` fills. Until a title has rows, discovery ranks by its own counters. */
  seriesStats(seriesIds: readonly string[], days: number): Promise<Map<string, SeriesStats>>;
}
export class UsersService {
  viewerContext(actor: Actor, countryCode: string | null): Promise<ViewerContext>;            // cached 30 s
  rewardDay(userId: string, at: Date): Promise<string>;                                       // YYYY-MM-DD in the reward time zone
}
export interface ViewerContext {
  actor: Actor; countryCode: string | null; isTest: boolean;
  ageYears: number | null; isMinor: boolean; maxRating: ContentRating;                        // BR-1402, guest.max_rating
  uiLocale: string; contentLanguages: string[]; personalizedAds: boolean;                     // BR-1404
}

// L2 media ---------------------------------------------------------------------------------------
export class MediaAssetsService {
  createUpload(actor: UserActor, req: CreateUploadRequest): Promise<UploadSession>;
  completeUpload(actor: UserActor, uploadId: string, parts: CompleteUploadRequest): Promise<void>;                   // queues media.scan
  importGenerated(file: { id: string; url?: string; bytes?: () => Promise<Buffer>; allowedHosts: readonly string[]; kind: 'VIDEO' | 'AUDIO' | 'IMAGE'; projectId: string | null; isTest: boolean }, run: { isLastAttempt: boolean; signal: AbortSignal }): Promise<MediaAssetView>;  // the same id goes on where the last try stopped
  requireReady(assetId: string): Promise<MediaAssetView>;                                     // FILE_QUARANTINED
  signedReadUrl(assetId: string, ttlSeconds: number): Promise<string>;
}
export class RenderService {
  enqueue(tx: Tx, cmd: { kind: RenderJobKind; inputHash: string; targetId: string; params: RenderParams; priority: number; episodeId?: string; projectId?: string; stageRunId?: string; localizationJobId?: string }): Promise<{ renderJobId: string; duplicate: boolean }>;
  cancel(tx: Tx, renderJobId: string): Promise<void>;
}
export class TracksService {                                                                  // audio and subtitle versions
  createVersion(tx: Tx, cmd: CreateTrackVersion): Promise<{ trackId: string; version: number }>;
  transition(tx: Tx, track: TrackRef, to: TrackState, by: { userId: string | null; autoApproved?: boolean }): Promise<void>;
}
export class StreamService {
  /** Playback source for an allowed viewer. LOCAL_HLS and R2_HLS return a token path, CLOUDFLARE_STREAM a signed URL. */
  source(video: VideoAssetView, claims: PlaybackClaims): Promise<{ manifestUrl: string; subtitles: SubtitleSource[] }>;
}
export class QcService {
  report(tx: Tx, input: QcReportInput): Promise<{ qcReportId: string; result: QcResult }>;
  publicationBlockers(tx: Tx, episodeId: string): Promise<PublicationBlocker[]>;             // video READY, original captions, QC result
}

// L3 ---------------------------------------------------------------------------------------------
export class CatalogService {
  episodeFacts(episodeIds: readonly string[]): Promise<Map<string, EpisodeAccessFacts>>;      // cached 30 s
  episodeFactsInTx(tx: Tx, episodeId: string): Promise<EpisodeAccessFacts | null>;            // uncached
  setAccessFields(tx: Tx, change: AccessFieldChange): Promise<void>;                          // called only by AccessConfigService
  transitionEpisode(tx: Tx, episodeId: string, to: EpisodeStatus, opts: { publishAt?: Date; reason?: string }): Promise<void>; // GATE_NOT_PASSED, SEQUENCE_LOCKED
  setCounters(tx: Tx, seriesId: string, counters: SeriesCounters): Promise<void>;             // from discovery.counters
}
export class RiskService {
  score(input: { userId: string; deviceId: string | null; signal: RiskSignal }): Promise<{ score: number; blocked: boolean }>;  // BR-541
  raise(tx: Tx, flag: { userId?: string; deviceId?: string; kind: RiskFlagKind; score?: number; signals: Prisma.InputJsonObject }): Promise<void>;
}
export class RightsService {
  requireVoiceConsent(consentId: string, scope: { projectId: string; languageCode: string; use: 'CLONE' | 'TRANSLATE' | 'LIP_SYNC' }): Promise<void>; // CONSENT_RECORD_REQUIRED
  requireLikenessRelease(releaseId: string, projectId: string): Promise<void>;
  coverage(subject: RightsSubject, at: Date): Promise<{ ok: boolean; territories: string[] | 'WORLDWIDE'; problems: string[] }>;
}
// ai: AiGatewayService and AiRegistryService, section 12

// L4 ---------------------------------------------------------------------------------------------
// access: AccessService, AccessConfigService, UnlocksService, EntitlementsService, section 8
export class ProjectsService { requireProject(actor: UserActor, projectId: string, permission: PermissionName): Promise<ProjectView>; ofEpisode(episodeId: string): Promise<ProjectView | null> }
export class GatesService {                                                                   // section 13.3
  decide(tx: Tx, cmd: { gate: ProductionGate; artifact: ArtifactRef; decision: GateDecision; comment: string | null; actor: UserActor }): Promise<void>;
  recordSystem(tx: Tx, cmd: { gate: 'G5_AUTOMATED_QC'; artifact: ArtifactRef; passed: boolean; evidenceId: string }): Promise<void>;
  isApproved(tx: Tx | null, gate: ProductionGate, artifact: ArtifactRef): Promise<boolean>;
  require(tx: Tx | null, gate: ProductionGate, artifact: ArtifactRef): Promise<void>;         // GATE_NOT_PASSED
  artifactChanged(tx: Tx, artifact: ArtifactRef): Promise<void>;                              // voids approvals, marks dependants STALE
}
export interface ArtifactRef { type: GateArtifactType; id: string; hash: string; projectId: string | null; episodeId: string | null; languageCode: string | null }
export class PipelineService { start(cmd: StartStageCommand): Promise<{ stageRunId: string }>; resume(stageRunId: string): Promise<void>; cancel(stageRunId: string): Promise<void> }
export class SeoService { touch(tx: Tx, entity: { type: SeoEntityType; key: string }): Promise<void> }

// L5 ---------------------------------------------------------------------------------------------
export class NotificationsService {                                                           // used by its own event handlers and by admin
  /** The dedupe key becomes the row id (UUIDv5), so a repeated event creates one notification. */
  notify(tx: Tx, cmd: { userId: string; category: NotificationCategory; template: string; params: Prisma.InputJsonObject; dedupeKey: string }): Promise<void>;
}
// wallet: WalletService, section 9.  characters: CharactersService, section 14

// L6 to L8 ---------------------------------------------------------------------------------------
// playback: PlaybackService and ProgressService, section 10
export class RewardsService {
  /** One `rewards` row, risk check, then a wallet credit or status HELD. Unique on (source, sourceRef). */
  grant(tx: Tx, cmd: { userId: string; source: RewardSource; sourceRef: string; amount: number; rewardDay: string; idempotencyKey: string; verification: VerificationState; isTest: boolean }): Promise<{ status: RewardStatus; operationId: string | null }>;
  earnedToday(tx: Tx, userId: string, rewardDay: string): Promise<number>;                    // BR-460
}
// billing: BillingService, section 11.  quality: QualityService, section 15.  branding: BrandingService, section 18
export class ScriptsService { currentVersion(episodeId: string): Promise<ScriptVersionView | null>; dialogue(scriptVersionId: string): Promise<DialogueLineView[]> }
export class LocalizationService { request(cmd: LocalizationCommand): Promise<{ localizationJobId: string }>; approveTrack(tx: Tx, cmd: TrackDecision): Promise<void> }
```

### 5.1 Types that cross modules

Declared by the owner in `<module>.types.ts` and exported. Other DTOs stay inside their module.

```ts
// catalog
export interface EpisodeAccessFacts {
  episodeId: string; seriesId: string; kind: EpisodeKind; sequenceIndex: number | null;
  status: EpisodeStatus; publishAt: Date | null; publishedAt: Date | null; isDeleted: boolean; videoAssetId: string | null; durationMs: number | null;
  seriesStatus: SeriesStatus; accessTier: SeriesAccessTier; freeEpisodeCount: number; accessOverride: AccessOverride;
  contentType: ContentType; seasonId: string; adUnlockScope: UnlockScope; bundleIds: readonly string[];   // active bundles with ad unlock
  price: number; coinUnlockEnabled: boolean; adUnlockEnabled: boolean; premiumEligible: boolean; earlyAccessUntil: Date | null;
  rating: ContentRating; countryRatings: Readonly<Record<string, ContentRating>>;
  geo: { mode: GeoAvailabilityMode; countries: readonly string[] };                           // episode rule, else series rule
}
export interface AccessFieldChange {
  seriesId: string; episodeId: string | null;                                                 // null: the whole series
  set: { accessTier?: SeriesAccessTier; freeEpisodeCount?: number; accessOverride?: AccessOverride; adUnlockScope?: UnlockScope; coinPrice?: number | null; coinUnlockEnabled?: boolean; adUnlockEnabled?: boolean; premiumEligible?: boolean; earlyAccessUntil?: Date | null };
}
export interface PublicationBlocker { gate: ProductionGate | null; code: string; message: string; subjectId: string | null }

// access
export interface NewUnlock {
  userId: string; episodeId: string; seriesId: string; source: UnlockSource; isTest: boolean;
  coinsSpent: number; priceSnapshot: number | null; operationId: string | null;               // COINS
  promoRedemptionId: string | null; grantedById: string | null;                                // PROMO, ADMIN. Rewarded ads do not use this table
}
export interface EntitlementTransition {
  userId: string; source: EntitlementSource; subscriptionId: string | null; planId: string | null; paymentId: string | null; promotionId: string | null;
  to: EntitlementState; startsAt: Date; periodEnd: Date; graceEndsAt: Date | null; accessUntil: Date | null; autoRenew: boolean;
  benefits: PlanBenefits;                                                                      // snapshot of the plan, stored on the row
  event: BillingEventType; webhookEventId: string | null; actor: { type: ActorType; id: string | null }; isTest: boolean;
  // nothing changed compared with the stored row: no update and no history row, so a repeated event is harmless
}
export interface PlanBenefits { tier: PlanTier; contentAccess: PlanContentAccess; adExperience: PlanAdExperience; earlyAccess: boolean; maxQualityHeight: 720 | 1080; maxStreams: number; maxDevices: number; downloadsAllowed: boolean }
/** `benefits` is the union of all live rows, or the FREE plan when `accessUntil` is null. Content is decided per row, because SELECTED differs by plan. */
export interface EffectivePlan { accessUntil: Date | null; benefits: PlanBenefits; entitlements: { id: string; planId: string | null; contentAccess: PlanContentAccess }[] }

// wallet
export interface ClawbackCommand {
  userId: string; paymentId: string; refundId: string; kind: 'REFUND_CLAWBACK' | 'CHARGEBACK_CLAWBACK';
  coins: number; idempotencyKey: string; requestHash: string; actor: { type: ActorType; id: string | null }; isTest: boolean;
}

// media
export interface MediaAssetView { id: string; kind: MediaKind; status: MediaStatus; mimeType: string; sha256: string | null; sizeBytes: number | null; durationMs: number | null; width: number | null; height: number | null; projectId: string | null; isTest: boolean }
export interface VideoAssetView { id: string; episodeId: string; driver: StreamDriver; status: VideoAssetStatus; durationMs: number; heights: number[]; contentHash: string }
export interface TrackRef { type: 'AUDIO' | 'SUBTITLE'; id: string }
export interface CreateTrackVersion {
  type: 'AUDIO' | 'SUBTITLE'; episodeId: string; videoAssetId: string | null; languageCode: string; kind: AudioTrackKind | SubtitleKind;
  label: string; sourceAssetId: string; contentHash: string; isAiVoice: boolean; localizationJobId: string | null;
}

// ai
export interface GenerationEstimate { modelId: string | null; costMicrosUsd: bigint | null; capMicrosUsd: bigint | null; needsApproval: boolean; blockers: ErrorCode[] }
export interface GenerationResultView { id: string; jobId: string; kind: GenerationResultKind; assetId: string | null; json: Prisma.JsonValue | null; safetyStatus: SafetyStatus; modelId: string; costMicrosUsd: bigint }

// studio-core
export interface StageRunView { id: string; stage: ProductionStage; subject: StageSubject; attempt: number; state: StageRunState; inputs: ArtifactRef[]; checkpoint: Prisma.JsonObject | null }
export interface ChildResult { type: 'AI' | 'RENDER'; id: string; ok: boolean; errorCode: string | null }

// characters
export interface LockedIdentity { characterId: string; identityVersionId: string; version: number; contentHash: string; ageYears: number; visualDescription: string; negativePrompt: string | null }
export interface IdentityPack extends LockedIdentity { references: { kind: ReferenceKind; assetId: string }[]; outfitAssetIds: string[]; providerAssets: { providerId: string; providerAssetId: string }[] }
export interface VoiceView { voiceProfileId: string; origin: VoiceOrigin; providerId: string | null; providerVoiceId: string | null; languageCode: string }
```

## 6. Domain events

Producers publish in their own transaction. A payload carries ids and facts the consumer cannot read back, never personal data. Delivery is at least once, so every consumer writes something unique: a natural key of its table, or a row id derived from `eventId` with UUIDv5.

| Event | Producer | Payload | Subscribers |
|---|---|---|---|
| `user.registered` | auth | `userId, countryCode, isTest` | rewards (referral), marketing (conversion), notifications |
| `user.status-changed` | auth | `userId, from, to` | notifications, playback (end streams) |
| `guest.merged` | users | `guestSessionId, userId` | discovery |
| `session.revoked` | auth | `sessionId, userId, reason` | notifications |
| `episode.published`, `episode.unpublished` | catalog | `episodeId, seriesId` | notifications (followers), seo, marketing |
| `episode.removed` | catalog | `episodeId, seriesId` | wallet (BR-260 refunds), seo |
| `episode.completed` | playback | `userId, guestSessionId, episodeId, seriesId` | rewards (tasks), discovery |
| `episode.unlocked` | access (`UnlocksService.create`), ads (`RewardedUnlocksService.complete`) | `userId, episodeId, source, scope` | rewards, analytics |
| `wallet.credited`, `wallet.debt-changed` | wallet | `userId, operationId, amount` | notifications |
| `wallet.frozen` | wallet | `userId, reason` | finance, security |
| `payment.completed`, `payment.refunded`, `payment.disputed` | billing | `paymentId, userId, isTest` | notifications, marketing, finance |
| `settlement.imported` | finance | `settlementId, providerKey` | notifications (owner, finance) |
| `entitlement.changed` | access | `userId, entitlementId, from, to` | notifications, analytics |
| `upload.ready`, `upload.rejected` | media | `assetId, reason` | studio, notifications |
| `render.finished` | media | `renderJobId, status, stageRunId, localizationJobId` | studio-core (resume), localization, studio (subtitles of a film) |
| `video.returned` | media | `videoAssetId` | studio (subtitles of a film) |
| `ai.job.finished` | ai | `generationJobId, status, stageRunId, localizationJobId` | studio-core, localization, characters, quality, branding |
| `gate.decided`, `artifact.stale` | studio-core | `gate, artifact, decision` | studio (interface updates), notifications |
| `identity.locked` | characters | `characterId, identityVersionId` | studio |
| `localization.track-approved` | localization | `trackId, episodeId, languageCode` | seo, notifications |

## 7. Request lifecycle

```mermaid
sequenceDiagram
  participant C as Client
  participant M as Middleware
  participant G as Guards
  participant I as Interceptors and pipe
  participant S as Service
  participant D as PostgreSQL
  C->>M: request
  M->>M: X-Request-Id, context, helmet, body limit 1 MB
  M->>G: actor, rate limit, CSRF, access policy
  G-->>C: error envelope when refused
  G->>I: validate input, idempotency hash
  I->>S: typed command
  S->>D: BEGIN, locks, checks, writes, outbox jobs, audit
  D-->>S: COMMIT, deferred constraints
  S-->>C: response, X-Request-Id
```

- Every error leaves as `{ error: { code, message, details?, requestId } }`. A 5xx never carries an internal message.
- Responses are parsed with the route's schema in development and tests, so drift from the contract fails there.
- Pagination uses opaque cursors `base64url(JSON [sortValue, id])` with keyset queries. There is no offset paging.
- `trust proxy` is 1. The client IP and country are accepted only from the edge. In production the origin accepts traffic from Cloudflare only.
- Degraded modes (NFR-AVAIL-03): ranking failure → popularity feed; unlock errors fail closed while free episodes keep playing; a provider outage never blocks a viewer route.

## 8. Access resolver

One implementation of BR-201, in `access`. Nothing else decides access, and clients only render its output.

```ts
import type { AccessDecision, AccessOffer } from '@platform/contracts';   // ALLOW | LOCKED | LOCKED_PREMIUM | DENY
export interface ResolvedAccess { decision: AccessDecision; facts: EpisodeAccessFacts; maxHeight: 360 | 540 | 720 | 1080 }

export class AccessService {
  /** NOT_FOUND when the episode was never public. With `tx` nothing is cached. */
  resolve(viewer: ViewerContext, episodeId: string, opts?: { tx?: Tx }): Promise<ResolvedAccess>;
  resolveMany(viewer: ViewerContext, episodeIds: readonly string[]): Promise<Map<string, AccessDecision>>;  // max 100, one grant query
  toError(d: AccessDecision): AppError;        // DENY code, or ENTITLEMENT_REQUIRED with the offers
}
export class AccessConfigService {
  /** Locks the series, changes the catalog fields and inserts grandfather grants (BR-106) in one transaction. */
  change(tx: Tx, change: AccessFieldChange, reason: OverrideReason): Promise<{ grandfatheredUsers: number; grandfatheredGuests: number }>;
}
export class UnlocksService {
  /** INSERT ... ON CONFLICT DO NOTHING, then publishes `episode.unlocked`. Returns null when the user already has a row, including a revoked one. */
  create(tx: Tx, u: NewUnlock): Promise<{ unlockId: string } | null>;
  revoke(tx: Tx, unlockId: string, cmd: { approvalId: string; reason: AdminReasonCode; caseRef: string }): Promise<void>;
}
export class EntitlementsService {
  apply(tx: Tx, e: EntitlementTransition): Promise<{ entitlementId: string; state: EntitlementState }>;     // section 11
  effective(userId: string, at: Date, tx?: Tx): Promise<EffectivePlan>;                                      // union of live rows, else the FREE plan, BR-610
  grantComp(tx: Tx, cmd: CompPremiumCommand): Promise<{ entitlementId: string }>;
}
```

**Decision table.** Steps run in order and the first match wins. `t` is the effective type: the episode override, else FREE up to the free count, else PREMIUM_ONLY or LOCKED by series tier.

| Step | Condition | Viewer | Decision |
|---|---|---|---|
| 1 | Not `PUBLISHED`, or before `publish_at`, or deleted, or no `READY` video | any | DENY `NOT_PUBLISHED` |
| 2 | Country excluded (the episode's geo rule, else the series') | any | DENY `GEO_BLOCKED` |
| 3 | Rating above `viewer.maxRating` (country rating, else episode override, else series) | any | DENY `RATING_RESTRICTED` |
| 4 | Status is not `ACTIVE` | user | DENY `ACCOUNT_RESTRICTED` |
| 5 | Trailer | any | ALLOW `FREE` |
| 6 | Before `early_access_until` | user with admin grant, early promo window or premium with early access | ALLOW that source |
| 7 | Before `early_access_until` | everyone else | LOCKED_PREMIUM `EARLY_RELEASE`, `opensAt`, offer PREMIUM; the other offers open at `opensAt` |
| 8 | `t = FREE` | any | ALLOW `FREE` |
| 9 | Grandfather row in `guest_grants` | guest | ALLOW `GRANTED_UNLOCK` |
| 10 | Anything else | guest, anonymous | LOCKED or LOCKED_PREMIUM by `t`, `requiresAccount = true`, offers as information only (BR-203) |
| 11 | Live `access_grants` row for the episode or series | user | ALLOW `ADMIN_GRANT` |
| 12 | Active `FREE_WINDOW` promotion for the episode or series | user | ALLOW `PROMO` |
| 13 | Live entitlement whose plan covers the title, and the series is premium eligible. ALL covers everything; STANDARD everything except `t = PREMIUM_ONLY`. SELECTED is refused by the database and the contract until its list has versions (25) | user | ALLOW `PREMIUM`, `until` |
| 14 | `episode_unlocks` row with `revoked_at IS NULL` | user | ALLOW `COIN_UNLOCK` (source COINS) or `GRANTED_UNLOCK` (other sources) |
| 15 | `rewarded_unlocks` row `UNLOCKED`, `access_expires_at` null or later than now, whose scope covers the episode | user | ALLOW `AD_UNLOCK`, `until` |
| 16 | `t = PREMIUM_ONLY` | user | LOCKED_PREMIUM `PREMIUM_ONLY`, offer PREMIUM with the lowest tier that opens it |
| 17 | `t = LOCKED` | user | LOCKED, offers COINS, REWARDED_AD, PREMIUM as enabled |

Details that decide correctness:

- **Unknown country** passes only `WORLDWIDE` content. Rights are contractual, so list modes fail closed.
- **A live entitlement** means state `ACTIVE` or `GRACE`, and `access_until > now`. The time check matters because the expiry job runs later than the instant of expiry.
- **Test value.** Steps 13 to 15 ignore rows with `is_test` unless the account is a test account. The database also refuses test coins and test entitlements for other accounts.
- **A revoked unlock** can never be bought again: `(user_id, episode_id)` is unique and revocation is final. The resolver then omits COINS and REWARDED_AD, and a purchase attempt gets `UNLOCK_METHOD_UNAVAILABLE`.
- **Scope of an ad unlock.** EPISODE: the same episode. FILM: the title. SEASON: the season, also episodes published later while it lasts. BUNDLE: a title in `covered_series_ids`, the snapshot of the start, so editing a bundle changes no running unlock.
- **Time-limited grants.** The token of 10.1 expires at the earlier of 10 minutes and `until`.
- **Quality.** `maxHeight` is `max_quality_height` of the effective plan, also for other sources; the FREE plan gives 720 (PLAY-008). `until` in an ALLOW is the end of the promotion, plan period or rewarded unlock.
- **Cost.** One cached facts lookup plus one SQL statement that reads grants, windows, entitlements, unlocks and rewarded unlocks for all requested episodes. The quota of a rewarded offer is one more call of `app_reward_quota()` per request, not per episode. Target: 10 ms or less for a feed page.
- Staff preview does not call the resolver (BR-206). It needs `content.preview`, issues a token with `is_staff_preview`, and is audited.

## 9. Wallet

### 9.1 Service

```ts
export class WalletService {
  balance(userId: string): Promise<Wallet>;                                                  // contract type
  ledger(userId: string, query: LedgerQuery): Promise<LedgerPage>;
  unlockEpisode(cmd: UnlockCommand): Promise<CoinUnlockResult>;
  credit(tx: Tx, cmd: CreditCommand): Promise<OperationResult>;
  clawback(tx: Tx, cmd: ClawbackCommand): Promise<OperationResult & { recovered: number; debtCreated: number }>;       // BR-701, BR-710
  reverseClawback(tx: Tx, cmd: { clawbackOperationId: string; idempotencyKey: string }): Promise<OperationResult>;      // BR-712
  reverseEntry(tx: Tx, cmd: { entryId: string; approvalId: string; reason: OverrideReason; actor: UserActor }): Promise<OperationResult>; // BR-359
  refundRemovedEpisode(episodeId: string, afterUnlockId: string | null, limit: number): Promise<{ done: boolean; last: string | null }>;  // BR-260
  expireLots(limit: number): Promise<number>;                                                                           // BR-322
  forfeit(tx: Tx, userId: string): Promise<void>;                                                                       // BR-325
  freeze(tx: Tx, userId: string, reason: string): Promise<void>;
  unfreeze(tx: Tx, userId: string, reason: OverrideReason): Promise<void>;
}
export interface UnlockCommand { user: UserActor; episodeId: string; expectedPrice: number; mode: 'MANUAL' | 'AUTO'; countryCode: string | null; idempotency: IdempotencyContext }
export interface CoinUnlockResult { status: 'UNLOCKED' | 'ALREADY_ENTITLED'; debited: number; balanceAfter: number; replayed: boolean }
export interface CreditCommand {
  userId: string; operationType: CoinOperationType; idempotencyKey: string; requestHash: string;
  /** The sum of `lots` is stored as `credited_amount`. The limits of BR-853 and the CHECK of 5,000 count it, not the net amount after a debt. */
  lots: readonly { bucket: CoinBucket; source: CoinSource; amount: number; expiresAt: Date | null; unitValue?: { micros: bigint; currency: string; usdMicros: bigint }; originLotId?: string }[];
  verification: VerificationState; sourceRef: string | null; paymentId?: string;
  actor: { type: ActorType; id: string | null }; reason?: OverrideReason; approvalId?: string; isTest: boolean;
}
export interface OperationResult { operationId: string; replayed: boolean; netAmount: number; balanceAfter: number }
```

A client never sends an amount, a reward or a balance, only an action and the price it saw.

### 9.2 Coin unlock (BR-210)

```text
unlockEpisode(cmd):
  type = cmd.mode == AUTO ? AUTO_UNLOCK : EPISODE_UNLOCK
  inTransaction:                                                  -- READ COMMITTED
    1  INSERT coin_wallets(user) ON CONFLICT DO NOTHING
       w = SELECT * FROM coin_wallets WHERE user_id = ? FOR UPDATE   -- serializes every coin movement of this user
       now = clock.now()                                             -- read after the lock, not before
    2  op = SELECT coin_operations WHERE (user_id, type, key)        -- after the lock: a concurrent duplicate has waited
       if op: return op.request_hash == hash ? op.response : throw IDEMPOTENCY_CONFLICT
    3  if w.status != ACTIVE: throw WALLET_FROZEN
    4  d = access.resolve(viewer, episodeId, { tx }).decision        -- uncached inside a transaction
       ALLOW             -> return ALREADY_ENTITLED, debited 0       -- BR-205, nothing is written
       DENY              -> throw access.toError(d)
       no COINS offer    -> throw UNLOCK_METHOD_UNAVAILABLE
    5  price = COINS offer price; if price != expectedPrice: throw PRICE_CHANGED { currentPrice }
    6  lots = SELECT coin_lots WHERE wallet_id AND remaining > 0 AND (expires_at IS NULL OR expires_at > now)
              ORDER BY (TEST, BONUS, PURCHASED), expires_at, created_at, id FOR UPDATE          -- BR-310
       if sum(lots.remaining) < price: throw INSUFFICIENT_COINS { shortfall }
    7  compute in memory: slices, balances, seq numbers, the complete response
    8  INSERT coin_operations(..., response, net_amount = -price)    -- FIRST write: the other rows reference it
    9  unlock = unlocks.create(tx, COINS, price, operation_id)
       if null: roll back and restart once                           -- an ad or promo unlock won the race
   10  for each slice: UPDATE coin_lots.remaining; INSERT coin_transactions(SPEND_UNLOCK, seq = ++w.last_seq, ...)
   11  UPDATE coin_wallets SET balances, last_seq
  COMMIT                                                             -- deferred triggers reconcile lots, ledger and wallet
```

`playback` then issues a playback grant outside this transaction and returns both. A failure there, such as `STREAM_LIMIT`, gives `playback: null` and never undoes the unlock. The stored `response` holds only coin facts, so a replay returns the same debit with a fresh grant (BR-354).

**Auto-unlock** (BR-215) uses the same method with `mode: 'AUTO'`, key `auto:{userId}:{episodeId}` and the current price. `ProgressService.report` calls it when a report completes an episode, and puts the result in `autoUnlocks`. It runs only while the user's preference is on and below `access.auto_unlock_daily_max`. Any refusal is silent: the next episode simply stays locked.

**Verified** against the real triggers: 10 concurrent unlocks of one episode gave 1 debit and 9 `ALREADY_ENTITLED`; 5 concurrent unlocks of different episodes with coins for one gave 1 success and 4 `INSUFFICIENT_COINS`; the ledger stayed gapless.

**Write order matters.** `coin_lots`, `coin_transactions` and `episode_unlocks` have immediate foreign keys to `coin_operations`, and that table is append-only. So the operation row, with its final response, is written first. Writing it last fails with `23503` (verified).

### 9.3 Credits, debt, clawback

```text
credit(tx, cmd):
  lock wallet, replay check (steps 1-2); CLOSED wallet -> refuse; FROZEN wallet -> verified purchases are still credited, rewards stay HELD
  plan one new lot per cmd.lots entry
  if w.coin_debt > 0 and not test: for each new lot in order, repay = min(lot.amount, debt left)      -- BR-710
  INSERT coin_operations; for each lot: INSERT coin_lots(remaining = amount - repay);
     INSERT coin_transactions(<PURCHASE|BONUS|TEST>_CREDIT, +amount); if repay: INSERT coin_transactions(DEBT_REPAYMENT, -repay)
  if repaid: INSERT wallet_debt_ledger(DEBT_REPAID, key = 'repay:' + operationId)
  UPDATE coin_wallets

clawback(tx, cmd):                                                  -- BR-701. The caller holds the payment row
  refunded = sum of all refunds and disputes of the payment, with this one
  need = floor(lot.original_amount * min(refunded, gross) / gross) - coins that earlier refunds already took
  take from: that lot, then BONUS by expires_at, then PURCHASED FIFO; never TEST
  one REFUND_CLAWBACK or CHARGEBACK_CLAWBACK row per lot touched
  shortfall -> wallet_debt_ledger(DEBT_CREATED), coin_debt += shortfall
```

- **Verified** against the real triggers: a clawback larger than the balance creates debt, two later credits repay it in this write order, and a cached balance changed by hand is refused at commit with `VY003`.
- A wallet whose balances really do not match (BR-358) refuses every write at commit, also credits. A purchase for it ends as a dead letter with an alert, and finance replays it after the correction.
- Natural idempotency keys for system operations are fixed in BR-354.
- Bucket rules: pack coins, pack bonuses and plan coins go to PURCHASED; everything earned or granted goes to BONUS with an expiry; sandbox and test accounts go to TEST (BR-303, BR-801).
- Staff grants above `admin.four_eyes.coin_grant_threshold` become an approval. So do grants that bring the sum for one person in 30 days, or of one staff member in 24 hours, above the limits of BR-853. The service reads both sums behind `app_lock_four_eyes`. The database independently refuses a credit above 5,000 without `approval_id`, and an `approval_id` that is not an approved request for this action and account.
- Expired lots stay in the cached balance until the expiry job runs. `balance()` therefore computes `spendable` from lots, never from the cached columns.
- A coin lot of a purchase names its payment. The database allows one such lot per payment, and only when the payment is captured and verified and belongs to the same account.
- Promo and staff unlocks move no coins but still use `unlocks.create`, so two sources can never produce two rows. Rewarded ads use 9.4.

### 9.4 Rewarded unlock (BR-214 to BR-219)

Module `ads`. The limit is held in the database, so a bug in this code can refuse an unlock but never give a sixteenth one.

```ts
export class RewardedUnlocksService {
  /** POST /ads/rewarded/sessions with purpose CONTENT_UNLOCK. Creates the attempt and the ad session, or refuses before the ad. One attempt per account may be starting: a second tap ends the first as SUPERSEDED. */
  start(user: UserActor, cmd: StartRewardedUnlock): Promise<AdSessionCreated>;
  /** What the ad SDK said. Moves the attempt. It opens something only for a network that the owner allowed without a proof (BR-521). */
  report(user: UserActor, adSessionId: string, event: AdSessionReportRequest): Promise<AdSession>;
  /** Called by the webhook handler and by `ads.verify` with the proof of the network. */
  complete(proof: VerifiedAdEvent): Promise<{ outcome: 'UNLOCKED' | 'ALREADY_DONE' | 'ALREADY_UNLOCKED' | 'LIMIT_REACHED' | 'WEEKLY_LIMIT_REACHED' | 'TITLE_LIMIT_REACHED' | 'COOLDOWN' | 'OFFER_ENDED' | 'REJECTED' }>;
  quota(userId: string, at: Date, tx?: Tx): Promise<AccessRewardQuota>;
  /** Executor of UNLOCK_REVOKE. The route calls `ApprovalsService.requestOrDecide`, so there is always an approval, also when the owner decides alone. */
  reverse(tx: Tx, unlockId: string, cmd: { approvalId: string; reason: OverrideReason; actor: UserActor }): Promise<void>;
}
export class RewardPoliciesService {
  /** The most exact live version, BR-217. Limits: with the reward country of the account. Is there an offer at all: with the country of the request. */
  resolve(countryCode: string | null, platform: ClientPlatform, at: Date): Promise<RewardPolicyView>;
  publish(tx: Tx, next: NewRewardPolicy, reason: OverrideReason): Promise<RewardPolicyView>;            // retires the old version
}
export interface StartRewardedUnlock { episodeId: string; bundleId: string | null; platform: ClientPlatform; deviceId: string; countryCode: string | null; idempotency: IdempotencyContext }
export interface VerifiedAdEvent { network: AdNetwork; providerEventId: string; adSessionId: string; userId: string; adUnit: string; occurredAt: Date; isTest: boolean }
```

```text
start(cmd):
  flag rewarded_unlocks on; no day without ads (BR-513); provider of this platform ACTIVE, can prove views
  or client_attested_allowed (BR-521), content_unlock_approved         else 403 AD_NOT_ELIGIBLE
  inTransaction:
    1  app_lock_reward_counter(user)                                  -- always the first lock
    2  d = access.resolve(tx);  ALLOW -> 409 ALREADY_ENTITLED { until };  no REWARDED_AD offer -> UNLOCK_METHOD_UNAVAILABLE
    3  policy: enabled, scope allowed, account age, verified e-mail, risk score
    4  set the reward country of the account if it is empty or may change (BR-217)
       q = app_reward_quota(user, now, zone, series of the unlock)
       used + in_flight >= daily_limit, week, title, cooldown         -> 429 REWARD_LIMIT_REACHED or AD_COOLDOWN, analytics event reward_limit_reached
    5  the attempt that is only starting -> SUPERSEDED
       INSERT rewarded_unlocks PENDING with a copy of the policy values; INSERT ad_sessions; link both
complete(proof):                                                      -- after the signature check, outside the request
  inTransaction:
    1  app_lock_reward_counter(user); lock ad session, attempt; lock the wallet row FOR UPDATE
    2  session of another user, other ad unit, signed time outside the life of the session, or provider event used
                                                                      -> REJECTED / EXPIRED, security event
    3  attempt -> VERIFIED with provider_event_at                     -- an EXPIRED attempt too, if the signed time is before its expiry
    4  access.resolve(tx) ALLOW -> REJECTED / ALREADY_ENTITLED, no slot     -- the wallet lock makes a parallel coin unlock wait
    5  app_complete_rewarded_unlock(id, now, zone)                    -- checks day, week, title and cooldown again, takes the slot and sets UNLOCKED
    6  any other outcome                                              -> attempt REJECTED with that code
    7  UNLOCKED: event episode.unlocked and an advertising_events row
```

- **Clock.** `now` is read after the lock. The slot belongs to the day of that moment, not to the day the ad started.
- **A late proof.** Networks repeat a callback for hours. What counts is the time they signed, not when it arrives, so a person who saw the ad in time still gets the episode. `ads.expire-attempts` leaves an attempt alone while a stored callback for it is unprocessed.
- **One question, one switch.** The policy answers for country and platform, the state of the provider row for the network, and the flag `rewarded_unlocks` is the emergency stop for everything. `ads.days_without_ads` is a calendar, not a switch. The offer panel of the admin page names the first reason that hides the offer for a country and platform.
- **In flight.** An attempt whose ad was shown counts against the limit until it ends, so nobody watches a sixteenth ad in vain. An attempt that only requested an ad does not count.
- **Web.** The same code. The option is hidden until a web network with a signed callback is ACTIVE (BR-520).
- **Without a proof of the network** (BR-521). `adProofLevel(verificationMethod)` in the contract names the level. For a network with `client_attested_allowed`, `report(EARNED)` sets session and attempt to CLIENT_ATTESTED, writes `client_completed_at` and calls the same completion with the same locks and limits. The trigger asks the provider row again, so switching it off stops the next unlock at once. Off everywhere at the start.
- **Verified** on PostgreSQL 17 with 40 connections (`prisma/sql/reward-limit.proof.mjs`): five rounds of 40 simultaneous proofs gave exactly 15 unlocks each, slots 1 to 15 once; one attempt completed 40 times used one slot; a forged sixteenth row, a decrease and a delete of the counter are refused by the database.

## 10. Playback and tokens

```ts
export class PlaybackService {
  /** Resolver, then a `playback_sessions` row, then the grant. Renewal passes `playbackSessionId` and runs the resolver again. */
  grant(viewer: ViewerContext, episodeId: string, req: PlaybackTokenRequest): Promise<PlaybackGrant>;
  preview(actor: UserActor, episodeId: string, req: PlaybackPreviewRequest): Promise<PlaybackGrant>;        // BR-206, audited
  heartbeat(actor: GuestActor | UserActor, playbackSessionId: string): Promise<PlaybackHeartbeatResult>;
  end(actor: GuestActor | UserActor, playbackSessionId: string): Promise<void>;
  streams(user: UserActor): Promise<PlaybackStreamList>;
  stopOthers(user: UserActor): Promise<PlaybackStoppedStreams>;
}
export class ProgressService {
  report(actor: GuestActor | UserActor, batch: ProgressBatchRequest): Promise<ProgressBatchResult>;
}
```

### 10.1 Token

A JWT signed with HS256 and `PLAYBACK_TOKEN_SECRET`, separate from the session secret. It lives 10 minutes (PLAY-001) or until the grant ends, whichever is first, and the database refuses a longer life.

```ts
export interface PlaybackClaims {
  jti: string;                       // = playback_sessions.token_jti
  sid: string;                       // playback session
  sub: `u:${string}` | `g:${string}`;
  ep: string; va: string;            // episode and video asset
  h: 360 | 540 | 720 | 1080;         // highest rendition this token may read
  iat: number; exp: number;
}
```

**The token is a path segment**, not a query parameter:

```
/media/v1/{token}/master.m3u8                       built by `api` per request
/media/v1/{token}/v/{videoAssetId}/{height}/…       video playlists and segments
/media/v1/{token}/a/{audioTrackId}/…                audio
/media/v1/{token}/s/{subtitleTrackId}/…             WebVTT
/media/v1/{token}/t/{videoAssetId}/…                scrubbing thumbnails
```

Every URI inside a playlist is relative, so it inherits the token. Nothing has to rewrite playlists, and native players (AVPlayer, ExoPlayer, Safari), which cannot add headers or query parameters to segment requests, just work.

**Media gate.** A small Worker in production, the `MediaGateController` (`@InternalRoute`) in development. Both use the same framework-free function in `modules/media/gate/`: check signature and `exp`, check that `va` and `h` allow the path, remove the token, and read `e/{ep}/…` from the `media` bucket. The CDN cache key is the path without the token, so all viewers share one cached segment. The gate makes no database call. Access logs redact the token segment.

**Master playlist.** Built by `api` from `video_renditions`, `audio_tracks` and `subtitle_tracks`: only `PUBLISHED` tracks, only renditions up to `h`. It is never cached.

| Case | Behaviour |
|---|---|
| Renewal | Same session row, new `jti`, new expiry, after a fresh resolver run |
| hls.js | A custom loader replaces the token segment in later requests, so playback does not pause |
| Native players | If an episode outlives the token, the client reloads the source at the current position. Series episodes last 1 to 3 minutes, so this is rare there. In a film it happens every 10 minutes: the mobile player renews one minute ahead and swaps the source at the next segment boundary |
| Entitlement ends or the episode is unpublished | No new token. Running tokens end within 10 minutes. This window is accepted: segments are not checked against the database |
| Takedown with legal urgency | `media.purge` deletes the objects and purges the CDN path, which ends running playback too |
| Cloudflare Stream driver | `StreamService` returns Stream's own signed URL instead. The resolver and sessions stay the same |

### 10.2 Stream lease (BR-1421)

```text
heartbeat(actor, sid):
  inTransaction:
    pg_advisory_xact_lock(hashtextextended('stream:' + ownerId, 0))
    s = session sid of this owner, else NOT_FOUND;  if s.ended_at: throw STREAM_LIMIT
    lease_expires_at = now for the other sessions of the same device     -- the feed moved on; they free their stream and stay open
    if s has no live lease:
       others = live sessions of this owner on other devices
       if others >= effective plan.max_streams: throw STREAM_LIMIT      -- guests: FREE plan
    s.last_heartbeat_at = now; s.lease_expires_at = now + 60 s
```

Issuing a grant sets `lease_expires_at = issued_at`, so a preloaded next episode does not count as a stream. A grant still answers `STREAM_LIMIT` when the limit is already full, so the user learns it before the player starts. `stopOthers` sets `ended_at`; that device gets `STREAM_LIMIT` on its next heartbeat and stops.

### 10.3 Progress

One upsert per episode and owner: a later `clientTs` wins, `completed` never reverts, a position past the known duration is refused, and `watchedMs` is capped by the wall clock since the previous report. The whole batch is one transaction, and repeating it changes nothing. A completion publishes `episode.completed` and then tries the auto-unlock (9.2). Clients record a position every 10 s but send one batch per 30 s, and at pause, end and background; sending every 10 s would alone exceed the request budget of NFR-PERF-13 (DATABASE.md §5). Progress writes never wait for analytics.

**Valid views** (BR-765). `ProgressService` adds up `watched_ms` per playback session in `watch_history`, caps it by the wall clock, and sets `valid_view_at` once when the session passes the threshold and the viewer has no valid view of this episode in the window. A rule that marks the session fills `suspicion_reason` instead. Rollups count both, separately, with the access source of the session.

## 11. Billing, entitlements and webhooks

### 11.1 Payment adapters

One interface family for every provider. `store` says who owns the purchase: `APP_STORE` and `GOOGLE_PLAY` sell inside the app, `STRIPE` and `GATEWAY` use a page of the provider. A bank gateway is one adapter class per provider API (`payment_providers.adapter_key`) and one row per contract (`key`).

```ts
export interface PaymentAdapter {
  readonly adapterKey: string; readonly store: BillingStore;
  status(provider: PaymentProviderView): Promise<IntegrationStatus>;       // enum of the schema; AWAITING_CONFIGURATION without credentials
  testConnection(provider: PaymentProviderView): Promise<{ ok: boolean; message: string }>;   // reads only, never charges
  fetchPurchase(ref: StorePurchaseRef): Promise<PurchaseTruth>;            // server to server; the only source of "paid"
}
export interface StoreAdapter extends PaymentAdapter {                    // AppleAdapter, GooglePlayAdapter
  fetchSubscription(ref: StorePurchaseRef): Promise<SubscriptionTruth>;
  acknowledge(ref: StorePurchaseRef): Promise<void>;                       // Google Play, within 3 days; a no-op elsewhere
}
export interface HostedCheckoutAdapter extends PaymentAdapter {           // StripeAdapter, FreedomPayAdapter, later others
  readonly capabilities: { threeDs: boolean; authCapture: boolean; refunds: boolean; partialRefunds: boolean; savedMethod: boolean; settlementFile: boolean };
  createCheckout(order: CheckoutOrder): Promise<{ providerSessionId: string | null; url: string; formFields: Record<string, string> | null; expiresAt: Date }>;
  verifyCallback(req: RawCallback): Promise<{ merchantReference: string; providerEventId: string }>;   // WEBHOOK_SIGNATURE_INVALID
  callbackReply(result: 'OK' | 'RETRY'): { status: number; contentType: string; body: string };        // some gateways want signed XML
  capture?(ref: StorePurchaseRef, amount: Money): Promise<PurchaseTruth>;
  refund?(cmd: { ref: StorePurchaseRef; amount: Money; refundReference: string }): Promise<RefundTruth>; // absent: a person asks the bank, refund method MANUAL
  chargeSavedMethod?(cmd: SavedMethodCharge): Promise<PurchaseTruth>;      // renewals, BR-626
  parseSettlement?(file: Buffer): Promise<ParsedSettlement>;
}
export interface PaymentProvidersService {
  /** Active providers for this person, in order: payment_routes by country, else ZZ, platform and product type; currency of the price; capabilities. */
  optionsFor(ctx: { countryCode: string | null; platform: ClientPlatform; productType: ProductType; currency: string }): Promise<PaymentOption[]>;
}
export interface StorePurchaseRef { transactionId: string; productId: string | null; environment: StoreEnvironment }

export class BillingService {
  applyPurchase(truth: PurchaseTruth, boundUserId: string): Promise<{ paymentId: string; credited: number; duplicate: boolean }>;
  applySubscription(truth: SubscriptionTruth, boundUserId: string): Promise<{ subscriptionId: string; state: EntitlementState }>;
  applyRefund(truth: RefundTruth): Promise<{ refundId: string; duplicate: boolean }>;
  /** What a change of plan costs and when it starts (BR-613). The checkout computes it again and refuses a quote that no longer holds. */
  previewPlanChange(user: UserActor, planId: string): Promise<SubscriptionPlanChangePreview>;
  /** A dispute from a webhook, or recorded by finance from the letter of the bank (BR-720 to BR-722). */
  applyDispute(tx: Tx, cmd: { paymentId: string; state: 'OPENED' | 'WON' | 'LOST'; amount: Money; reference: string; actor: { type: ActorType; id: string | null } }): Promise<{ refundId: string }>;
}
/** Electronic receipt of the tax office for every payment by the public. Until a service is chosen the rows of `fiscal_receipts` wait as PENDING; `billing.receipt` sends them. */
export interface FiscalReceiptPort {
  status(): Promise<IntegrationStatus>;
  issue(cmd: { paymentId: string; amount: Money; title: string; buyerEmail: string | null; kind: 'SALE' | 'REFUND' }): Promise<{ receiptNumber: string; url: string | null }>;
}
```

**Hosted checkout.** `createCheckout` first writes `checkout_sessions` (order, amount, consents, merchant reference), then calls the provider outside the transaction, then stores the session id. The result comes by callback, by the return of the buyer (`getCheckout` triggers one check) or by the polling job. All three call `confirmCheckout(merchantReference)`: fetch the state from the provider, compare amount, currency and reference with the order, then `applyPurchase`. A difference credits nothing, raises `PAYMENT_PROVIDER_ERROR` and keeps the session open for review.

The row keeps the answer of the provider (`redirect_url`, `form_fields`), so a repeated request gets the same payment page. If our process died between the insert and the answer, the row has no address yet, and the repeat calls the provider again **with the same merchant reference**. There is never a second order for one key.

**Facts of a payment** are appended to `payment_events` (authorized, captured, settled, refunded, disputed …) with the amount and the time of the provider. The columns of `payments` are the current state built from them.

**`applyPurchase` in one transaction:**

```text
  1  lock the payment by (provider, provider key, transaction), or insert it
  2  append payment_events; move the state if the provider knows more than we do
  3  not captured and verified                  -> commit. A pending purchase (Google, bank transfer) is stored and credits nothing
  4  the credit of this payment exists          -> duplicate: true
  5  wallet.credit with key payment:{paymentId}, or the entitlement; copy withdrawal_waiver_at and _version from the order
  6  first-purchase offer: check again behind the wallet lock (BR-408)
  7  fiscal_receipts row PENDING; event payment.completed
```

`duplicate` means "the coins or the plan are there", not "the payment row is there". So a purchase that the app reports while it is still pending is credited later, when the webhook says that the money came, and it is credited once: the key, a unique index on the lot of a payment and one on its pass all say so. The client, the webhook and the polling job call the same method.

**Binding to an account.** Apple's `appAccountToken` and Stripe's `client_reference_id` carry `users.billing_uuid`, never the user id. Google gets `obfuscatedAccountId` = SHA-256 of that uuid (lower case, with hyphens) in hex, because Google asks for a one-way value of at most 64 characters. The database keeps it in `users.play_obfuscated_account_id`, so the account is found by an index. A purchase bound to another account is stored with `bound_user_mismatch` and is not credited silently.

**Sandbox purchases** are stored with `is_test` and credit test value to test accounts only (BR-802). For everybody else they are stored and give nothing, so a sandbox tester cannot watch on production.

**Freedom Pay** (BR-416). The signature of its callback is MD5 over the fields and a shared secret. `verifyCallback` checks it and takes nothing from the callback but the merchant reference. `fetchPurchase` then asks the status request, and only its amount, currency and reference count. If no callback comes, `billing.checkout-poll` asks until the order expires.

**Refund on the web** (BR-726). One transaction locks the payment, takes back the coins or the plan, writes the refund PENDING with our own `refund_reference` and finishes the approval. After the commit `billing.refund` calls the bank. Every run first asks for the state of the reference; it sends only when the bank does not know it, and never again while an answer is unknown. A clear refusal gives back what was taken. After 24 hours without an answer a person gets a reconciliation item. A provider without a refund API gets the method MANUAL: finance enters the reference of the bank. The database keeps the sum of all refunds of a payment within the captured amount, also for refunds that a store or bank reports and for two at the same time (BR-728).

**Disputes.** Bank gateways in Kyrgyzstan send a letter or a line in the settlement file, not a webhook. `finance.recordDispute` and `finance.closeDispute` write the same rows as a webhook would: the coins are taken once, also after a refund, and web purchases are closed until the dispute is.

### 11.2 Entitlements

`applySubscription` locks the `subscriptions` row, writes the fresh provider state, then calls `EntitlementsService.apply`, which locks the entitlement, updates it and appends an `entitlement_events` row.

| Provider state | Entitlement state | Plays premium |
|---|---|---|
| Active or trial | `ACTIVE` | yes |
| Payment failed, store grace or `grace_days` of the plan | `GRACE` | yes |
| Payment failed, on hold | `ON_HOLD` | no |
| Paused (Google Play) | `PAUSED` | no |
| Cancelled, period not over | `ACTIVE`, `auto_renew = false` | until `access_until` |
| Period over | `EXPIRED` | no |
| Refunded, charged back or revoked | `REFUNDED`, `REVOKED` | no |

**Renewals on a bank gateway** (BR-626). There is no subscription at the bank. `billing.renew` takes due rows (`next_charge_at`), charges the saved method with key `renewal:{subscriptionId}:{periodStart}`, and applies the same `SubscriptionTruth`. It charges exactly `renewal_amount_minor` in `renewal_currency`, the price that the buyer accepted, never the price list of today. Without an accepted price there is no charge, and the database refuses such a row. A failed charge moves to GRACE, sends a message and retries after `payments.gateway.retry_days`. An unknown answer (timeout) is never retried as a new charge: `billing.sync` asks for the state of that reference first.

**Change of plan on the web** (BR-613). *Upgrade:* a checkout with `replaces_subscription_id` and `extra_days`, computed by value. When the money is there, one transaction ends the old subscription as SUPERSEDED with its saved charge, starts the new one and moves `next_charge_at` by the extra days. If the old one ended or was refunded meanwhile, there are no extra days. *Downgrade:* only `next_plan_id` with its price and consent; `billing.renew` uses it at the period end. *Payment in GRACE or ON_HOLD for the same plan* pays the open period and gives RECOVERED. A second renewing web plan is refused. There are no free trials on the web: `trialDays` is 0 in the contract, because a trial there needs a limit per person that we cannot prove.

**Order of events does not matter.** Providers deliver late, twice and out of order. No handler applies the event's content. Each one fetches the current provider state and writes it under the row lock, so the last write is the newest truth.

### 11.3 Webhook intake

```ts
export interface WebhookHandler {
  readonly source: WebhookSource;
  status(providerKey?: string | null): IntegrationStatus;
  /** Over the exact received bytes. Throws WEBHOOK_SIGNATURE_INVALID. No database writes. */
  verify(req: WebhookRequest): Promise<VerifiedWebhook>;
  process(event: StoredWebhookEvent): Promise<'PROCESSED' | 'IGNORED'>;      // runs in the job, at least once
  /** A callback that proves nothing: an unsigned hint that only starts a poll, or the check of a new address. Answered, never stored. */
  acknowledge?(req: WebhookRequest): Promise<{ challenge?: string } | null>;
  reply?(event: VerifiedWebhook): RawReply;                                  // some gateways want signed XML
}
export interface WebhookRequest { rawBody: Buffer; headers: IncomingHttpHeaders; query: URLSearchParams; providerKey: string | null }
export interface VerifiedWebhook { providerKey: string; providerEventId: string; eventType: string | null; environment: StoreEnvironment | null; isTest: boolean }
```

1. Verify. On failure: security event `WEBHOOK_REJECTED`, 400, **nothing is stored**. Otherwise anyone could occupy a real event id with a forged body and block the real event.
2. In one transaction insert `webhook_events` with `ON CONFLICT DO NOTHING`, its state row and a `webhooks.process` job. A duplicate inserts nothing and still gets 200.
3. Answer `{ received: true }`. No provider call happens in the request.
4. The job locks the state row, calls `process`, and marks it. The worker retries; after the last attempt the state is `DEAD` and staff can replay it.

| Source | Verification | Event id | Truth |
|---|---|---|---|
| Stripe | `Stripe-Signature`, HMAC-SHA256 over `{t}.{raw}`, 5 min tolerance ([docs](https://docs.stripe.com/webhooks)) | `event.id` | API read of the object |
| Bank gateway, `POST /webhooks/payments/:providerKey` | The scheme of the gateway over the raw body, in its adapter. A weak scheme (MD5) is accepted only because the next column decides | transaction id and status | Status API of the gateway, compared with our order |
| Google Play RTDN | Pub/Sub push: Google-signed OIDC JWT; check audience, issuer and service account e-mail | Pub/Sub `messageId` | `purchases.subscriptionsv2.get`, `purchases.products.get` |
| App Store v2 | JWS certificate chain with Apple's server library | `notificationUUID` | App Store Server API |
| AdMob SSV | ECDSA P-256 over the raw query before `&signature=`, keys cached up to 24 h ([docs](https://developers.google.com/admob/android/ssv)) | `transaction_id` | The signed callback itself |
| AppLixir web (`APPLIXIR_SSV`) | Signed callback per its documentation, with account. `AWAITING_CONFIGURATION` | transaction id | The signed callback itself |
| Ad Manager web | The format is **UNVERIFIED** until a real callback was captured with an account. `AWAITING_CONFIGURATION` | - | - |
| Yandex web | Browser event only, no server proof: never opens content (BR-503) | - | - |
| Cloudflare Stream | `Webhook-Signature`, HMAC-SHA256 over `time.raw` | hash of the body | Stream API read |
| AI providers | Per adapter. Without a signature the callback is only a hint that triggers a poll, and is not stored | adapter | Adapter `poll` |
| E-mail provider | Per provider, when one is chosen | provider id | The signed event |

Webhooks can be lost, so `billing.reconcile` compares with provider lists every day: Stripe events, Google voided purchases, Apple notification history. Sources and limits are in [research/infrastructure.md](research/infrastructure.md), [research/payments-kyrgyzstan-2026-12.md](research/payments-kyrgyzstan-2026-12.md) and [research/ads-providers-2026-12.md](research/ads-providers-2026-12.md).

### 11.4 Finance: from captured to money on the account

```mermaid
flowchart LR
  P[payments: captured] --> S[provider_settlements and lines]
  S -->|matched by transaction id| P
  S --> B[bank_statement_lines]
  A[ad_revenue_daily: estimated, then confirmed] --> S
  E[expense_records] --> B
  B --> C[Cash flow]
  S -. difference .-> R[reconciliation_items]
  B -. unexplained .-> R
```

```ts
export class FinanceImportsService {
  /** Parses a file that passed the upload scan. All rows or none. The same file hash is refused twice. */
  import(user: UserActor, cmd: FinanceCreateImportRequest): Promise<{ importId: string }>;   // the request of the contract, a union by kind
}
export class SettlementsService {
  expectDue(now: Date): Promise<number>;                                  // EXPECTED rows and SETTLEMENT_OVERDUE by settlement_days
  match(tx: Tx, settlementId: string): Promise<{ matched: number; items: number }>;
}
export class OwnerReportsService {                                        // permission finance.report.read, reauth 'report', audited
  overview(query: FinanceOwnerOverviewQuery): Promise<OwnerOverview>; cashFlow(query: FinanceCashFlowQuery): Promise<CashFlow>;
}
```

Every figure carries its basis. `confirmed` and `estimated` are separate objects in the response types, so a client cannot add them by mistake (BR-890). `REVENUE`, `AD_REVENUE`, `CASH_FLOW`, `PROFITABILITY` and `OWNER_SUMMARY` exports need `finance.report.export`; the operational ones need `finance.operations.export`. XLSX and PDF are written by the job `admin.export`. The full reports, their download and their schedules belong to the owner and need a confirmation from the last 30 minutes; the role `finance` works with operations, settlements and reconciliation.

## 12. AI gateway

Business modules describe what they need. Only adapters know a provider.

### 12.1 Service

```ts
export class AiGatewayService {
  estimate(cmd: GenerationCommand): Promise<GenerationEstimate>;                       // model, cost or null, blocking reasons
  /** Writes the job and its dispatch. The same key returns the same job. Never calls a provider. */
  submit(tx: Tx, cmd: GenerationCommand): Promise<{ jobId: string; status: GenerationJobStatus; duplicate: boolean }>;
  cancel(tx: Tx, jobId: string, by: UserActor, reason: string): Promise<void>;
  retry(tx: Tx, jobId: string, by: UserActor, idempotencyKey: string): Promise<void>;   // BR-1228
  results(jobId: string): Promise<GenerationResultView[]>;
}
export interface GenerationCommand {
  taskType: AiTaskType; idempotencyKey: string; input: AiInput;
  prompt: { templateKey: string; variables: Record<string, string> } | null;
  subject: { projectId?: string; episodeId?: string; sceneId?: string; shotId?: string; characterId?: string; campaignId?: string };
  stageRunId?: string; localizationJobId?: string; qualityStage?: QualityStage;
  routing?: { mode?: RoutingMode; modelId?: string };
  forPublication: boolean; priority: number; maxCostMicrosUsd?: bigint;
  requestedBy: string | null; isTest: boolean;
}
export class AiRegistryService {
  candidates(taskType: AiTaskType, need: AiRequirements): Promise<AiModelView[]>;
  recordRating(modelId: string, rating: number): Promise<void>;
}
```

`AiInput` is a discriminated union on `taskType` with media passed as `assetId`, never as a URL. Each variant has a zod schema in `modules/ai/inputs/`.

### 12.2 Adapter

```ts
export interface AiAdapter {
  readonly key: string;                                                  // ai_providers.adapter_key
  readonly taskTypes: readonly AiTaskType[];
  readonly idempotentSubmit: boolean;                                    // false: an uncertain submit is never repeated
  problems(model: AiModelView, input: AiInput): string[];                // capability check beyond the registry columns
  units(model: AiModelView, input: AiInput): UsageUnit[] | null;         // null: price unknown
  submit(ctx: ProviderCall, model: AiModelView, input: ResolvedAiInput): Promise<SubmitResult>;
  poll(ctx: ProviderCall, providerRequestId: string): Promise<PollResult>;
  cancel?(ctx: ProviderCall, providerRequestId: string): Promise<void>;
  test(ctx: ProviderCall): Promise<{ ok: boolean; detail: string }>;      // free or minimal cost
}
export interface ProviderCall { baseUrl: string | null; credentials: Readonly<Record<string, string>>; idempotencyKey: string; signal: AbortSignal; http: SafeHttpClient }
export interface UsageUnit { unit: PriceUnit; quantity: number; conditionsKey: string }
export type SubmitResult = { kind: 'DONE'; output: ProviderOutput } | { kind: 'ACCEPTED'; providerRequestId: string; pollAfterMs: number };
export type PollResult = { kind: 'RUNNING'; progress: number | null; pollAfterMs: number } | { kind: 'DONE'; output: ProviderOutput } | { kind: 'NOT_FOUND' };
export interface ProviderOutput { files: { url?: string; bytes?: Buffer; contentType: string }[]; json?: unknown; usage: UsageUnit[] | null; costMicrosUsd: bigint | null; meta: Record<string, string> }
export class ProviderError extends Error { constructor(readonly errorClass: AiErrorClass, readonly code: string, readonly opts: { httpStatus?: number; retryAfterMs?: number; mayHaveBeenAccepted: boolean }) }
```

| Adapter | Provider | State without credentials |
|---|---|---|
| `anthropic` | Claude API for scripts, translation, review | `AWAITING_CONFIGURATION` |
| `comfyui` | Local ComfyUI: image, video, upscale | Needs `COMFYUI_URL`. Cost 0 |
| `character-engine` | Local service: face detection and embeddings | Needs `CHARACTER_ENGINE_URL`. Cost 0 |
| Paid video, voice, lip sync, music | Chosen per task in [RESEARCH_REPORT §4](RESEARCH_REPORT.md) | `AWAITING_CONFIGURATION`; built when the founder approves a provider |
| `dev-mock` | Deterministic placeholder files that say "TEST" | Only with `ENABLE_DEV_MOCK_PROVIDERS`, never in production. Results are `is_test` and cannot pass a gate |

Providers, models, prices and routing are **data** in the registry. Credentials are sealed in `provider_credentials` with AAD `provider:{id}:{field}`, opened only in `worker-ai`, and never returned by any route. Staff see a masked hint.

### 12.3 From request to result

```mermaid
stateDiagram-v2
  [*] --> PENDING_APPROVAL: estimate above threshold or unknown
  [*] --> BLOCKED_BUDGET: no budget
  [*] --> REJECTED_SAFETY: prompt check
  [*] --> QUEUED
  PENDING_APPROVAL --> QUEUED: approved
  BLOCKED_BUDGET --> QUEUED: budget set, requeued by a person
  QUEUED --> SUBMITTING: slot and reservation
  SUBMITTING --> RUNNING: accepted
  SUBMITTING --> SUCCEEDED: synchronous result
  RUNNING --> SUCCEEDED
  RUNNING --> QUEUED: retry or fallback allowed
  SUBMITTING --> QUEUED: not accepted, retry allowed
  RUNNING --> UNKNOWN_NEEDS_RECONCILE: no reliable status
  SUBMITTING --> UNKNOWN_NEEDS_RECONCILE
  RUNNING --> FAILED_NEEDS_REVIEW: attempts used or not retryable
  UNKNOWN_NEEDS_RECONCILE --> SUCCEEDED: provider confirms
  UNKNOWN_NEEDS_RECONCILE --> FAILED_NEEDS_REVIEW: a person decides
  FAILED_NEEDS_REVIEW --> QUEUED: manual retry
```

`CANCELLED` can follow any state that is not final.

```text
submit(tx, cmd):
  same idempotency_key -> return that job
  flag ai_generation, user quotas (jobs today, concurrent jobs), prompt safety (12.5)
  model = route(cmd); estimate = sum(units x price)                       -- null when a price is unknown
  status = REJECTED_SAFETY | PENDING_APPROVAL | BLOCKED_BUDGET | QUEUED
  INSERT generation_jobs; if QUEUED: enqueue ai.dispatch (singletonKey = job id)

ai.dispatch(jobId):                                                        -- worker-ai
  tx1: lock the job; if not QUEUED or cancel requested: stop
       take a model slot: advisory lock on the model, in-flight < max_concurrency, submits in the last minute < rpm
         no slot -> enqueue again later, the attempt counter does not change                               -- BR-1209
       reserve: for each budget of the job, in scope_key order:
         UPDATE ai_budgets SET reserved = reserved + r WHERE id = ? AND limit - spent - reserved >= r
         any row count 0 -> roll back, status BLOCKED_BUDGET
       INSERT generation_attempts(SUBMITTING, provider_idempotency_key = jobId:attemptNo); job = SUBMITTING
  call adapter.submit, outside any transaction, with AbortSignal at the wall time
  tx2: ACCEPTED -> attempt SUBMITTED, job RUNNING, enqueue ai.poll at pollAfterMs
       DONE     -> finish (below)
       error    -> handle by class
  a redelivered dispatch that finds its own attempt in SUBMITTING without a provider id:
       adapter.idempotentSubmit ? repeat with the same key : attempt UNKNOWN, enqueue ai.reconcile         -- BR-1226

ai.poll(attemptId): one status read; RUNNING -> next poll; DONE -> finish; wall time passed -> ai.reconcile
finish (queue ai.import): copy files into quarantine, validate and scan, then in one transaction:
       generation_results, generation_cost_lines, settle reservations, circuit counters,
       outbox ai.job.finished, job SUCCEEDED
```

- `ai.poll` jobs are short, so a 20-minute video occupies a provider slot but not a worker.
- Retry, fallback and cost limits follow BR-1220 to BR-1232. The database also refuses more attempts than allowed, a cap above twice the estimate and an attempt after cancellation.
- `CONTENT_REJECTED` never goes to another model. Routing around a safety refusal is forbidden.
- **Every attempt that a provider may bill writes a cost line**, failed ones included. Its `source` says whether the figure was reported, metered or estimated. `ai.costs-reconcile` compares with provider invoices where an API exists.
- Crash between `submit` and `tx2` is the dangerous case. It ends in `UNKNOWN_NEEDS_RECONCILE`, never in a second paid call.

### 12.4 Routing and circuit breaker

1. **Filters:** task type, enabled and not deprecated, provider `ACTIVE`, capability, inputs, language, 9:16, duration, region, commercial terms for publishable work (checked within 180 days), circuit not open, budget reservable.
2. **Pinned model** of the active configuration (project first, then platform) if it passes the filters.
3. Otherwise the **score** of BR-1240 with the weights of the routing mode.
4. **Fallback list** from `ai_configuration_fallbacks`, used only after transient or capacity errors.

`ai_model_circuits` holds one row per model, updated with a conditional `UPDATE`, so all workers share one circuit. Open and half-open rules are BR-1230; one probe is let through by `UPDATE … WHERE state = 'OPEN' AND half_open_at <= now()`.

A null estimate never means zero. The job waits for approval with an explicit cap (BR-1202). The platform budget starts at 0, so nothing paid can run until the founder sets one.

### 12.5 Prompt safety and injection boundaries

| Boundary | Rule |
|---|---|
| Our text and foreign text | Templates come from `prompt_template_versions`. Story text, uploads, comments and transcripts go into delimited data blocks, never into the system part |
| Model output | Parsed with a zod schema or refused. Output is data: it never selects a tool, a URL, a price, a permission or a gate decision |
| Model rights | Model calls have no tools, no credentials and no database access. A result becomes an artifact in state DRAFT |
| Agents | The marketing and production agents (18.3) are pipeline stages with typed input and output. They propose, people decide |
| Content rules | `PromptSafetyService.check()` blocks real names, protected franchises and any sexual content with minors before submission (BR-1330 to 1334). Visual prompts state adult age |
| Output check | Images and video pass a `SAFETY_CLASSIFICATION` job before G4. Until a classifier is configured, the state stays `PENDING` and a person decides |

## 13. Production pipeline and gates

### 13.1 Model

Every stage run is a row in `production_stage_runs`, keyed by `(stage, subject_key, attempt)`. At most one attempt of a subject runs at a time (partial unique index). The row stores the **content hashes of its inputs**, its outputs and a checkpoint. Queues carry only ids, so a lost queue never loses the state of a production.

A content hash is `sha256(canonicalJson(meaningful fields))`, computed by the kernel helper `contentHash(value)`. Time stamps, ids of rows and review notes are excluded.

### 13.2 Stage engine

```ts
export interface StageHandler {
  readonly stage: ProductionStage;
  readonly gates: readonly ProductionGate[];                                         // must be approved for the current input hashes
  inputs(subject: StageSubject): Promise<ArtifactRef[]>;
  start(tx: Tx, run: StageRunView): Promise<StageOutcome>;                           // enqueues AI or render jobs, never waits
  onChild(tx: Tx, run: StageRunView, child: ChildResult): Promise<StageOutcome>;     // called by ai.job.finished and render.finished
}
export interface StageSubject { projectId: string; episodeId: string | null; key: string }          // key: 'episode:{id}', 'scene:{id}', 'character:{id}'
export type StageOutcome = { kind: 'WAITING'; checkpoint: Prisma.InputJsonObject } | { kind: 'DONE'; outputs: ArtifactRef[] } | { kind: 'FAILED'; code: string; message: string };
export interface StartStageCommand { stage: ProductionStage; subject: StageSubject; requestedBy: string; idempotencyKey: string }
```

`PipelineService.start` locks the subject, refuses with `GATE_NOT_PASSED {gate}`, and reuses a `SUCCEEDED` run whose input hashes did not change (BR-1006). Resume starts only what is failed, missing or stale.

| Stage | Handler | Gate before it | Output |
|---|---|---|---|
| `SERIES_IDEA` to `SCREENPLAY` | `studio` | - | Story Bible version, script version |
| `SCRIPT_APPROVAL` | people | - | **G1** on the script version |
| `CHARACTER_DESIGN` | `characters` | - | Identity version with references, voice |
| `CHARACTER_APPROVAL` | people | - | **G2** on identity and voice; identity LOCKED |
| `SCENE_BREAKDOWN`, `SHOT_PROMPTS` | `studio` | G1 | Scenes, shots, dialogue lines |
| `STORYBOARD` | `studio` | G1 | Storyboard; **G3** when the project uses it |
| `VIDEO_GENERATION` | `studio`, steered by `QualityService.next` (15.1) | G1, G2 of every character in the scene, G3 if used | Selected result per shot; **G4** per scene |
| `VOICE_GENERATION`, `AUDIO_MIXING` | `studio` | G1, G2 | Lines, stems, original mix |
| `LIP_SYNC` | `studio` for the original, `localization` for other languages | G4 | New scene result. It needs G4 again for the original; G7 covers other languages |
| `VIDEO_ASSEMBLY` | `studio` via `media` | G4 of all scenes | Episode master, HLS |
| `QUALITY_CONTROL` | `quality` via `media` | - | **G5**, set by the system |
| `LOCALIZATION` | `localization` | G1 | Tracks; **G7** per language |
| `FILM_BRANDING` | `branding` | G1 | Kit **M1**, assets **M2** |
| `MARKETING_CAMPAIGN` | `marketing` | G5, M1 | Campaign **M3**, posts **M4** |
| `ADMIN_APPROVAL` | people | G5, G6, G7 of the original language | **G8** |
| `PUBLICATION` | `studio` → `CatalogService.transitionEpisode` | BR-1001 set | Published episode |

### 13.3 Gates

`GatesService.decide` runs in one transaction: lock the artifact → recompute its hash → refuse when it differs from the hash the reviewer saw (`VERSION_CONFLICT`) → refuse self-approval unless `studio.allow_self_approval` is on (`SELF_APPROVAL_FORBIDDEN`); with the setting on, the record is flagged → insert `gate_approvals` → audit → `gate.decided`.

`isApproved` is true only when the newest decision for the artifact is `APPROVED`, is not invalidated, and has **the current hash**.

`artifactChanged` is called by every service that edits an artifact, in the same transaction. It invalidates the approvals, marks stage runs with the old input hash `STALE`, and calls each `ArtifactDependants`, which marks its own rows and returns them, so the change spreads before the commit:

| Changed | Becomes stale |
|---|---|
| Script version | Scenes whose own text hash changed, then storyboard, prompts, voice lines and translations of those scenes |
| Character identity | Scenes and promo assets with that character |
| Scene result | Episode assembly, QC, G5 |
| Episode master | G5, G8, clips and trailers cut from it |
| Glossary or source line | Translations of that line |
| Brand kit | Brand assets and posts that use it |

Nothing stale is regenerated automatically. The studio shows the cost first and a person starts it.

**Publication.** `studio-core` and `studio` register `PublicationChecks`, and `catalog` asks `media` for missing tracks and failed QC. All run at submission, at G8, and again inside the publishing transaction, so a scheduled episode that lost an approval ends in `SCHEDULE_FAILED` instead of going live. Uploaded episodes need G5, G6 and G8 only.

## 14. Character identity

```ts
export class CharactersService {
  lockedIdentity(characterId: string): Promise<LockedIdentity>;                        // GATE_NOT_PASSED {gate: G2} when none
  /** References, profile text, negative prompt, outfit and provider handles for one scene. The only source of character prompts. */
  identityPack(members: readonly { characterId: string; outfitId: string | null }[]): Promise<IdentityPack[]>;
  transition(tx: Tx, identityVersionId: string, to: IdentityState, by: UserActor, reason: string | null): Promise<void>;
  /** Queues identity checks of a generated asset and stores one row per character, method and frame. */
  check(tx: Tx, cmd: { assetId: string; sceneId: string | null; shotId: string | null; generationResultId: string | null; characterIds: string[] }): Promise<void>;
  verdict(generationResultId: string): Promise<{ result: QcResult | 'NEEDS_HUMAN'; deviations: string[] }>;
  voiceFor(characterId: string, languageCode: string): Promise<VoiceView>;             // CONSENT_RECORD_REQUIRED
}
```

- **Identity** is the face, body, age and voice. **Continuity** (hair styling, wardrobe, injuries, props, emotion) belongs to the scene (UR-04). Prompts combine both, so a costume change never touches the identity.
- A `LOCKED` version is frozen by trigger. A change is a new version with a reason, a new G2, and supersession of the old one in one transaction. Scenes of that character become stale.
- `scene_characters.identity_version_id` records the version a scene uses, and it is part of the input hash of every generation of that scene. `identityPack` refuses a version that is not locked, except for the character's own design stage.
- **Consistency check** after each shot: sample frames → detect faces → compare embeddings with the canonical references → store scores. Embeddings come from the `character-engine` service through the `ai` gateway (`IDENTITY_CHECK`), so the method can be replaced.
- **No invented thresholds.** `identity.thresholds` is empty until it is calibrated on the acceptance series. Without a threshold the verdict is `NEEDS_HUMAN` (UR-02).
- Characters are original adults. `age_years` is required to lock, and prompts always state it. A likeness of a real person needs a release record, enforced by a CHECK.
- Local engines listen on loopback or a private network, have no internet access and hold no credentials.

## 15. Quality director and model evaluation

### 15.1 Director pipeline

```ts
export class QualityService {
  review(tx: Tx, cmd: { subject: { type: QualitySubject; id: string }; stage: QualityStage; generationResultId: string | null }): Promise<void>;  // queues a model review
  recordHuman(tx: Tx, cmd: HumanReviewCommand, by: UserActor): Promise<void>;
  next(shot: { id: string; stage: QualityStage; regenerations: number }): Promise<DirectorDecision>;
}
export type DirectorDecision =
  | { action: 'REGENERATE'; stage: QualityStage; notes: string[] } | { action: 'PROMOTE'; to: QualityStage }
  | { action: 'ASK_HUMAN'; reason: string } | { action: 'ACCEPT'; generationResultId: string };
```

```mermaid
flowchart LR
  D[DRAFT: economy model, low resolution] --> R[DIRECTOR_REVIEW: rubric, identity check]
  R -->|fails, budget and attempts left| D
  R -->|unclear or limit reached| H[Person decides]
  R -->|passes| P[PREMIUM: best model for the task]
  H --> P
  P --> T[TECHNICAL_QA: measured checks]
  T -->|fails| H
  T --> M[MASTERING: grade, upscale, loudness]
  M --> G4[G4 approval by the producer]
```

- A review is a set of scores per rubric criterion, with time codes. The rubric is versioned data, shared by the model reviewer and people.
- The director may start at most `quality.auto_regen_max` regenerations per shot and stage, inside the job cost cap and the budgets. A premium render needs `quality.premium.start`, because it is where money is spent.
- **A model never approves.** Its verdict can stop, retry or escalate. G4 is a person's decision.
- `TECHNICAL_QA` uses measurements from `media` (decode, black and frozen frames, sync, loudness), never a model's opinion.

### 15.2 Model evaluation

A published `benchmark_suite` holds fixed prompts, reference assets and a rubric, and cannot change afterwards. A run sends every prompt of the suite to one model through the gateway, so cost, latency and failures are measured by the same code as production. Human ratings are blind: the rater sees no model name.

`model_recommendations` are computed per task and routing mode from runs of the same suite version, with the compared runs stored as evidence. A recommendation changes nothing until a person with `ai.registry.edit` accepts it, which updates `ai_configurations`. A dated report is an export of the run. Runs cost money on paid models, so they use the same budgets and approvals as production.

## 16. Localization

| Step | Work | Result |
|---|---|---|
| 1 | Source lines from the approved script with speaker and timing. Uploaded video: `STT` first, corrected by a person | `dialogue_lines` |
| 2 | Translate in scene batches with the glossary, speaker, emotion and slot length | `translations`, `LineTranslationStatus` |
| 3 | Fit: estimate spoken length. Above 115 % of the slot, ask for a shorter variant | New translation version |
| 4 | Voice per line with the voice the character has in this language. No voice with rights for the language means `CONSENT_RECORD_REQUIRED` | Line audio |
| 5 | Mix: dialogue plus the language-free stems (music, effects, ambience) | Audio track version, `GENERATING` |
| 6 | Subtitles from lines and real timing; one cue per line; reading speed limit | Subtitle track version |
| 7 | Optional lip sync, per language and series | New scene results, new video asset |
| 8 | QC of BR-1106 → `IN_REVIEW` | `qc_reports` |
| 9 | A person approves (G7) → `PUBLISHED` | Track appears in the next master playlist |

- **One video, many tracks.** A new language adds an audio rendition and a subtitle file. The video is encoded again only for lip sync. This needs separate stems, so `AUDIO_MIXING` always stores dialogue, music and effects as separate masters.
- Adding a language later is one `LocalizationService.request`; nothing else is regenerated.
- Auto-publish exists only as a row in `localization_auto_publish_policies`, per series, language and track type. It needs a second approver, ends after 90 days and is impossible for 18+.
- Right-to-left languages, number formats and labels are the client's work (`languages.direction`). Content languages and interface languages are separate lists.

## 17. Media pipeline

```mermaid
flowchart LR
  U[Upload parts] --> Q[(quarantine)]
  A[AI output] --> Q
  Q --> S[media.scan: type, malware, ffprobe, full decode]
  S -->|clean| M[(masters, by hash)]
  S -->|bad| X[REJECTED or INFECTED]
  M --> E[media.render: assembly, mix, loudness]
  E --> H[media.render: HLS video, audio per language, subtitles, thumbnails]
  H --> C[media.render: QC analysis] --> R[(media)]
```

**Package.** One video ladder without audio, one audio rendition per language, one WebVTT file per language.

| Part | Value |
|---|---|
| Video | H.264; 1080×1920 at 4.5, 720×1280 at 2.5, 540×960 at 1.3 and 360×640 at 0.6 Mbps |
| Segments | fMP4, 4 s, closed GOP of 2 s, the same boundaries in all renditions |
| Audio | AAC-LC stereo 128 kbps, 48 kHz, one playlist per language |
| Loudness | −16 LUFS ±1, true peak ≤ −1 dBTP, two passes of `loudnorm` |
| Subtitles | WebVTT, as an HLS subtitle playlist and as a plain file |
| Thumbnails | Sprite sheets with a WebVTT index |
| Keys | `e/{episodeId}/{v\|a\|s\|t}/{assetOrTrackId}/…`, never overwritten |

Exact commands, sources and the device test list are in [research/infrastructure.md §5](research/infrastructure.md) and follow the [Apple HLS authoring specification](https://developer.apple.com/documentation/http-live-streaming/hls-authoring-specification-for-apple-devices). Subtitle timing with `X-TIMESTAMP-MAP` on all players is UNVERIFIED and part of that test list.

Rules for `media.render`:

1. `RenderService.enqueue` inserts a `render_jobs` row and the queue job in one transaction. The idempotency key contains the input hash, so equal work runs once.
2. The worker claims the row with `UPDATE … WHERE status = 'QUEUED'`. `media.sweep` gives the job of a dead worker back to the queue within `max_attempts`: after 3 minutes of silence, or after 45 seconds when its process is gone from this computer. A process that ends in order stops its renders at once and gives them back without using up an attempt.
3. FFmpeg gets arguments as an array, never through a shell. File names are our own. Only local files are opened (`-protocol_whitelist file,pipe`). Time, memory and output size are limited, and the process is killed when the job is cancelled or expires.
4. Output goes to a temporary directory, is validated, and is uploaded. The last step is one transaction that sets the `video_assets` or track row to `READY`. A half-written package is never visible.
5. Validation: packet counts, a keyframe at each segment start, equal target durations, duration within one frame of the master, loudness measured on the result.

**Drivers.** `StreamDriver` has `LOCAL_HLS`, `R2_HLS` and `CLOUDFLARE_STREAM`. The first two share all code and differ only in storage and gate. The stream adapter uploads the master and adds language tracks through the Stream API. D-008 names Stream for production. Research recommends self-packaged HLS on R2, mainly for cost and language control. This is an open decision for the founder; the code supports both.

## 18. SEO, branding and marketing

### 18.1 SEO

- The web app renders public pages on the server from `catalog` and `seo` routes. `SeoService` owns title, description, canonical path, `hreflang` set, robots flag and structured data facts, stored in `seo_pages` with the hash of the source text.
- **Index gate:** published, human-reviewed text in that locale, not thin, not 18+ (UR-10). Staff can force `noindex`, never `index`.
- Catalog changes call `seo.touch`, which queues `seo.refresh`. Slug changes write `slug_redirects` by trigger; the web app answers 308.
- Sitemaps are built from a partial index and split at 50,000 URLs, the [protocol limit](https://www.sitemaps.org/protocol.html).
- AI can draft metadata. It stays a draft until a person approves it.

### 18.2 Branding

`brand_kits` hold versions (`M1`) of logo, colours, type and rules: one corporate kit and one per production. `brand_assets` (posters, title cards, thumbnails, trailers, clips) are `M2`. `BrandingService.generate` builds prompts only from the approved kit and locked identity versions (UR-05), so a promo image cannot show an unrelated face. Typography is composed by our renderer on top of the generated picture, because image models do not spell reliably in 16 languages. Export sizes are data.

### 18.3 Marketing

The 12 marketing roles of brief 5 are not 12 services. Each is a prompt template with typed input and output, run as a step of one campaign (`CAMPAIGN_STEPS` in the contract). The engine is the same as in section 13.

| Rule | Enforced by |
|---|---|
| Nothing is posted without M4 on the exact content hash, or a live automation grant | Trigger on `marketing_post_variants` |
| Automation is per account, limited in posts per day and in days | `marketing_automation_grants`, owner with re-authentication |
| Posting uses official APIs only. Without credentials the result is a downloadable package and `markPostPublished` | Adapter state `AWAITING_CONFIGURATION` |
| A post is sent once | `marketing.publish` claims the variant (`SCHEDULED → PUBLISHING`); an unclear answer waits for a person and is not repeated |
| No ad buying | There is no route or adapter for it. Spend is recorded from invoices (UR-13) |
| Links go only to our own paths | Checked at creation and at `/go/{code}` (UR-14) |
| No invented numbers | Metrics come from APIs or imports and carry their source and time. Missing data is shown as missing |

```ts
export interface SocialPublisher {                        // InstagramPublisher, YouTubePublisher, TikTokPublisher
  readonly platform: SocialPlatform;
  status(accountId: string): Promise<IntegrationStatus>;
  publish(account: SocialAccountView, post: PostPayload): Promise<{ externalPostId: string; externalUrl: string | null }>;
  metrics(account: SocialAccountView, externalPostIds: string[]): Promise<SocialMetric[]>;
}
```

**Attribution** is last campaign click before registration, within the window (UR-08). `/go/{code}` writes a touch with a random visitor key, only with consent. `user.registered` and `payment.completed` create conversions. Experiments assign by `hash(experimentId, subjectKey)`, so assignment needs no write.

## 19. Jobs

pg-boss 10 on the application database. `jobs.registry.ts` in the kernel is the single definition of every queue: payload type, role, policy, concurrency, limits. `npm run jobs:ensure` creates the queues and runs pg-boss migrations at deploy. `api` starts pg-boss with `supervise: false, schedule: false, migrate: false`.

Priority is 0 (first) to 9 on our scale. *Dedupe* names the deterministic id or the singleton key.

| Queue | Role | Concurrency | Priority | Timeout | Retries, backoff | Dedupe |
|---|---|---|---|---|---|---|
| `events.handle` | scheduler | 10 | 2 | 60 s | 8, exp. from 10 s | `{eventId}:{subscriberId}` |
| `webhooks.process` | scheduler | 5 | 0 | 60 s | 8, exp. from 15 s | `{webhookEventId}` |
| `mail.send` | scheduler | 3 | 1 | 60 s | 5, exp. from 30 s | `{emailId}` |
| `notifications.deliver` | scheduler | 5 | 4 | 60 s | 5, exp. from 30 s | `{deliveryId}` |
| `notifications.fan-out` | scheduler | 1 | 5 | 5 min | 3 | `{sourceId}:{page}` |
| `wallet.removal-refund` | scheduler | 1 | 2 | 5 min | 8, exp. from 30 s | `{episodeId}:{page}` |
| `billing.sync` | scheduler | 3 | 1 | 60 s | 8, exp. from 30 s | short, `{store}:{transactionId}` |
| `billing.checkout-poll` | scheduler | 3 | 1 | 60 s | 5, exp. from 30 s | short, `{checkoutSessionId}` |
| `billing.renew` | scheduler | 2 | 1 | 2 min | **0**, the next cron run checks the state first | singleton, `{subscriptionId}` |
| `billing.refund` | scheduler | 2 | 1 | 2 min | 8, exp. from 60 s; every run asks for the state first | singleton, `{refundId}` |
| `billing.receipt` | scheduler | 2 | 4 | 60 s | 8, exp. from 60 s | `{receiptId}` |
| `ads.verify` | scheduler | 3 | 1 | 60 s | 5, exp. from 10 s | `{adSessionId}` |
| `finance.import` | scheduler | 1 | 5 | 10 min | 3 | `{importId}` |
| `admin.export` | scheduler | 1 | 5 | 15 min | 3 | `{exportId}` |
| `catalog.publish-due` | scheduler | 1 | 0 | 2 min | 5 | cron |
| `search.reindex` | scheduler | 2 | 6 | 60 s | 5 | short, `{seriesId}` |
| `seo.refresh` | scheduler | 2 | 6 | 60 s | 5 | short, `{entityType}:{key}` |
| `marketing.publish` | scheduler | 2 | 4 | 5 min | **0** | `{variantId}:{slot}` |
| `users.export`, `users.erase` | scheduler | 1 | 6 | 15 min | 5 | `{requestId}` |
| `media.scan` | worker-media | 2 | 1 | 10 min | 3 | `{assetId}` |
| `media.render` | worker-media | 1 | from the row | 60 min | by `render_jobs.max_attempts` | `{renderJobId}:{attempt}` |
| `media.purge` | worker-media | 1 | 0 | 5 min | 8 | `{assetId}` |
| `ai.dispatch` | worker-ai | 4 | from the row | 10 min | 3 (crash only) | short, `{jobId}` |
| `ai.poll` | worker-ai | 8 | 3 | 60 s | 3 | `{attemptId}:{n}` |
| `ai.import` | worker-ai | 2 | 2 | 10 min | 5 | `{attemptId}` |
| `ai.reconcile` | worker-ai | 1 | 5 | 60 s | 5 | short, `{attemptId}` |
| `studio.stage` | worker-ai | 4 | 3 | 60 s | 5 | singleton, `{subjectKey}` |
| `localization.step` | worker-ai | 4 | 4 | 60 s | 5 | singleton, `{localizationJobId}` |
| `system.dead-letter` | scheduler | 1 | 1 | 60 s | 10 | - |

Cron, started by `scheduler`, UTC. Each task is a queue of the same name with the `short` policy, concurrency 1 and 3 retries unless the table above says otherwise. The role of the prefix consumes it.

| When | Task |
|---|---|
| Every minute | `catalog.publish-due`, `notifications.schedule-due`, `marketing.schedule-due`, `billing.checkout-due` (open sessions, with growing distance) |
| Every 5 min | `wallet.expire-lots`, `access.expire-entitlements`, `ads.expire-attempts` (attempts without proof; not while a stored callback for them waits; the end of an unlock needs no job), `rights.expire`, `ai.sweep` (lost polls, expired reservations), `media.sweep` (abandoned uploads, dead workers; also 50 seconds after a start) |
| Hourly | `billing.renew-due`, `admin.report-schedules`, `wallet.reconcile`, `ai.model-stats`, `analytics.rollup` (title and episode statistics), `discovery.counters` |
| Daily | `wallet.reconcile-full`, `audit.verify-chain`, `billing.reconcile`, `ai.costs-reconcile`, `ads.revenue-import` (estimates of yesterday, confirmation of finalized days), `ads.counter-check` (`app_reward_counter_breaks`), `finance.settlements-due`, `retention.purge`, `rights.warn`, `users.delete-due`, `seo.performance-import` |

**Dead letters.** Every queue points to `system.dead-letter`. Its handler writes a `dead_letter_jobs` row with the original queue and payload, and raises an alert. Nothing is replayed automatically. A person replays or discards it with a reason.

**Retry rules.** Retries are only for handlers that are safe to repeat, which is every handler above. `marketing.publish` has none, because a lost answer after posting must not create a second post. Paid AI submits are protected by the attempt row, not by the queue setting, and refunds by asking for the state of the reference first.

**Fan-out.** New-episode notifications go out in pages of 500 recipients. Each page is a job that enqueues the next one, so a large series cannot block the queue.

## 20. Security model

Chapters are those of [OWASP ASVS 5.0.0](https://github.com/OWASP/ASVS/tree/v5.0.0/5.0/en). Target: level 2, and level 3 for wallet, payments and staff access.

### 20.1 Controls by chapter

| ASVS | Control here | Where |
|---|---|---|
| V1 Encoding, V2 Validation | Strict zod schemas for all input. No raw SQL with string building; `$queryRaw` templates only. Server-side prices, rewards and state machines | kernel, services, CHECKs |
| V3 Web frontend | CSP with nonces and no inline script, HSTS, `frame-ancestors 'none'`, `SameSite=Lax` httpOnly cookies, session-bound CSRF token. User text is rendered as text | web, kernel |
| V4 API | One route table, deny by default, body limit 1 MB, unknown fields refused, CORS allow-list | kernel |
| V5 File handling | Section 20.4 | media |
| V6 Authentication | Argon2id, at least 19 MiB, 2 iterations, parallelism 1 ([OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)). Delay after 5 failures per account and IP, counted in PostgreSQL. Same message and timing for unknown accounts. TOTP required for staff; seeds encrypted; codes single-use. A fresh confirmation for money settings (5 min) and for the full financial reports (30 min) | auth |
| V7 Sessions | Access token 15 min. Opaque refresh token, stored hashed, rotated on each use. Session list, revocation, device limit of the plan. Staff sessions are shorter (ROLE-003) | auth |
| V8 Authorization | Permission keys with `own` and `any` scope; owner-only keys that no other role can receive; ownership checked in the service; access resolver; four-eyes, or a flagged owner decision; no self-dealing | kernel, approvals, access |
| V9 Tokens | Access and playback tokens have separate secrets, a fixed algorithm, `aud`, `exp` and `jti` | auth, playback |
| V10 OAuth | Google and Apple ID tokens: signature, issuer, audience, nonce. Accounts link only to a verified e-mail and after sign-in | auth |
| V11 Cryptography | AES-256-GCM with AAD and key version. Random tokens have 256 bits. Constant-time comparison | kernel |
| V12 Communication | TLS at the edge and to the origin; the origin accepts only the edge; database with TLS | infrastructure |
| V13 Configuration | Validated at start. Production refuses `PROCESS_ROLE=all`, mock providers, insecure cookies, a missing malware scanner and development secrets | config |
| V14 Data protection | Secrets and tokens redacted in logs. IP addresses only as HMAC. Export, deletion and retention jobs. `is_test` separated from real figures | users, analytics |
| V15 Architecture | Module layers, single writer per table, locks before checks, dependency audit and lock file in CI | this file, CI |
| V16 Logging | `security_events`, hash-chained `audit_logs`, request ids, alerts | kernel |
| V17 WebRTC | Not used | - |

**Refresh rotation.** Using a refresh token marks it as replaced and issues a new one. A lost response or two tabs can send a replaced token again in normal use. If that happens within 10 seconds, from the same device, and the successor was never used, the caller gets that same successor again: its value is derived from the replaced token with an HMAC, so all tabs end with one token whichever answer arrives last. Any other reuse revokes the whole session and raises `REFRESH_TOKEN_REUSED`. Clients send one refresh at a time.

### 20.2 Rate limits

Classes and numbers are `RATE_LIMITS` in `packages/contracts/src/route.ts`. The key is the actor or the hashed IP, as the class says, and a class counts per route: sign-in and registration are both of the class `auth` and still have separate counters, and 2,000 new guests fit into 15 minutes behind one address. Before it stands one limit over all routes (`THROTTLE_LIMIT`): per person or guest, and per address only for callers nobody knows, because a mobile network puts thousands of viewers behind one address. Callbacks of providers have only the limit of their class. A refresh counts per token.

Public pages are rendered by our web server, so all visitors would share its address. That server sends `X-Web-Server-Token` with public `GET` calls (`WEB_SERVER_TOKEN`, the same secret on both sides), and the API does not limit them; it also caches the answers for 60 s. Calls for one visitor forward the address of that visitor and are limited as usual. The store is per process until `CACHE_DRIVER=redis`, so with N `api` processes the real limit is up to N times higher. The edge adds its own limit per IP. Limits with money or account value are domain rules, counted in PostgreSQL under a lock: sign-in delay, promo code attempts, the daily limit of rewarded unlocks, ad caps, daily earn cap, AI quotas.

### 20.3 SSRF guard

`SafeHttpClient` is required for every URL that came from outside: provider result files, image imports, feeds.

1. `https` only, no credentials in the URL, port 443, host in the caller's `allowedHosts`.
2. Resolve the name. Refuse if **any** address is loopback, private, link-local, unique-local, multicast, reserved, a metadata address, or an IPv4-mapped form of these.
3. Connect to the address that was checked, so a second DNS answer cannot change it.
4. At most 3 redirects, each checked from step 1. Headers with secrets are not sent to another host.
5. Limits on time, size and content type. Responses stream to `quarantine`, never to memory.

Local engines (`COMFYUI_URL`, `CHARACTER_ENGINE_URL`) come from configuration and use a separate client that can reach only those two addresses.

### 20.4 Upload scanning

Uploads and provider output go to `quarantine` and stay unusable until `READY`. `media.scan` checks the size and SHA-256, the real type from the content, the malware scanner, and a full decode with a time limit. Images are re-encoded, which removes metadata and hidden payloads. SVG and archives are refused. Each scan writes an `upload_scans` row; the database refuses `READY` for an infected file. `MALWARE_SCANNER=none` marks files `SKIPPED` and is allowed only outside production. Files are always served from the media host, with `nosniff`, never from the site's own origin.

### 20.5 Secrets

| Secret | Place | Rotation |
|---|---|---|
| Application keys | Environment of the process, from the host's secret store | Restart; `*_PREVIOUS` accepted during the change |
| Provider credentials | `provider_credentials`, sealed | New row, old one revoked. `key_version` selects the master key |
| Payment, store and ad network credentials | `integration_credentials`, sealed (4.9) | New version, old one revoked |
| Social account tokens | `social_accounts`, sealed the same way | On refresh |
| TOTP seeds | `users`, sealed | On enrolment |
| Webhook secrets of other services | Environment | Two values during a change |

The integration page shows status and a masked hint. No route returns a secret.

### 20.6 Threats worth naming

| Threat | Answer |
|---|---|
| Shared playback link | Token is bound to one session and episode and lives 10 min; stream lease limits use; no DRM at launch, so a paying user can still extract segments (accepted) |
| Two parallel unlocks or claims | Wallet row lock, unique keys, deferred reconciliation triggers |
| A refund, a dispute and a credit of one payment at the same moment | Lock on the payment row first; the database refuses more coins back than were credited and more money back than was paid |
| Two colleagues split a large gift | Sums per person and per staff member behind `app_lock_four_eyes` (BR-853) |
| A purchase in the sandbox of a store used on production | Test value only for test accounts, in the resolver and in the database |
| Forged webhook or payment callback | Signature before storage; the API of the provider is the truth; amount, currency and reference must equal our order |
| Forged ad view | Unlock only after a signed server callback. A web network without one can never be activated for unlocks |
| More than 15 unlocks by parallel devices, replay, clock or time zone tricks | Lock per account, conditional update, CHECK, and one unique slot per unlock. Server time only (9.4) |
| Compromised staff account reaches money settings | Owner-only keys, fresh re-authentication, alert to all owners, owner accounts changeable only by an owner (BR-860) |
| Staff member enriches an account | Approval by the owner, self-target refusal, amount CHECK, hash-chained audit |
| Compromised `worker-ai` | Own database role without rights on wallet, payment and session tables; egress only to configured hosts |
| Prompt injection from scripts or comments | Section 12.5 |
| Feeding the audit log out of order | Global lock, hash chain, daily verification |

## 21. Observability

- **Logs:** pino JSON with `requestId`, `jobId`, module, actor id and role. Redacted: authorization, cookies, tokens, playback token segment, e-mail, credentials.
- **Errors:** Sentry in all apps, only when `SENTRY_DSN` is set.
- **Metrics and traces:** OpenTelemetry behind `MetricsService`, off without an endpoint. Labels have few values: route id, queue, provider, model. Never user or episode ids.
- **Product events** (`analytics_events`) are a separate system with consent rules. They are not monitoring.
- `/health/live` says the process runs. `/health/ready` checks the database and, per role, storage, the queue connection and FFmpeg.

| Alert | Condition |
|---|---|
| Wallet or audit integrity | Any reconciliation item or chain break. Page at once |
| Playback | Token p95 above 100 ms for 5 min, or start failures above 0.5 % |
| Money path | Oldest `webhooks.process` job above 2 min, or a dead webhook event |
| Queues | Oldest core job above 5 min; any new dead letter |
| AI spend | 50, 80 and 100 % of a budget; a circuit opens; an attempt of unknown state |
| Database | Connections above 80 %, replication lag above 30 s, a transaction open for more than 60 s |
| Audit gap | An `audited` route finished without an entry |

Names of metrics are listed in [research/infrastructure.md §9](research/infrastructure.md).

## 22. Environments and configuration

| | Local | Test and CI | Staging | Production |
|---|---|---|---|---|
| `NODE_ENV` | development | test | staging | production |
| Database | Embedded PG 17, port 54329 | `app_s_<suite>_test` per suite, copied from a template `app_tpl_<hash>_test` | Own instance | Managed PG 17 with PITR |
| Storage | Disk | Temporary directory | R2 test bucket | R2 |
| Payments, stores, ads | Off or sandbox | Fakes in the test process | Sandbox | Live, with owner approval. Status SANDBOX and test ad units are refused |
| AI | Local engines, mock if enabled | `dev-mock` | Budget 0 | Budget set by the founder |
| Processes | `all` | in process | four roles | four roles, `api` twice |

Deployment order: `prisma migrate deploy` → seed of reference data → `node dist/cli/jobs-ensure` → `scheduler` and workers → `api` one by one → web. Migrations follow expand, migrate, contract (DATABASE.md §6), so old and new `api` versions can run together.

### 22.1 Environment variables

Defined and validated in `apps/backend/src/config/env.ts`. *New* ones are added in wave 0. Business values are settings, never environment variables.

| Group | Variables |
|---|---|
| Process | `NODE_ENV` `PORT` `APP_ENV_LABEL` `LOG_LEVEL` · new: `PROCESS_ROLE` `DB_POOL_SIZE` `JOBS_DB_POOL_SIZE` |
| URLs | `PUBLIC_API_URL` `PUBLIC_WEB_URL` `CORS_ORIGINS` · new: `PUBLIC_MEDIA_URL` |
| Database, cache | `DATABASE_URL` · new: `DATABASE_REPLICA_URL` `CACHE_DRIVER` (`memory`, `redis`) `REDIS_URL` |
| Sessions | `JWT_ACCESS_SECRET` `JWT_ACCESS_TTL_SECONDS` `REFRESH_TOKEN_TTL_DAYS` `COOKIE_DOMAIN` `COOKIE_SECURE` · new: `GOOGLE_OAUTH_CLIENT_IDS` `APPLE_SIGN_IN_CLIENT_IDS` · removed: `GUEST_TOKEN_TTL_DAYS` |
| Keys | `CREDENTIALS_MASTER_KEY` `PLAYBACK_TOKEN_SECRET` `PLAYBACK_TOKEN_TTL_SECONDS` (default 600) · new: `CREDENTIALS_MASTER_KEY_PREVIOUS` `PLAYBACK_TOKEN_SECRET_PREVIOUS` `IP_HASH_SECRET` |
| Edge | new: `TRUSTED_COUNTRY_HEADER` `DEV_COUNTRY_CODE` (refused in production) `WEB_SERVER_TOKEN` (20.2) |
| Storage, stream | `STORAGE_DRIVER` `STORAGE_LOCAL_DIR` `STREAM_DRIVER` (add `r2-hls`) `R2_ACCOUNT_ID` `R2_ACCESS_KEY_ID` `R2_SECRET_ACCESS_KEY` · `R2_BUCKET` becomes `R2_BUCKET_MASTERS` `R2_BUCKET_MEDIA` `R2_BUCKET_PUBLIC` `R2_BUCKET_PRIVATE` `R2_BUCKET_QUARANTINE` |
| Cloudflare Stream | `CLOUDFLARE_ACCOUNT_ID` `CLOUDFLARE_STREAM_API_TOKEN` `CLOUDFLARE_STREAM_SIGNING_KEY_ID` `CLOUDFLARE_STREAM_SIGNING_KEY_PEM` `CLOUDFLARE_STREAM_WEBHOOK_SECRET` |
| Media tools | `FFMPEG_PATH` `FFPROBE_PATH` · new: `MALWARE_SCANNER` (`none`, `clamd`) `CLAMD_HOST` `CLAMD_PORT` |
| E-mail | `EMAIL_DRIVER` `EMAIL_FROM` `SMTP_URL` |
| Stripe | `STRIPE_SECRET_KEY` `STRIPE_WEBHOOK_SECRET` (fallback; the panel stores them sealed, 4.9). Bank gateways have no variables |
| Google Play | `GOOGLE_PLAY_PACKAGE_NAME` `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` `GOOGLE_PLAY_RTDN_AUDIENCE` · new: `GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT` |
| App Store | `APPLE_BUNDLE_ID` `APPLE_APP_APPLE_ID` `APPLE_ISSUER_ID` `APPLE_KEY_ID` `APPLE_PRIVATE_KEY_PEM` `APPLE_ENVIRONMENT` |
| Ads | `ADS_SSV_ENABLED` |
| AI | `ANTHROPIC_API_KEY` (start-up fallback only) `ENABLE_DEV_MOCK_PROVIDERS` · new: `COMFYUI_URL` `CHARACTER_ENGINE_URL` |
| Throttle | `THROTTLE_TTL_MS` `THROTTLE_LIMIT` (over all routes, per person or guest, else per address) |
| Telemetry | new: `SENTRY_DSN` `OTEL_EXPORTER_OTLP_ENDPOINT` |

A missing optional group makes its adapter report `AWAITING_CONFIGURATION`. `GET /admin/integrations` shows every adapter's state.

The web app has its own short list (`apps/web/README.md`): `API_INTERNAL_URL` (how the server reaches the API), `PUBLIC_WEB_URL`, `MEDIA_ORIGINS` (for the content security policy, needed at build and at run time) and `APP_ENV_LABEL` (only `PRODUCTION` may be indexed). `WEB_SERVER_TOKEN` joins it when the first public pages read the API (package W1-5). A build needs the network once, because `next/font` downloads the fonts and serves them from our own origin.

## 23. Clients

| | Web (`apps/web`) | Mobile (`apps/mobile`) |
|---|---|---|
| Structure | App Router groups: `[locale]/(viewer)`, `studio`, `admin` | Feature folders; Riverpod; go_router |
| API | `createClient(routes)` from contracts. Server components for public pages, client components for personal state | Dart models generated from the contract's JSON Schema; one `ApiClient` with the same error codes |
| Session | httpOnly cookies and CSRF header, through one origin (`/api` is proxied) | Tokens in Keychain or Keystore |
| Player | hls.js, native HLS on Safari; at most 3 instances | `video_player`; at most 3 controllers |
| Money | Hosted page of the provider the API offers (`paymentOptions`); redirect or form post, then `getCheckout` until it is final | StoreKit and Play Billing only. No link to web payments unless the store rules and the owner allow it |
| Rewarded ads | SDK of the active web provider; hidden when there is none | AdMob with the `ssv` values of the session; the result comes from `getAdSession`, never from the SDK event |
| Guards | `proxy.ts` only checks that a cookie exists. **The API decides** | Same: guards are for navigation, not security |
| Offline | - | Progress queue, sent in batches |

Both clients show only what the server returned: locked state, offers, price, balance and labels. Neither computes an entitlement.

## 24. Testing seams

- Integration tests use real PostgreSQL with the migrations, which contain the four integrity SQL files. `npm run db:verify` proves that the migrations, `schema.prisma` and the SQL files describe the same database. Mocked Prisma is not accepted for wallet, access, billing, gates or AI cost.
- `FixedClock`, `MemoryCache`, `LocalStorage` in a temporary directory and an in-process job runner (`JobsTestHarness.drain()`) come from the kernel test module.
- External systems are replaced **at the adapter interface** by fakes in test code: `PaymentAdapter`, `AiAdapter`, `SocialPublisher`, `WebhookHandler` fixtures with real signature algorithms and test keys. Runtime code has one mock only: `dev-mock` for AI.
- Required concurrency tests: unlock, **rewarded unlock (TV-35 to TV-46, through the service and with the same signed callback format as the network)**, rewarded unlock against a coin unlock of the same episode, checkout confirmed by callback and poll together, daily claim, ad credit, promo limit, budget reservation, stream limit, gate decision against an edit, webhook delivered twice, purchase reported by client and webhook together, refund against dispute, two staff members who grant to one account, two owners who remove each other.
- Start-up tests (`test/startup.spec.ts`): every bound route belongs to the contract, is bound once and is not in `route-plan.ts`; all routes of `auth`, `users` and `webhooks` are bound; no guest, viewer or stranger gets past a staff route; the module graph follows section 3.3; every queue has a handler in one role; every `audited` route writes an entry.
- The vectors `TV-*` in BUSINESS_RULES are test cases, one to one.

## 25. Deliberately not built yet

| Not built | Why, and when |
|---|---|
| Microservices, Kafka, Kubernetes | One codebase with four roles covers the launch target. Split `worker-*` images first if build size hurts |
| Redis | No multi-instance need yet (D-004). Trigger: a second `api` host, or rate limits that must be exact |
| Search engine | PostgreSQL full text with trigram covers the catalog. Trigger: more than 50,000 series-language documents, or search p95 above 150 ms |
| Vector database, learned ranking | Ranking is the formula of BR-903. Trigger: enough events for an offline evaluation |
| Multi-region writes | One primary region. Trigger: an availability target above 99.9 % |
| DRM | Accepted risk at launch. The stream adapter is the place for it |
| Live updates by WebSocket | SSE for AI jobs, polling elsewhere |
| Ad purchase, automatic replies to the public | Not allowed by UR-13 and by the approval rules |
| Guest wallet, phone sign-in, passkeys, gifting | Later phases in the PRD |
| Plans with hand-picked titles (`SELECTED`) | The list has no versions, so a change would take titles from people who paid for them. The database and the contract refuse such plans. Trigger: the founder wants one; then the list gets versions and each subscription keeps its own |
| Free trials on the web | Store trials are counted by the store. On the web nobody can prove that a person is new |
| Comments and referrals | Tables and flags exist, off by default |
| Public API for partners | No requirement |

## 26. Corrections wave 0 made

The scaffold, the contract and the SQL of 2026-12-16 differed from this design in these places. All rows are done.

| # | Where | Change |
|---|---|---|
| 1 | `common/errors/app-error.ts` | Codes are typed as `ErrorCode`. Status and message come from `ERRORS`. Remove free strings and `X_NOT_FOUND` codes |
| 2 | `ZodValidationPipe` | Map unrecognized keys to `UNKNOWN_FIELD` |
| 3 | `AllExceptionsFilter` | Map the SQLSTATEs of DATABASE.md §3.5. The header of `001_integrity.sql` names `INTEGRITY_VIOLATION`, which is not in `ERRORS`; use `INTERNAL_ERROR` |
| 4 | `config/env.ts` | Section 22.1. Playback token default 600 instead of 300; guest lifetime only from `guest.session_ttl_days` |
| 5 | `PrismaService` | Retries, audit flush, replica client |
| 6 | Event bus | Remove `EventEmitterModule` and `@nestjs/schedule`; pg-boss does both |
| 7 | Schema comment on `CoinOperation` | **Done 2026-12-17.** The comment says the row is written first (9.2) |
| 8 | `settings.ts` | **Done 2026-12-17.** Upper bounds equal the CHECKs: `ai.job_cost_cap_factor` 2, `admin.four_eyes.coin_grant_threshold` 5,000 |
| 9 | Schema gaps against the contract | **Done 2026-12-17.** Tables `support_ticket_messages`, `staff_exports`, `report_schedules`, `ai_safety_terms` |
| 10 | Schema index | **Done 2026-12-17.** `playback_sessions (guest_session_id)` |
| 11 | Packages to add | TOTP, App Store server library, OpenTelemetry SDK, Sentry, ClamAV client. `undici` for the pinned connection |
| 12 | BR-404, BR-1430, AIE-006 texts | **Done 2026-12-17.** Store binding uses `billing_uuid`; deletion anonymizes the user and closes the wallet; jobs run on pg-boss |
| 13 | `config/env.ts`, seed | Roles `owner` and `tech_admin` instead of `super_admin`; the plans of BR-601 without prices; `ad_providers` and `payment_providers` rows in AWAITING_CONFIGURATION; time zone from the founder |

## 27. Review log

Two reviewers read schema, SQL, contracts, rules and plan on 2026-12-17, independently of the authors. A: money and security. B: implementation plan and business rules. Every finding was checked against the code before it was accepted. **None was wrong**, so there is no rejected row; where the solution differs from the proposal, the table says so. "DB" means that the database refuses the bad state even when the service has a bug.

| # | Severity | Finding | Decision and where |
|---|---|---|---|
| A1 | critical | An upgrade to a longer plan gave days one to one, so a cheap plan turned into an expensive one | Accepted. Credit by value with a fixed formula, shown before paying and stored in the order: BR-613, `checkout_sessions.extra_days`, TV-51, 11.2 |
| A2, B17 | major | Weekly and title limits and the cooldown were checked only at the start of an ad | Accepted. Checked again under the lock at completion, new outcomes; one starting attempt per account. DB: `app_complete_rewarded_unlock`, BR-217, TV-59, 9.4 |
| A3 | major | Staff actions had an idempotency key in the contract and no place to store it | Accepted. Table `staff_operations`, `StaffOperationsService.once`, and `@Route` refuses an idempotent route that names no store: 4.3 |
| A4 | major | Nothing tied a credit to a captured payment, so two keys could credit one payment twice | Accepted. DB: unique lot and pass per payment, trigger for captured, verified, same person, same test flag |
| A5 | major | `applyPurchase` took an existing payment row for a duplicate, so a pending purchase was never credited | Accepted. "Duplicate" now means that the credit exists: 11.1, TV-53 |
| A6 | major | A partial refund took all coins back, and a dispute after a refund took them twice | Accepted. Share of the refunded amount minus what was already taken. DB: never more than credited. BR-701, TV-54, 9.3 |
| A7 | major | The bank was called inside the transaction of the approval, or money left before the coins were taken | Accepted. Take first, then a job calls the bank with our reference, and an unknown answer is asked, not repeated: BR-726, TV-58, `billing.refund` |
| A8 | major | A rejected or failed approval could be decided again | Accepted. DB: final states; one approval has one effect (unique indexes) |
| A9, B7 | major | Acceptance 2 of W3-3 let a colleague of the same role approve coins | Accepted. The line is now TV-24: `finance` gets 403, the owner decides. `APPROVAL_PERMISSIONS` fixes who decides per action |
| A10 | major | The limits of four-eyes counted one action, so many small ones went around them | Accepted. Sums per person (30 days) and per staff member (24 hours) behind `app_lock_four_eyes`; settings can only lower the coin limit. BR-853, TV-56 |
| A11 | major | Bulk routes for prices and access needed no fresh confirmation | Accepted. `reauth` on both, in the contract with a test over all owner-only money routes |
| A12 | major | A finished report could be downloaded, or sent by a schedule, without the confirmation that reading it needs | Accepted. `reauth: 'report'` on download and schedules |
| A13, B9 | major | A plan with hand-picked titles had no versions: editing the list took content from people who paid | Accepted, with the smaller of two proposals: such plans are not sold in the MVP. DB and contract refuse them; section 25 names the trigger |
| A14 | major | Sandbox purchases of a store could open content in production | Accepted. Test value only for test accounts, in the resolver and in the DB: TV-23 |
| A15 | major | `tech_admin` could reset the second factor of staff and take over an owner | Accepted. Only an owner resets staff, with a one-time code and without switching two steps off: BR-860 |
| A16 | major | Two owners could remove each other in parallel | Accepted. DB: deferred check at commit under one lock; also when an owner is suspended |
| A17 | major | The first-purchase offer could be bought several times in parallel | Accepted. One open order, and a second check behind the wallet lock when the money arrives: BR-408 |
| A18 | major | A callback that arrived after the expiry was thrown away although the ad was seen in time | Accepted. The signed time counts, not the arrival. DB: EXPIRED to VERIFIED only with such a proof. TV-60 |
| A19 | minor | A time zone that PostgreSQL does not know would stop every unlock | Accepted. The contract takes only `UTC` or names with a slash that Node knows, and a save also asks `pg_timezone_names` (accounts and settings) |
| A20 | minor | Google got the raw billing id, which its rules do not allow, and could not be mapped back | Accepted. SHA-256 in hex, stored by a trigger and indexed: 11.1, TV-57 |
| B1 | critical | A renewal charged the price list of the day, not the price the buyer accepted | Accepted. `subscriptions.renewal_amount_minor` with currency and version of the terms. DB: no renewing gateway plan without it. BR-626, TV-52 |
| B2 | major | No route or rule for a change of plan on the web | Accepted. `previewPlanChange`, `changePlan`, `next_plan_id`, BR-611 and BR-613 |
| B3 | major | Chargebacks of a bank without webhooks could not be recorded | Accepted. `recordDispute`, `closeDispute`, `listDisputes`: BR-720 to BR-722 |
| B4 | major | The web promised a free trial without a rule against repeated ones | Accepted, other way round: no trials on the web (`trialDays` is 0 in the contract) |
| B5 | major | A repeated checkout request after a crash had no defined answer | Accepted. The order keeps the page, and a repeat uses the same merchant reference: BR-416 |
| B6 | major | The waiver of the withdrawal right was asked for and not stored | Accepted. Version and time on order and payment, copied in `applyPurchase`: BR-410 |
| B8 | major | W3-1 let `finance` open the full reports | Accepted. Owner only with a confirmation from the last 30 minutes; `finance` reads operations |
| B10 | major | Nobody built the "immediate" alerts to owners | Accepted. Two mail templates in W2-5, one outbox row per owner, plus the dashboard entry of W3-2 |
| B11 | major | The shortest way to the closed test left out parts that its own acceptance needs | Accepted. The plan lists W3-2 without money, the events of W3-4 and the needed part of W5-4 |
| B12 | major | Ranking in wave 1 needed statistics that a later package writes | Accepted. `analytics.rollup` and `seriesStats` are repaired in W1-4; until a title has rows the order comes from counters |
| B13 | major | Requests S-1 to S-5 of the plan had no owner | Accepted. They are numbered tasks of the integrator with a wave: plan, section 9 |
| B14 | major | "Country" of a limit was the country of the request, so a VPN raised it | Accepted. Reward country of the account, changed at most once in 30 days. The offer itself follows the request. TV-55 |
| B15 | major | Four packages were too large for one engineer | Accepted for W1-2, W1-5, W2-3 and W4-2. Wave 1 was already running, so its packages were split by files, not restarted |
| B16 | major | 261 routes had no package, and the start-up test demanded every route | Accepted. `route-plan.ts` names them with group and reason; tests and the client type use that list |
| B18 | minor | Refund window was a number in the text | Accepted. `payments.refund.auto_window_days` and a value per country |
| B19 | minor | TV-18, TV-19 and TV-23 stood in a package that does not build them | Accepted. Moved to U-01, the store purchases. W2-3 tests the same rules with the gateway |
| B20, B21 | minor | Signatures of `reverse`, imports and reports differed between plan, contract and this file | Accepted. The contract types are used everywhere: 9.4, 11.4 |
| B22 | minor | Four switches could hide the same ad offer | Accepted. One question has one switch, and the panel names the reason: 9.4, BR-513 |
| B23 | minor | `MVP_SCOPE.md` named other plans than BR-601 | Accepted. Free, Basic, Standard, Premium, monthly and annual, inactive until a price is set |
| B24 | minor | `renderPromptVersion` had no package | Accepted. W4-1 |

**Requests of the running work**, same date: routes that nobody builds before launch (see B16); a service token for the web server (20.2); `platform.served_countries` (BR-1406); the zone check for settings; queues `billing.refund` and `billing.receipt`; the module `billing` may import `moderation`. Not taken: access tokens after a new confirmation, because the time is now read from the session and no client needs a new token (4.1).

## 28. Collected requests of 2026-12-17

Research, law, finance and the tools that ran our code sent 24 requests while wave 1 was being built. This is what became of them. Everything is additive: migration `0005_collected_requests` adds columns and stricter rules, no name changed. Decisions: DECISIONS.md D-022 to D-029.

| Request | Result |
|---|---|
| Freedom Pay, Finik, KICB; Stripe and Google Play wait | Seed rows with `payment_providers.notes`, adapter key `freedompay`, routes for Kyrgyzstan and the stores, all switched off: BR-400, BR-417 |
| MD5 callback, polling, debt after a dispute | The design already worked so. Named in 11.1, BR-416, BR-728 |
| Som prices, fiscal receipt | `price_points` and `fiscal_receipts` existed. Written down in BR-411 and BR-418 |
| Proof level of an ad network | `adProofLevel`, `ad_providers.client_attested_allowed` with person and time, guard in the database: 9.4, BR-521 |
| Caps, duration, price, free episodes | 15 an hour, 72 hours, 40 coins, at most 60 % of a season: BR-101, BR-109, BR-218, BR-510 |
| Law of the Kyrgyz Republic | Age 14, 7 and 5 working days, 30 days of notice, two refund switches: BR-1400, BR-1432, BR-1310, BR-1411, BR-627, BR-727. Built here: the age, the deadline of a data request, the notice of a legal text |
| NULL passed four CHECKs | Fixed, and a fifth one found by the same scan: a coin ad CREDITED without a state (`ck_ad_sessions_slot`). Tests with a good, a wrong and an empty row each |
| Steps of an approval | Seven steps, not the proposed nine: the two others (a failed or executed request back to PENDING) are what the finding warns about. The guard now lists what may change, so a new column is protected from the start |
| Sum of refunds | BR-728, with a lock on the payment |
| Address with a tab, a rule that was always true, the header of 001 | Fixed |
| Focus of a key picture | `media_assets.focus`, `ImageFocusSchema`, route `media.setAssetFocus` (group U-09 until somebody builds it) |
| Build server | `db:check` and the proof of the limit run there too. Both scripts take the server from `DATABASE_URL` |

**Found on the way:** `ck_payment_providers_values` compared a fixed list with itself. It now refuses the country `ZZ` and unknown currency codes.

**For the engineers whose files this touches** (nothing breaks to compile, but the new defaults change expected numbers): IMPLEMENTATION_PLAN.md section 9, S-10 to S-13.
