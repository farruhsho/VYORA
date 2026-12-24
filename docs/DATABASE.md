# DASTOVIA database

Status: built, 2026-12-17, after founder brief 6 and the architecture review ([ARCHITECTURE.md](ARCHITECTURE.md) section 27). The schema itself is `apps/backend/prisma/schema.prisma` plus `prisma/sql/001_integrity.sql`, `002_growth_identity.sql`, `003_monetization.sql` and `004_money_guards.sql`; this file explains it and does not repeat column lists. If they disagree, the schema is right and this file has a bug.

PostgreSQL 17 with `citext` and `pg_trgm`. Measured with `npm run db:check`: 221 tables, 213 enums, 152 triggers, 62 functions, 231 CHECK constraints, 751 indexes, 452 foreign keys. All four SQL files apply twice without error. **Verified** below means tested on this schema.

## 1. Conventions

| Topic | Rule |
|---|---|
| Names | `snake_case` tables (plural) and columns, mapped from camelCase models with `@map` |
| Ids | `uuid` version 7, made by the application. Roughly ordered by time, so inserts stay at the end of the index |
| Time | `timestamptz(3)` in UTC. Business days are `date` columns with their time zone rule in BUSINESS_RULES |
| Money | Integers: minor units with a currency, USD figures in micros. Coins are integers. No floating point |
| Enums | PostgreSQL enums. From the first release on, values are added, never renamed or removed. The changes of brief 6 came before any migration exists |
| Text in languages | One row per language in a `*_translations` table |
| Test data | `is_test` on every row with money, coins, cost or analytics. Reports exclude it by default |
| Versions | Approved content is not edited. A change is a new version row with a new `content_hash` |
| Deleting | Ledger, money, entitlement and evidence rows are never deleted. Catalog rows use `deleted_at`. Guest and raw event rows are purged by age |
| CHECK and NULL | A CHECK refuses only what is false, and a comparison with NULL is unknown. A rule over a nullable column is written `CHECK ((…) IS TRUE)` or tests `IS NOT NULL` in the same branch; its test has an empty row |
| JSON | Only for data that is read whole: provider facts, QC details, snapshots. Anything filtered or joined is a column |
| Optimistic lock | A `version` column where two people edit one row. A stale version answers `VERSION_CONFLICT` |

## 2. Domains

Key fields only; `schema.prisma` has the rest. Relations to tables of another domain are left out unless they explain the diagram. Every table appears in one diagram at least.

### 2.1 Identity and sessions

Accounts, staff roles, devices, sessions, consent and data requests. Written by: `auth`, `users`.

- `users` rows are never deleted. Deletion scrubs personal fields (`ck_users_deleted_scrubbed`, `ck_users_pii_scrubbed`), so ledger rows keep a valid owner.
- Tokens are stored only as hashes. `refresh_tokens.replaced_by_token_id` forms the rotation chain of a session.
- `devices.install_id_hash` limits rewards per device and is never used to identify a person across accounts for anything else.
- `sessions.authenticated_at` is the last time a password or a second factor was shown. Sensitive commands need it to be recent (BR-858).
- `guest_sessions.preferences` keeps the choices of a visitor; registration copies them to `profiles`.
- `users.reward_country_code` fixes the country whose unlock limits apply, so a VPN changes nothing (BR-217). `reward_timezone_next` is a zone that starts at a later midnight (BR-453).
- `users.play_obfuscated_account_id` is computed by a trigger from `billing_uuid`. Code never writes it.

```mermaid
erDiagram
  users ||--o| profiles : "user_id"
  users ||--o{ oauth_accounts : "user_id"
  roles ||--o{ role_permissions : "role_id"
  permissions ||--o{ role_permissions : "permission_id"
  users ||--o{ user_role_assignments : "user_id"
  roles ||--o{ user_role_assignments : "role_id"
  devices ||--o{ device_account_links : "device_id"
  users ||--o{ device_account_links : "user_id"
  users ||--o{ sessions : "user_id"
  devices |o--o{ sessions : "device_id"
  sessions ||--o{ refresh_tokens : "session_id"
  refresh_tokens |o--o| refresh_tokens : "replaced_by_token_id"
  devices |o--o{ guest_sessions : "device_id"
  users |o--o{ guest_sessions : "merged_into_user_id"
  users ||--o{ email_tokens : "user_id"
  users |o--o{ email_outbox : "user_id"
  email_outbox ||--o| dev_mailbox : "outbox_id"
  users ||--o{ mfa_recovery_codes : "user_id"
  users |o--o{ consent_records : "user_id"
  guest_sessions |o--o{ consent_records : "guest_session_id"
  users ||--o{ legal_acceptances : "user_id"
  legal_documents ||--o{ legal_acceptances : "legal_document_id"
  users ||--o{ data_requests : "user_id"
  users |o--o{ tester_allowlist : "user_id"
  users {
    uuid id PK
    citext email UK
    enum status
    bool is_test_account
    uuid billing_uuid UK
    text play_obfuscated_account_id UK
    text reward_country_code
    text reward_timezone
    bool mfa_enabled
  }
  profiles {
    uuid user_id PK
  }
  oauth_accounts {
    uuid user_id FK
    enum provider
  }
  roles {
    uuid id PK
    text key UK
  }
  permissions {
    uuid id PK
    text key UK
  }
  role_permissions {
    uuid role_id FK
    uuid permission_id FK
  }
  user_role_assignments {
    uuid user_id FK
    uuid role_id FK
    timestamptz revoked_at
  }
  devices {
    uuid id PK
    text install_id_hash UK
    int risk_score
  }
  device_account_links {
    uuid device_id FK
    uuid user_id FK
  }
  sessions {
    uuid id PK
    uuid user_id FK
    bool is_staff_session
    timestamptz authenticated_at
    timestamptz mfa_verified_at
    timestamptz absolute_expires_at
    timestamptz idle_expires_at
    timestamptz revoked_at
  }
  refresh_tokens {
    uuid session_id FK
    text token_hash UK
    timestamptz rotated_at
    uuid replaced_by_token_id UK
  }
  guest_sessions {
    uuid id PK
    text token_hash UK
    enum status
    uuid merged_into_user_id FK
    timestamptz expires_at
  }
  email_tokens {
    uuid user_id FK
    text token_hash UK
  }
  email_outbox {
    citext to_email
    text template_key
    enum status
  }
  dev_mailbox {
    uuid outbox_id UK
  }
  mfa_recovery_codes {
    uuid user_id FK
    text code_hash
  }
  consent_records {
    uuid id PK
    uuid user_id FK
    uuid guest_session_id FK
    enum purpose
    bool granted
  }
  legal_documents {
    uuid id PK
    enum doc_type
    text version
    text locale
  }
  legal_acceptances {
    uuid user_id FK
    uuid legal_document_id FK
  }
  data_requests {
    uuid user_id FK
    enum status
  }
  tester_allowlist {
    uuid user_id FK
    timestamptz removed_at
  }
```

### 2.2 Catalog

Series, films, seasons, episodes, bundles, taxonomy and their translations. Written by: `catalog`.

- `sequence_index` is the episode position across seasons. Free-episode rules use it, so it is frozen after the first publication.
- Access fields (`access_tier`, `free_episode_count`, overrides, prices) are changed only by the `access` module. While `free_episode_count_auto` is true, `catalog` keeps the number at the rule of BR-101.
- **A film is a row in `series`** with `content_type = FILM`, one season and one episode. Player, access, unlocks, languages and statistics need no second set of tables. Triggers refuse a second episode and freeze the type after the first publication.
- `ad_unlock_scope` says what one rewarded ad opens: the episode, the season or the film.
- A `content_bundle` is a set of titles that one rewarded ad can open. A running unlock keeps the list of its start.
- Each language of a text is a row, so a new language needs no schema change.

```mermaid
erDiagram
  content_bundles ||--o{ content_bundle_translations : "bundle_id"
  languages ||--o{ content_bundle_translations : "language_code"
  content_bundles ||--o{ content_bundle_items : "bundle_id"
  series ||--o{ content_bundle_items : "series_id"
  genres ||--o{ genre_translations : "genre_id"
  languages ||--o{ genre_translations : "language_code"
  series ||--o{ series_genres : "series_id"
  genres ||--o{ series_genres : "genre_id"
  collections ||--o{ collection_translations : "collection_id"
  languages ||--o{ collection_translations : "language_code"
  collections ||--o{ collection_items : "collection_id"
  series ||--o{ collection_items : "series_id"
  languages ||--o{ series : "original_language_code"
  series ||--o{ series_translations : "series_id"
  languages ||--o{ series_translations : "language_code"
  series ||--o{ series_country_ratings : "series_id"
  series ||--o{ seasons : "series_id"
  series ||--o{ episodes : "series_id"
  seasons |o--o{ episodes : "season_id"
  languages ||--o{ episodes : "original_language_code"
  episodes ||--o{ episode_translations : "episode_id"
  languages ||--o{ episode_translations : "language_code"
  languages {
    text code PK
  }
  genres {
    uuid id PK
  }
  genre_translations {
    uuid genre_id FK
    text language_code FK
  }
  series_genres {
    uuid series_id FK
    uuid genre_id FK
    bool is_primary
  }
  collections {
    uuid id PK
  }
  collection_translations {
    uuid collection_id FK
    text language_code FK
  }
  collection_items {
    uuid collection_id FK
    uuid series_id FK
  }
  content_bundles {
    uuid id PK
    text key UK
    bool is_active
    bool ad_unlock_enabled
  }
  content_bundle_translations {
    uuid bundle_id FK
    text language_code FK
  }
  content_bundle_items {
    uuid bundle_id FK
    uuid series_id FK
  }
  series {
    uuid id PK
    text slug UK
    enum content_type
    enum status
    enum access_tier
    enum ad_unlock_scope
    int free_episode_count
    int coin_price_default
    bool premium_eligible
    enum rating
    enum geo_mode
    uuid owner_user_id FK
  }
  series_translations {
    uuid series_id FK
    text language_code FK
    text title
  }
  series_country_ratings {
    uuid series_id FK
    text country_code
  }
  seasons {
    uuid series_id FK
    int season_number
  }
  episodes {
    uuid id PK
    uuid series_id FK
    int sequence_index
    enum status
    enum access_override
    int coin_price
    timestamptz early_access_until
    timestamptz publish_at
    timestamptz first_published_at
    uuid current_video_asset_id UK
  }
  episode_translations {
    uuid episode_id FK
    text language_code FK
  }
```

### 2.3 Media

Files, encodes, renditions, language tracks, render jobs and technical QC. Written by: `media`.

- `media_assets` is the only table that knows storage keys. Other tables refer to assets by id. `focus` of a picture marks where the main face stands (head, brows, lips, chin as fractions of the height, checked by `app_is_focus`), so a title never covers it.
- A new encode is a new `video_assets` version. `episodes.current_video_asset_id` switches in one update.
- Audio and subtitles are versioned per episode, language and kind. At most one version is published.

```mermaid
erDiagram
  video_assets |o--o| episodes : "current_video_asset_id"
  media_assets |o--o{ episodes : "poster_asset_id"
  episodes ||--o{ episode_assets : "episode_id"
  media_assets ||--o{ episode_assets : "asset_id"
  video_assets |o--o{ episode_assets : "video_asset_id"
  episodes ||--o{ video_assets : "episode_id"
  media_assets ||--o{ video_assets : "source_asset_id"
  video_assets ||--o{ video_renditions : "video_asset_id"
  episodes ||--o{ audio_tracks : "episode_id"
  video_assets |o--o{ audio_tracks : "video_asset_id"
  media_assets |o--o{ audio_tracks : "source_asset_id"
  episodes ||--o{ subtitle_tracks : "episode_id"
  video_assets |o--o{ subtitle_tracks : "video_asset_id"
  media_assets |o--o{ subtitle_tracks : "asset_id"
  episodes |o--o{ render_jobs : "episode_id"
  video_assets |o--o{ render_jobs : "video_asset_id"
  episodes |o--o{ qc_reports : "episode_id"
  video_assets |o--o{ qc_reports : "video_asset_id"
  audio_tracks |o--o{ qc_reports : "audio_track_id"
  subtitle_tracks |o--o{ qc_reports : "subtitle_track_id"
  render_jobs |o--o{ qc_reports : "render_job_id"
  media_assets ||--o{ upload_scans : "asset_id"
  media_assets {
    uuid id PK
    text bucket
    text object_key
    text content_sha256
    enum status
    enum scan_status
    enum rights_type
  }
  episode_assets {
    uuid episode_id FK
    uuid asset_id FK
    enum role
  }
  video_assets {
    uuid id PK
    uuid episode_id FK
    int encode_version
    enum status
    enum stream_driver
    text storage_prefix
    text content_hash
  }
  video_renditions {
    uuid video_asset_id FK
    int height
    int bandwidth
    text playlist_path
  }
  audio_tracks {
    uuid episode_id FK
    text language_code FK
    enum kind
    int version
    enum state
    bool is_default
    text content_hash
  }
  subtitle_tracks {
    uuid episode_id FK
    text language_code FK
    enum kind
    int version
    enum state
    text content_hash
  }
  render_jobs {
    text idempotency_key UK
    enum kind
    enum status
    int priority
    text input_hash
  }
  qc_reports {
    enum subject_type
    enum result
    int blocking_failures
    text thresholds_version
  }
  upload_scans {
    uuid asset_id FK
    text content_sha256
    enum verdict
  }
```

### 2.4 Engagement

Progress, history, likes, follows, comments, feed signals. Written by: `engagement`, `playback`, `discovery`.

- Rows belong to a user **or** a guest session, checked by `num_nonnulls`. A merge moves rows to the user and keeps the better one on conflict.
- `watch_progress` is the hot table: one row per viewer and episode, updated in place.
- `playback_sessions` holds the token id and the stream lease.

```mermaid
erDiagram
  users |o--o{ guest_sessions : "merged_into_user_id"
  series ||--o{ episodes : "series_id"
  users |o--o{ series : "owner_user_id"
  users |o--o{ watch_progress : "user_id"
  guest_sessions |o--o{ watch_progress : "guest_session_id"
  episodes ||--o{ watch_progress : "episode_id"
  series ||--o{ watch_progress : "series_id"
  users |o--o{ watch_history : "user_id"
  guest_sessions |o--o{ watch_history : "guest_session_id"
  episodes ||--o{ watch_history : "episode_id"
  series ||--o{ watch_history : "series_id"
  users |o--o{ playback_sessions : "user_id"
  guest_sessions |o--o{ playback_sessions : "guest_session_id"
  episodes ||--o{ playback_sessions : "episode_id"
  users |o--o{ favorites : "user_id"
  guest_sessions |o--o{ favorites : "guest_session_id"
  series ||--o{ favorites : "series_id"
  users |o--o{ likes : "user_id"
  guest_sessions |o--o{ likes : "guest_session_id"
  episodes ||--o{ likes : "episode_id"
  series ||--o{ likes : "series_id"
  users ||--o{ follows : "user_id"
  series ||--o{ follows : "series_id"
  users ||--o{ comments : "user_id"
  episodes ||--o{ comments : "episode_id"
  comments |o--o{ comments : "parent_id"
  users |o--o{ feed_feedback : "user_id"
  guest_sessions |o--o{ feed_feedback : "guest_session_id"
  series ||--o{ feed_feedback : "series_id"
  users |o--o{ user_genre_affinities : "user_id"
  guest_sessions |o--o{ user_genre_affinities : "guest_session_id"
  watch_progress {
    uuid user_id FK
    uuid guest_session_id FK
    uuid episode_id FK
    int position_ms
    int max_position_ms
    bool completed
  }
  watch_history {
    uuid user_id FK
    uuid guest_session_id FK
    uuid episode_id FK
    enum access_source
  }
  playback_sessions {
    uuid id PK
    uuid user_id FK
    uuid guest_session_id FK
    uuid video_asset_id FK
    enum access_source
    text token_jti UK
    timestamptz token_expires_at
    timestamptz lease_expires_at
  }
  favorites {
    uuid user_id FK
    uuid guest_session_id FK
    uuid series_id FK
  }
  likes {
    uuid user_id FK
    uuid guest_session_id FK
    uuid episode_id FK
  }
  follows {
    uuid user_id FK
    uuid series_id FK
  }
  comments {
    uuid id PK
    uuid user_id FK
    uuid episode_id FK
    enum status
  }
  feed_feedback {
    uuid id PK
  }
  user_genre_affinities {
    uuid user_id FK
    uuid genre_id FK
  }
```

### 2.5 Wallet and unlocks

Coins as lots, an append-only ledger and permanent unlocks. Written by: `wallet`, `access`. Unlocks by a rewarded ad can end and are in 2.7.

- A lot is an amount with one source, bucket, expiry and unit value. Spending reduces `remaining`.
- `coin_operations` is one business action and holds the idempotency key and the stored response. `coin_transactions` are its ledger lines, one per lot.
- `coin_operations.credited_amount` is what was granted before a debt was repaid. The limit for a second signature counts it, not the net amount (BR-853).
- Balances in `coin_wallets` are a cache that the database compares with lots and ledger at commit.

```mermaid
erDiagram
  users ||--o{ payments : "user_id"
  users ||--o| coin_wallets : "user_id"
  coin_wallets ||--o{ coin_lots : "wallet_id"
  users ||--o{ coin_lots : "user_id"
  payments |o--o{ coin_lots : "payment_id"
  coin_lots |o--o{ coin_lots : "origin_lot_id"
  coin_operations ||--o{ coin_lots : "created_by_operation_id"
  coin_wallets ||--o{ coin_operations : "wallet_id"
  users ||--o{ coin_operations : "user_id"
  coin_wallets ||--o{ coin_transactions : "wallet_id"
  users ||--o{ coin_transactions : "user_id"
  coin_operations ||--o{ coin_transactions : "operation_id"
  coin_lots ||--o{ coin_transactions : "lot_id"
  coin_transactions |o--o| coin_transactions : "reversed_entry_id"
  payments |o--o{ coin_transactions : "payment_id"
  episode_unlocks |o--o{ coin_transactions : "episode_unlock_id"
  coin_wallets ||--o{ wallet_debt_ledger : "wallet_id"
  users ||--o{ wallet_debt_ledger : "user_id"
  coin_operations |o--o{ wallet_debt_ledger : "operation_id"
  users ||--o{ episode_unlocks : "user_id"
  episodes ||--o{ episode_unlocks : "episode_id"
  coin_operations |o--o{ episode_unlocks : "operation_id"
  episodes ||--o{ guest_grants : "episode_id"
  users ||--o{ access_grants : "user_id"
  episodes |o--o{ access_grants : "episode_id"
  coin_wallets {
    uuid id PK
    uuid user_id UK
    int purchased_balance
    int bonus_balance
    int test_balance
    int coin_debt
    bigint last_seq
    enum status
  }
  coin_lots {
    uuid id PK
    uuid wallet_id FK
    enum bucket
    int original_amount
    int remaining
    bigint unit_value_micros
    timestamptz expires_at
    bool is_test
  }
  coin_operations {
    uuid id PK
    uuid user_id FK
    enum operation_type
    text idempotency_key
    text request_hash
    jsonb response
    int net_amount
    uuid approval_id
  }
  coin_transactions {
    uuid wallet_id FK
    bigint seq
    uuid operation_id FK
    uuid lot_id FK
    enum type
    enum bucket
    int amount
    int balance_before
    int balance_after
  }
  wallet_debt_ledger {
    uuid wallet_id FK
    enum type
    int amount
    int debt_before
    int debt_after
    text idempotency_key UK
  }
  episode_unlocks {
    uuid user_id FK
    uuid episode_id FK
    enum source
    int coins_spent
    int price_snapshot
    uuid operation_id FK
    timestamptz revoked_at
  }
  guest_grants {
    uuid guest_session_id FK
    uuid episode_id FK
    timestamptz transferred_at
  }
  access_grants {
    uuid user_id FK
    enum scope
    uuid series_id FK
    uuid episode_id FK
    timestamptz expires_at
    timestamptz revoked_at
  }
```

### 2.6 Promotions, tasks and rewards

Daily bonus, tasks, promo codes, referrals. Written by: `rewards`.

- Every reward has one `rewards` row, unique by source and reference. It may be `HELD` by the risk check before coins move.

```mermaid
erDiagram
  users ||--o{ episode_unlocks : "user_id"
  promo_redemptions |o--o{ episode_unlocks : "promo_redemption_id"
  promotions ||--o{ promotion_targets : "promotion_id"
  promotions ||--o{ promo_codes : "promotion_id"
  promo_codes ||--o{ promo_redemptions : "promo_code_id"
  promotions ||--o{ promo_redemptions : "promotion_id"
  users ||--o{ promo_redemptions : "user_id"
  users ||--o{ promo_redemption_attempts : "user_id"
  users ||--o{ referrals : "referrer_user_id"
  users ||--o| referrals : "referee_user_id"
  users ||--o{ daily_check_ins : "user_id"
  tasks ||--o{ task_translations : "task_id"
  tasks ||--o{ task_completions : "task_id"
  users ||--o{ task_completions : "user_id"
  users ||--o{ rewards : "user_id"
  promotions {
    uuid id PK
    enum type
    timestamptz starts_at
    timestamptz ends_at
    int coin_budget_cap
    int issued_coins
    int redemption_count
  }
  promotion_targets {
    uuid promotion_id FK
    uuid series_id FK
    uuid episode_id FK
  }
  promo_codes {
    uuid promotion_id FK
    citext code UK
    int max_redemptions
  }
  promo_redemptions {
    uuid user_id FK
    uuid promo_code_id FK
  }
  promo_redemption_attempts {
    uuid user_id FK
  }
  referrals {
    uuid referrer_user_id FK
    uuid referee_user_id UK
  }
  daily_check_ins {
    uuid user_id FK
    timestamptz reward_day
    int streak_day
    int amount
  }
  tasks {
    uuid id PK
    int target
    int reward_coins
  }
  task_translations {
    uuid task_id FK
    text language_code FK
  }
  task_completions {
    uuid user_id FK
    uuid task_id FK
    text period_key
    enum status
    uuid operation_id
  }
  rewards {
    uuid user_id FK
    enum source
    text source_ref
    int amount
    enum status
    uuid operation_id UK
  }
```

### 2.7 Advertising and rewarded unlocks

Ad providers, placements, ad sessions, verified views, rewarded unlocks and their daily counter. Written by: `ads`. Read by: `access`.

- A view counts only after a proof of the network. `(network, provider_transaction_id)` is unique, so a repeated callback changes nothing.
- `rewarded_unlocks` is one attempt from the tap to the end: PENDING → AD_REQUESTED → AD_SHOWN → VERIFICATION_PENDING → VERIFIED → UNLOCKED, or FAILED, EXPIRED, REJECTED; UNLOCKED → REVERSED. It copies all limits and the duration from the policy version it started with; the trigger refuses a copy that differs.
- `rewarded_unlocks.provider_event_at` is the time the network signed. An attempt that expired still opens when this time is inside the attempt (BR-507).
- `daily_reward_counters` is the authority for "15 per day". One row per account and day, changed only by `app_take_reward_slot()`, only by plus one, never down and never deleted.
- Every unlocked row holds one numbered slot: `(counter_id, counter_after)` is unique and at most `daily_limit`. A sixteenth unlocked row cannot exist, whatever the code does.
- `rewarded_unlock_policies` are versions per country and platform. A change adds a row and retires the old one. The SQL file inserts the default: every country, 15 per day, 72 hours.
- `ad_providers`: one row per platform and network. A network whose `verification_method` is `NONE` cannot be approved for unlocks, unless the owner accepted the risk by name in `client_attested_allowed` (CHECK, BR-521).

```mermaid
erDiagram
  users ||--o{ ad_sessions : "user_id"
  ad_placements ||--o{ ad_sessions : "placement_id"
  episodes |o--o{ ad_sessions : "episode_id"
  daily_reward_counters |o--o{ ad_sessions : "counter_id"
  users ||--o{ daily_reward_counters : "user_id"
  users ||--o{ rewarded_unlocks : "user_id"
  rewarded_unlock_policies ||--o{ rewarded_unlocks : "policy_id"
  daily_reward_counters |o--o{ rewarded_unlocks : "counter_id"
  ad_sessions |o--o| rewarded_unlocks : "ad_session_id"
  series |o--o{ rewarded_unlocks : "series_id"
  episodes |o--o{ rewarded_unlocks : "episode_id"
  content_bundles |o--o{ rewarded_unlocks : "bundle_id"
  ad_providers {
    uuid id PK
    enum platform
    enum network
    enum status
    enum verification_method
    bool content_unlock_approved
    bool client_attested_allowed
    timestamptz policy_checked_at
  }
  ad_placements {
    uuid id PK
    text key
  }
  ad_policy_rules {
    enum format
    text country_code
  }
  ad_sessions {
    uuid id PK
    uuid user_id FK
    enum network
    enum purpose
    int reward_amount
    enum status
    text provider_transaction_id
    uuid counter_id FK
    int counter_after
    timestamptz expires_at
  }
  rewarded_unlock_policies {
    uuid id PK
    int version UK
    text country_code
    enum platform
    int daily_limit
    int weekly_limit
    enum duration_mode
    int duration_hours
    timestamptz retired_at
  }
  daily_reward_counters {
    uuid id PK
    uuid user_id FK
    date reward_day
    text time_zone
    timestamptz window_start
    timestamptz window_end
    int used
    int daily_limit
  }
  rewarded_unlocks {
    uuid id PK
    uuid user_id FK
    enum scope
    enum status
    uuid ad_session_id FK
    text provider_event_id
    timestamptz provider_event_at
    int daily_limit
    int weekly_limit
    int title_daily_limit
    int cooldown_seconds
    uuid counter_id FK
    int counter_before
    int counter_after
    timestamptz unlocked_at
    timestamptz access_expires_at
    enum failure_code
  }
  advertising_events {
    uuid id PK
    timestamptz occurred_at
  }
  ad_revenue_daily {
    date date
    enum network
    bigint estimated_earnings_micros
    bigint confirmed_earnings_micros
  }
```

**Functions of `003_monetization.sql`.** The service calls them and decides nothing about the limit itself.

| Function | Use |
|---|---|
| `app_lock_reward_counter(user)` | First lock of every transaction that starts or completes an attempt |
| `app_reward_quota(user, at, zone, series_ids)` | Used today, in flight, used this week, used for these titles, day, reset times of day and week, last unlock: for the offer and the start |
| `app_take_reward_slot(user, at, zone, limit)` | Takes one slot or refuses. Also for coin ads, when they are on |
| `app_complete_rewarded_unlock(id, at, zone)` | VERIFIED → UNLOCKED with slot and end of access, in one step. Answers `UNLOCKED`, `ALREADY_DONE`, `ALREADY_UNLOCKED`, `LIMIT_REACHED`, `WEEKLY_LIMIT_REACHED`, `TITLE_LIMIT_REACHED`, `COOLDOWN` or `OFFER_ENDED`. All limits are checked here, under the lock |
| `app_reward_counter_breaks(from_day)` | Counters that differ from the unlocks and coin ads they gave out. Must be empty |

**Verified** with 40 connections by `prisma/sql/reward-limit.proof.mjs` (to repeat: `npm run db:check -- --keep --db app_<name>_test`, then `node apps/backend/prisma/sql/reward-limit.proof.mjs --db app_<name>_test`). Results are in [AUDIT.md](AUDIT.md).

### 2.8 Monetization

Products, plans, payment providers, checkout, payments, refunds, subscriptions, entitlements, webhook intake. Written by: `billing`, `access`, `webhooks`, `kernel` (credentials).

- `payments` is unique by provider and transaction; client report and webhook meet there.
- `subscriptions` mirrors the provider. `entitlements` is what playback reads. `entitlement_events` is the history.
- `webhook_events` is the raw, immutable inbox. Its processing state is a separate row.
- A plan has a tier and its benefits as columns. The entitlement copies them, so a change of the plan never touches a paid period. There is one FREE plan.
- `payment_providers` is one contract with one provider, and `notes` says what staff must know first, for example why Stripe waits; `payment_routes` says where and in which order it is offered. A provider other than the store needs `store_policy_ref` for a mobile platform (trigger).
- `checkout_sessions` is our order before the buyer pays. Its terms do not change, so a callback with another amount cannot be accepted by mistake. It keeps the payment page (`redirect_url`, `form_fields`) for a repeated request, and the consents the buyer gave: renewal price, withdrawal waiver. For an upgrade it names the subscription it replaces and the extra days (BR-613).
- `subscriptions.renewal_amount_minor`, `renewal_currency` and `renewal_terms_version` are what the buyer agreed to pay next. `billing.renew` charges exactly that. `next_plan_id` is a downgrade that waits for the end of the period.
- `refunds.refund_reference` is ours and is written before the bank is called. `provider_refund_id` is empty until the bank answers (BR-726). `coins_clawed_back` adds up per payment and never exceeds the credited coins.
- `fiscal_receipts`: one row for each sale and each refund that needs a receipt of the tax office. It waits as PENDING until a service is connected.
- A SELECTED plan is refused by the database (`ck_subscription_plans_content`) until its list of titles has versions. `plan_content_items` is prepared for it and empty.
- `payment_events` keeps every fact (authorized, captured, settled, refunded, disputed) append-only. `payments` is the current state.
- `integration_credentials` and `saved_payment_methods` hold sealed values and provider tokens. Card numbers are never stored.
- Money is in minor units, USD figures in micros. Coins are integers.

```mermaid
erDiagram
  payment_providers ||--o{ payment_routes : "provider_id"
  users ||--o{ checkout_sessions : "user_id"
  products ||--o{ checkout_sessions : "product_id"
  payments |o--o| checkout_sessions : "payment_id"
  payments ||--o{ payment_events : "payment_id"
  users ||--o{ saved_payment_methods : "user_id"
  saved_payment_methods |o--o{ subscriptions : "saved_payment_method_id"
  subscription_plans ||--o{ plan_content_items : "plan_id"
  series |o--o{ plan_content_items : "series_id"
  subscription_plans ||--o{ subscription_plan_translations : "plan_id"
  subscription_plans |o--o{ products : "plan_id"
  products ||--o{ product_store_skus : "product_id"
  products ||--o{ price_points : "product_id"
  users ||--o{ payments : "user_id"
  products |o--o{ payments : "product_id"
  subscriptions |o--o{ payments : "subscription_id"
  payments ||--o{ refunds : "payment_id"
  payments ||--o{ fiscal_receipts : "payment_id"
  refunds |o--o| fiscal_receipts : "refund_id"
  subscriptions |o--o{ checkout_sessions : "replaces_subscription_id"
  users ||--o{ subscriptions : "user_id"
  subscription_plans ||--o{ subscriptions : "plan_id"
  subscriptions |o--o| subscriptions : "superseded_by_id"
  users ||--o{ entitlements : "user_id"
  subscriptions |o--o{ entitlements : "subscription_id"
  subscription_plans |o--o{ entitlements : "plan_id"
  payments |o--o{ entitlements : "payment_id"
  entitlements ||--o{ entitlement_events : "entitlement_id"
  webhook_events ||--o| webhook_event_states : "webhook_event_id"
  payment_providers {
    uuid id PK
    text key UK
    enum store
    text adapter_key
    enum status
    int settlement_days
    int fee_bps
  }
  payment_routes {
    uuid provider_id FK
    text country_code
    enum platform
    enum product_type
    int priority
    text store_policy_ref
  }
  integration_credentials {
    uuid id PK
    text integration_key
    text name
    int key_version
    enum status
  }
  checkout_sessions {
    uuid id PK
    uuid user_id FK
    text merchant_reference UK
    text provider_session_id
    text redirect_url
    enum status
    int amount_minor
    int renewal_amount_minor
    text currency
    uuid replaces_subscription_id FK
    int extra_days
    uuid payment_id FK
    timestamptz expires_at
  }
  payment_events {
    uuid payment_id FK
    enum type
    int amount_minor
    text dedupe_key UK
    timestamptz occurred_at
  }
  saved_payment_methods {
    uuid id PK
    uuid user_id FK
    text provider_key
  }
  subscription_plans {
    uuid id PK
    text code UK
    text plan_group
    enum tier
    enum period
    enum content_access
    enum ad_experience
    int max_streams
    int max_devices
  }
  plan_content_items {
    uuid plan_id FK
    uuid series_id FK
    uuid genre_id FK
    uuid collection_id FK
  }
  subscription_plan_translations {
    uuid plan_id FK
    text language_code FK
  }
  products {
    uuid id PK
    enum type
    int coins
  }
  product_store_skus {
    uuid product_id FK
    enum store
    text store_product_id
  }
  price_points {
    uuid product_id FK
    enum store
    text country_code
    int amount_minor
    text currency
    timestamptz effective_to
  }
  payments {
    uuid id PK
    uuid user_id FK
    enum provider
    text provider_key
    text provider_transaction_id
    enum status
    enum settlement_status
    int gross_minor
    text currency
    bool is_test
    timestamptz captured_at
    timestamptz settled_at
  }
  refunds {
    uuid id PK
    uuid payment_id FK
    enum kind
    enum status
    text refund_reference UK
    text provider_refund_id
    int amount_minor
    int coins_clawed_back
    uuid approval_id FK
  }
  fiscal_receipts {
    uuid id PK
    uuid payment_id FK
    uuid refund_id FK
    enum kind
    enum status
    text number
    text url
  }
  subscriptions {
    uuid id PK
    uuid user_id FK
    enum provider
    text provider_subscription_id
    enum status
    timestamptz current_period_end
    int renewal_amount_minor
    text renewal_currency
    uuid next_plan_id FK
    int period_value_minor
    bool is_test
  }
  entitlements {
    uuid id PK
    uuid user_id FK
    enum source
    enum state
    enum plan_tier
    enum content_access
    timestamptz access_until
    int max_streams
    int version
  }
  entitlement_events {
    uuid entitlement_id FK
    enum event
    enum from_state
    enum to_state
  }
  webhook_events {
    enum source
    text provider_key
    text provider_event_id
    bool signature_valid
    text raw_body
  }
  webhook_event_states {
    uuid webhook_event_id PK
    enum status
    int attempts
    timestamptz next_attempt_at
  }
  fx_rates {
    uuid id PK
    timestamptz rate_date
    text currency
    numeric usd_per_unit
  }
```

### 2.9 Notifications

Inbox, deliveries, push tokens, campaigns. Written by: `notifications`.

- The id of a notification is derived from its dedupe key (UUIDv5), so a repeated event creates no second one. Each channel has its own delivery row.

```mermaid
erDiagram
  users ||--o{ notifications : "user_id"
  notification_campaigns |o--o{ notifications : "campaign_id"
  notifications ||--o{ notification_deliveries : "notification_id"
  push_tokens |o--o{ notification_deliveries : "push_token_id"
  users |o--o{ push_tokens : "user_id"
  users ||--o{ notification_preferences : "user_id"
  notification_campaigns {
    uuid id PK
    enum status
    uuid approval_id
  }
  notifications {
    uuid id PK
    uuid user_id FK
    timestamptz read_at
  }
  notification_deliveries {
    uuid notification_id FK
    enum channel
    enum status
    timestamptz scheduled_for
  }
  push_tokens {
    uuid user_id FK
    text token UK
  }
  notification_preferences {
    uuid user_id FK
    enum category
  }
```

### 2.10 Trust and safety

Reports, cases, copyright, strikes, consents, support, risk. Written by: `moderation`, `rights`, `security`.

- `voice_consents` and `likeness_releases` are evidence. Generation checks them, and the database refuses a cloned voice or a real likeness without them.

```mermaid
erDiagram
  users |o--o{ series : "owner_user_id"
  users |o--o{ reports : "reporter_user_id"
  series |o--o{ reports : "series_id"
  users |o--o{ reports : "target_user_id"
  moderation_cases |o--o{ reports : "moderation_case_id"
  series |o--o{ moderation_cases : "series_id"
  users |o--o{ moderation_cases : "target_user_id"
  moderation_cases ||--o{ moderation_actions : "case_id"
  moderation_cases ||--o{ moderation_appeals : "case_id"
  users ||--o{ moderation_appeals : "appellant_user_id"
  series |o--o{ copyright_records : "series_id"
  copyright_notices |o--o{ copyright_notices : "parent_notice_id"
  series |o--o{ copyright_notices : "series_id"
  moderation_cases |o--o{ copyright_notices : "moderation_case_id"
  users ||--o{ copyright_strikes : "user_id"
  copyright_notices ||--o{ copyright_strikes : "notice_id"
  users |o--o{ support_tickets : "user_id"
  support_tickets ||--o{ support_ticket_messages : "ticket_id"
  users |o--o{ risk_flags : "user_id"
  reports {
    uuid id PK
    enum priority
    enum status
    timestamptz sla_due_at
  }
  moderation_cases {
    uuid id PK
    enum priority
    enum status
  }
  moderation_actions {
    uuid case_id FK
    enum action
  }
  moderation_appeals {
    uuid id PK
    uuid case_id FK
    enum status
  }
  copyright_records {
    uuid id PK
    enum subject_type
    enum rights_type
    timestamptz ends_at
  }
  copyright_notices {
    uuid id PK
  }
  copyright_strikes {
    uuid user_id FK
  }
  voice_consents {
    uuid id PK
    enum status
    timestamptz term_end
    bool allows_cloning
  }
  likeness_releases {
    uuid id PK
    enum status
    timestamptz term_end
  }
  support_tickets {
    uuid id PK
    text reference UK
    enum status
  }
  support_ticket_messages {
    uuid ticket_id FK
    enum author
  }
  risk_flags {
    uuid user_id FK
    uuid device_id
    enum kind
    enum status
    int score
  }
```

### 2.11 Governance, finance and analytics

Audit, approvals, settings, flags, imports, settlements, bank lines, tax rates, expenses, reconciliation, exports, events. Written by: `kernel`, `approvals`, `finance`, `analytics`, `admin`.

- `audit_logs` is a hash chain. `app_audit_chain_breaks()` finds a changed or missing row.
- `staff_operations` stores the answer of a staff command by person, route and idempotency key. The same key with the same input answers again without doing it again. Rows are kept for 30 days.
- `analytics_events` is raw and short-lived. Dashboards read the daily tables.
- A `provider_settlement` is one payout or one expected payout. A CHECK verifies gross − refunds − chargebacks − fees − withheld tax + adjustments = net. Its lines point to the payment or refund they pay.
- `bank_statement_lines` are read-only facts of the bank. They are the only source for cash flow.
- Estimated and confirmed amounts are separate columns everywhere. No column and no view adds them.
- `episode_stats_daily` counts valid views by access method; the five numbers add up to `valid_views` (CHECK). `reached_buckets` has 20 steps for the drop-off curve.
- An approval with `is_owner_decision` has the same person as requester and decider. A trigger checks that this person holds the active role `owner`.
- A row that names an approval is accepted only while that approval is APPROVED, for the same action and the same account, and once (`app_needs_approval`, unique index on `approval_id`).

```mermaid
erDiagram
  reconciliation_runs ||--o{ reconciliation_items : "run_id"
  finance_imports |o--o{ provider_settlements : "import_id"
  provider_settlements ||--o{ provider_settlement_lines : "settlement_id"
  payments |o--o{ provider_settlement_lines : "payment_id"
  finance_imports ||--o{ bank_statement_lines : "import_id"
  provider_settlements |o--o{ bank_statement_lines : "settlement_id"
  expense_records |o--o{ bank_statement_lines : "expense_id"
  episodes ||--o{ episode_stats_daily : "episode_id"
  report_schedules |o--o{ staff_exports : "schedule_id"
  audit_logs {
    uuid id PK
    bigint seq UK
    uuid actor_user_id
    text action
    text entity_type
    text entity_id
    text prev_hash
    text hash
  }
  approvals {
    uuid id PK
    enum action
    enum status
    text payload_hash
    uuid requested_by_id
    uuid decided_by_id
    bool is_owner_decision
    uuid target_user_id
    timestamptz expires_at
  }
  staff_operations {
    uuid id PK
    uuid actor_id
    text route_id
    text idempotency_key
    text request_hash
    jsonb response
  }
  finance_imports {
    uuid id PK
    enum kind
    enum status
    text source_key
    text content_sha256 UK
  }
  provider_settlements {
    uuid id PK
    text source_key
    text settlement_ref
    enum status
    bigint gross_minor
    bigint net_minor
    text currency
  }
  provider_settlement_lines {
    uuid settlement_id FK
    enum type
    uuid payment_id FK
    enum match_status
  }
  bank_statement_lines {
    uuid import_id FK
    bigint amount_minor
    text currency
    enum category
    enum match_status
  }
  tax_rates {
    text country_code
    enum kind
    int rate_bps
    date effective_from
  }
  staff_exports {
    uuid id PK
    enum format
    enum status
  }
  report_schedules {
    uuid id PK
    enum frequency
  }
  episode_stats_daily {
    uuid episode_id FK
    date date
    int valid_views
    int suspicious_views
  }
  platform_settings {
    text key PK
    jsonb value
    int version
  }
  feature_flags {
    text key PK
    bool enabled
    bool is_kill_switch
  }
  ranking_configs {
    uuid id PK
    bool is_active
  }
  reconciliation_runs {
    uuid id PK
    enum kind
    enum status
  }
  reconciliation_items {
    uuid run_id FK
    enum issue
    uuid entity_id
    enum status
  }
  expense_records {
    uuid id PK
    enum category
    bigint usd_micros
  }
  analytics_events {
    uuid id
    timestamptz occurred_at
    text event_name
    bool is_test
  }
  analytics_daily_metrics {
    timestamptz date
    text metric
    enum basis
  }
  series_stats_daily {
    uuid series_id FK
    timestamptz date
  }
```

### 2.12 AI gateway

Registry, credentials, prices, routing, budgets, jobs, attempts, costs. Written by: `ai`.

- A price is a versioned row, so an old cost can always be explained.
- `ai_budgets.scope_key` names one limit, for example a project or a month. Reservations are per attempt.
- A job may have several attempts. `provider_idempotency_key` is `{job}:{attempt}`.
- `ai_safety_terms` are names and terms that a prompt may not contain: works of others, and real people without a release (BR-1330, BR-1331). They are checked before a prompt leaves the server.

```mermaid
erDiagram
  ai_providers ||--o{ provider_credentials : "provider_id"
  ai_providers ||--o{ ai_models : "provider_id"
  ai_models ||--o{ ai_model_prices : "model_id"
  ai_models ||--o| ai_model_circuits : "model_id"
  ai_models |o--o{ ai_configurations : "default_model_id"
  ai_configurations ||--o{ ai_configuration_fallbacks : "configuration_id"
  ai_models ||--o{ ai_configuration_fallbacks : "model_id"
  prompt_templates ||--o{ prompt_template_versions : "template_id"
  ai_providers |o--o{ ai_budgets : "provider_id"
  ai_budgets ||--o{ ai_budget_reservations : "budget_id"
  generation_jobs ||--o{ ai_budget_reservations : "job_id"
  ai_configurations |o--o{ generation_jobs : "configuration_id"
  ai_models |o--o{ generation_jobs : "selected_model_id"
  prompt_template_versions |o--o{ generation_jobs : "prompt_template_version_id"
  generation_jobs ||--o{ generation_attempts : "job_id"
  ai_models ||--o{ generation_attempts : "model_id"
  ai_providers ||--o{ generation_attempts : "provider_id"
  generation_jobs ||--o{ generation_cost_lines : "job_id"
  generation_attempts ||--o{ generation_cost_lines : "attempt_id"
  ai_providers ||--o{ generation_cost_lines : "provider_id"
  ai_models ||--o{ generation_cost_lines : "model_id"
  generation_jobs ||--o{ generation_results : "job_id"
  generation_attempts ||--o{ generation_results : "attempt_id"
  ai_providers {
    uuid id PK
    text key UK
    text adapter_key
    enum status
    bool is_mock
  }
  provider_credentials {
    uuid provider_id FK
    bytea ciphertext
    int key_version
    text fingerprint
    enum status
  }
  ai_models {
    uuid id PK
    text key UK
    enum_array task_types
    jsonb capabilities
    enum cost_class
    enum lifecycle
    bool is_enabled
    bool commercial_use_allowed
    int max_concurrency
  }
  ai_model_prices {
    uuid model_id FK
    int price_version
    enum unit
    bigint amount_micros_usd
    timestamptz effective_to
  }
  ai_model_circuits {
    uuid model_id PK
    enum state
    int window_calls
    int window_failures
  }
  ai_configurations {
    enum task_type
    enum scope
    uuid project_id FK
    uuid default_model_id FK
    enum routing_mode
    bool is_active
  }
  ai_configuration_fallbacks {
    uuid configuration_id FK
    uuid model_id FK
    int position
  }
  prompt_templates {
    uuid id PK
    text key UK
  }
  prompt_template_versions {
    uuid template_id FK
    int version
    enum status
    text content_hash
  }
  ai_budgets {
    enum scope
    text scope_key UK
    bigint limit_micros_usd
    bigint reserved_micros_usd
    bigint spent_micros_usd
    int max_jobs
    int job_count
  }
  ai_budget_reservations {
    uuid budget_id FK
    uuid job_id FK
    int attempt_no
    bigint amount_micros_usd
    enum status
  }
  generation_jobs {
    uuid id PK
    text idempotency_key UK
    enum task_type
    enum status
    int priority
    bigint estimate_micros_usd
    bigint cost_cap_micros_usd
    timestamptz cancel_requested_at
    timestamptz dead_lettered_at
  }
  generation_attempts {
    uuid job_id FK
    int attempt_no
    uuid model_id FK
    enum status
    text provider_request_id
    text provider_idempotency_key
  }
  generation_cost_lines {
    uuid job_id FK
    uuid attempt_id FK
    enum unit
    numeric units
    bigint actual_micros_usd
  }
  ai_safety_terms {
    uuid id PK
    enum list
    text term
  }
  generation_results {
    uuid job_id FK
    uuid attempt_id FK
    enum kind
    uuid asset_id FK
    text content_hash
    bool is_selected
  }
```

### 2.13 Studio: story and shots

Story Bible, scripts, scenes, shots, storyboards. Written by: `studio`.

- Versions with a `content_hash` are what people approve. A text change makes a new version.

```mermaid
erDiagram
  series |o--o| production_projects : "series_id"
  production_projects ||--o{ project_members : "project_id"
  production_projects ||--o| story_bibles : "project_id"
  story_bibles ||--o{ story_bible_versions : "bible_id"
  production_projects ||--o{ episode_summaries : "project_id"
  production_projects ||--o{ locations : "project_id"
  locations ||--o{ location_references : "location_id"
  production_projects ||--o{ scripts : "project_id"
  scripts ||--o{ script_versions : "script_id"
  story_bible_versions |o--o{ script_versions : "story_bible_version_id"
  production_projects ||--o{ scenes : "project_id"
  script_versions ||--o{ scenes : "script_version_id"
  locations |o--o{ scenes : "location_id"
  scenes ||--o{ scene_characters : "scene_id"
  characters ||--o{ scene_characters : "character_id"
  scenes ||--o{ scene_references : "scene_id"
  script_versions ||--o{ dialogue_lines : "script_version_id"
  scenes |o--o{ dialogue_lines : "scene_id"
  characters |o--o{ dialogue_lines : "character_id"
  scenes ||--o{ shots : "scene_id"
  shots ||--o{ shot_references : "shot_id"
  storyboards ||--o{ storyboard_frames : "storyboard_id"
  scenes |o--o{ storyboard_frames : "scene_id"
  shots |o--o{ storyboard_frames : "shot_id"
  production_projects ||--o{ characters : "project_id"
  production_projects {
    uuid id PK
    uuid series_id UK
    uuid owner_id FK
    bool publishable
  }
  project_members {
    uuid project_id FK
    uuid user_id FK
  }
  story_bibles {
    uuid project_id UK
  }
  story_bible_versions {
    int version
    uuid bible_id FK
    text content_hash
  }
  episode_summaries {
    uuid episode_id FK
    uuid project_id FK
    int version
  }
  locations {
    uuid project_id FK
  }
  location_references {
    uuid location_id FK
  }
  scripts {
    uuid id PK
    uuid episode_id UK
  }
  script_versions {
    uuid script_id FK
    int version
    text content_hash
    text_array removed_from_board
  }
  scenes {
    uuid id PK
    uuid script_version_id FK
    int scene_number
    text content_hash
  }
  scene_characters {
    uuid scene_id FK
    uuid character_id FK
  }
  scene_references {
    uuid scene_id FK
  }
  dialogue_lines {
    uuid scene_id FK
    uuid script_version_id FK
    int line_no
  }
  shots {
    uuid id PK
    uuid scene_id FK
    int shot_number
    bool is_prompt_refused
    enum status
  }
  shot_references {
    uuid shot_id FK
  }
  storyboards {
    uuid id PK
    uuid episode_id FK
    int version
    text content_hash
  }
  storyboard_frames {
    uuid storyboard_id FK
  }
```

### 2.14 Studio: pipeline, gates, localization

Projects, stage runs, approvals, rights checklist, translation. Written by: `studio-core`, `localization`.

- `gate_approvals.artifact_hash` ties a decision to exact content.
- `production_stage_runs.input_hashes` decides whether work can be reused.

```mermaid
erDiagram
  series |o--o| production_projects : "series_id"
  languages ||--o{ production_projects : "original_language_code"
  series ||--o{ episodes : "series_id"
  languages ||--o{ episodes : "original_language_code"
  production_projects ||--o{ production_stage_runs : "project_id"
  episodes |o--o{ production_stage_runs : "episode_id"
  production_projects |o--o{ gate_approvals : "project_id"
  episodes |o--o{ gate_approvals : "episode_id"
  episodes ||--o{ rights_checklists : "episode_id"
  production_projects ||--o{ studio_comments : "project_id"
  studio_comments |o--o{ studio_comments : "parent_id"
  production_projects |o--o{ localization_jobs : "project_id"
  episodes ||--o{ localization_jobs : "episode_id"
  languages ||--o{ localization_jobs : "source_language_code"
  languages ||--o{ localization_jobs : "target_language_code"
  dialogue_lines ||--o{ translations : "dialogue_line_id"
  episodes ||--o{ translations : "episode_id"
  languages ||--o{ translations : "language_code"
  localization_jobs |o--o{ translations : "localization_job_id"
  series ||--o{ glossary_terms : "series_id"
  languages ||--o{ glossary_terms : "language_code"
  series ||--o{ localization_auto_publish_policies : "series_id"
  languages ||--o{ localization_auto_publish_policies : "language_code"
  languages ||--o{ series : "original_language_code"
  production_stage_runs {
    enum stage
    text subject_key
    int attempt
    enum state
    jsonb input_hashes
    jsonb output_refs
  }
  gate_approvals {
    enum gate
    enum artifact_type
    uuid artifact_id
    text artifact_hash
    text language_code
    enum decision
    timestamptz invalidated_at
  }
  rights_checklists {
    uuid episode_id FK
    int version
    enum status
    text content_hash
  }
  studio_comments {
    uuid id PK
  }
  localization_jobs {
    uuid episode_id FK
    text target_language_code FK
    enum status
  }
  translations {
    uuid dialogue_line_id FK
    text language_code FK
    enum status
  }
  glossary_terms {
    uuid id PK
    uuid series_id FK
    text language_code FK
    bool locked
  }
  localization_auto_publish_policies {
    uuid series_id FK
    text language_code FK
    enum track_type
    uuid approval_id
    timestamptz expires_at
  }
```

### 2.15 Character identity

Characters, locked identity versions, references, outfits, voices, checks. Written by: `characters`.

- One `LOCKED` version per character. Scenes and generated files point to the version they used.

```mermaid
erDiagram
  production_projects ||--o{ characters : "project_id"
  characters ||--o{ character_relationships : "from_id"
  characters ||--o{ character_relationships : "to_id"
  characters ||--o{ character_identity_versions : "character_id"
  character_identity_versions |o--o{ character_identity_versions : "based_on_version_id"
  character_identity_versions |o--o{ character_identity_versions : "superseded_by_version_id"
  characters ||--o{ character_references : "character_id"
  character_identity_versions |o--o{ character_references : "character_id"
  character_outfits |o--o{ character_references : "character_id"
  characters ||--o{ character_outfits : "character_id"
  characters ||--o{ character_provider_assets : "character_id"
  production_projects |o--o{ voice_profiles : "project_id"
  characters ||--o{ character_voice_assignments : "character_id"
  voice_profiles ||--o{ character_voice_assignments : "voice_profile_id"
  character_identity_versions ||--o{ character_identity_checks : "identity_version_id"
  characters {
    uuid id PK
    uuid project_id FK
    text slug
    enum role
    bool is_real_person
    text content_hash
  }
  character_relationships {
    uuid id PK
  }
  character_identity_versions {
    uuid character_id FK
    int version
    enum state
    int age_years
    jsonb profile
    text content_hash
    uuid superseded_by_version_id FK
  }
  character_references {
    uuid character_id FK
    uuid identity_version_id
    enum kind
    bool is_primary
    uuid asset_id FK
  }
  character_outfits {
    uuid id PK
    uuid character_id FK
  }
  character_provider_assets {
    uuid character_id FK
    uuid provider_id FK
    text provider_asset_id
  }
  voice_profiles {
    uuid id PK
    enum origin
    uuid consent_id FK
    enum status
  }
  character_voice_assignments {
    uuid character_id FK
    text language_code FK
    uuid voice_profile_id FK
  }
  character_identity_checks {
    uuid identity_version_id FK
    uuid shot_id FK
    enum method
    text measured_by
    numeric score
    numeric threshold
    enum verdict
  }
```

### 2.16 Quality and model evaluation

Reviews by rubric, benchmarks, recommendations. Written by: `quality`.

- Suites and prompts freeze when published, so runs of different dates can be compared.

```mermaid
erDiagram
  benchmark_results |o--o{ quality_reviews : "benchmark_result_id"
  ai_models |o--o{ quality_reviews : "reviewer_model_id"
  generation_jobs |o--o{ quality_reviews : "regeneration_job_id"
  quality_reviews ||--o{ quality_review_scores : "review_id"
  benchmark_suites ||--o{ benchmark_prompts : "suite_id"
  benchmark_suites ||--o{ benchmark_runs : "suite_id"
  ai_models ||--o{ benchmark_runs : "model_id"
  benchmark_runs ||--o{ benchmark_results : "run_id"
  benchmark_prompts ||--o{ benchmark_results : "prompt_id"
  generation_jobs |o--o{ benchmark_results : "generation_job_id"
  ai_models ||--o{ model_recommendations : "model_id"
  benchmark_runs ||--o{ model_recommendations : "benchmark_run_id"
  ai_models |o--o{ generation_jobs : "selected_model_id"
  quality_reviews {
    uuid id PK
    enum subject_type
    enum stage
    enum reviewer_kind
    text rubric_version
    numeric overall_score
    enum verdict
    uuid regeneration_job_id FK
  }
  quality_review_scores {
    uuid review_id FK
    text criterion
    numeric score
    bool passed
    int at_ms
  }
  benchmark_suites {
    uuid id PK
    text key
    int version
    enum task_type
    timestamptz published_at
  }
  benchmark_prompts {
    uuid suite_id FK
  }
  benchmark_runs {
    uuid suite_id FK
    uuid model_id FK
    enum status
    numeric overall_score
    bool is_test
  }
  benchmark_results {
    uuid run_id FK
    uuid prompt_id FK
    int sample_no
    bigint cost_micros_usd
    int latency_ms
  }
  model_recommendations {
    enum task_type
    enum routing_mode
    int rank
    uuid model_id FK
    uuid benchmark_run_id FK
    timestamptz superseded_at
  }
```

### 2.17 Security and operations

Security events, dead letters, metric samples. Written by: `kernel`.

```mermaid
erDiagram
  security_events {
    timestamptz occurred_at
    enum type
    enum severity
    text account_key_hash
    text ip_hash
  }
  dead_letter_jobs {
    text queue
    text boss_job_id
    jsonb payload
    enum status
    text replayed_job_id
  }
  metric_samples {
    timestamptz sampled_at
    text metric
    text dimensions_key
    numeric value
  }
```

### 2.18 SEO

Public page metadata, redirects, editorial pages, search performance. Written by: `seo`.

- `is_indexable` has a CHECK behind it: a page needs human-reviewed text whose hash has not changed since.

```mermaid
erDiagram
  languages ||--o{ seo_pages : "language_code"
  seo_pages ||--o{ slug_redirects : "seo_page_id"
  editorial_pages ||--o{ editorial_page_translations : "page_id"
  languages ||--o{ editorial_page_translations : "language_code"
  seo_pages {
    enum entity_type
    text entity_key
    text language_code FK
    text slug
    text content_hash
    text approved_content_hash
    bool is_indexable
  }
  editorial_pages {
    uuid id PK
    enum kind
    enum status
  }
  editorial_page_translations {
    uuid page_id FK
    text language_code FK
  }
  search_performance_daily {
    timestamptz date
  }
```

### 2.19 Marketing

Accounts, campaigns, posts, links, attribution, experiments. Written by: `marketing`.

- A post variant can reach `SCHEDULED` or later only with an approval of its exact hash or a live automation grant.

```mermaid
erDiagram
  marketing_campaigns |o--o{ marketing_automation_grants : "campaign_id"
  social_accounts |o--o{ marketing_automation_grants : "social_account_id"
  marketing_campaigns |o--o{ marketing_posts : "campaign_id"
  marketing_posts ||--o{ marketing_post_variants : "post_id"
  social_accounts |o--o{ marketing_post_variants : "social_account_id"
  marketing_links |o--o{ marketing_post_variants : "link_id"
  marketing_automation_grants |o--o{ marketing_post_variants : "automation_grant_id"
  marketing_campaigns |o--o{ marketing_links : "campaign_id"
  social_accounts ||--o{ social_metrics_daily : "social_account_id"
  marketing_post_variants |o--o{ social_metrics_daily : "post_variant_id"
  marketing_campaigns |o--o{ experiments : "campaign_id"
  experiments ||--o{ experiment_variants : "experiment_id"
  marketing_post_variants |o--o{ experiment_variants : "post_variant_id"
  experiment_variants ||--o{ experiment_results : "variant_id"
  social_accounts {
    uuid id PK
    enum platform
    enum status
  }
  marketing_campaigns {
    uuid id PK
    uuid project_id FK
    enum status
  }
  marketing_automation_grants {
    uuid campaign_id FK
    uuid social_account_id FK
    int max_posts_per_day
    timestamptz expires_at
    timestamptz revoked_at
  }
  marketing_posts {
    uuid id PK
    uuid campaign_id FK
  }
  marketing_post_variants {
    uuid post_id FK
    enum platform
    uuid social_account_id FK
    text content_hash
    enum status
    uuid automation_grant_id FK
    timestamptz scheduled_at
  }
  marketing_links {
    uuid id PK
    text code UK
    text destination_path
  }
  attribution_touches {
    uuid link_id
    timestamptz occurred_at
    enum channel
    text visitor_key
  }
  attribution_conversions {
    uuid id PK
    enum type
    uuid subject_id
    uuid touch_id
  }
  social_metrics_daily {
    uuid social_account_id FK
    timestamptz date
  }
  experiments {
    uuid id PK
    enum status
    text key UK
  }
  experiment_variants {
    uuid experiment_id FK
    bool is_control
    bool is_winner
  }
  experiment_results {
    uuid id PK
    uuid variant_id FK
    timestamptz date
    text metric
  }
```

### 2.20 Branding

Brand kits and production brand assets. Written by: `branding`.

- One approved version per kit. Approved files do not change; a change is a new version.

```mermaid
erDiagram
  production_projects |o--o{ media_assets : "project_id"
  production_projects |o--o| brand_kits : "project_id"
  brand_kits ||--o{ brand_kit_versions : "brand_kit_id"
  media_assets |o--o{ brand_kit_versions : "book_asset_id"
  production_projects |o--o{ brand_assets : "project_id"
  brand_kit_versions |o--o{ brand_assets : "brand_kit_version_id"
  media_assets ||--o{ brand_assets : "media_asset_id"
  brand_assets |o--o{ brand_assets : "source_asset_id"
  brand_kits {
    uuid id PK
    uuid project_id UK
  }
  brand_kit_versions {
    uuid brand_kit_id FK
    int version
    enum status
  }
  brand_assets {
    uuid lineage_id
    int version
    enum kind
    enum status
    uuid brand_kit_version_id FK
    uuid media_asset_id FK
    bool commercial_use
    jsonb license
  }
```

## 3. Invariants and where they are enforced

**T** is a trigger, **C** a CHECK, **U** a unique index, **F** a foreign key, **S** the service. Where only S is named, the database does not protect the rule, so it needs a test.

### 3.1 Wallet

| Invariant | Enforced by |
|---|---|
| Ledger, operations and debt ledger are append-only | T `trg_coin_transactions_append_only`, `trg_coin_operations_append_only`, `trg_wallet_debt_ledger_append_only` |
| Ledger numbers have no gaps; each row continues the previous balance; lot, bucket and owner match | T `trg_coin_transactions_before_insert`, which also locks the wallet · U `(wallet_id, seq)` |
| Cached balances = sum of lots = last ledger balance; debt = sum of the debt ledger | T `trg_*_reconcile`, deferred to commit |
| A balance is never negative; a lot never exceeds its amount | C `ck_coin_wallets_nonneg`, `ck_coin_lots_amounts` |
| Only `remaining` of a lot changes | T `trg_coin_lots_guard_update` |
| BONUS coins expire, PURCHASED do not; TEST coins exist only in test rows | C `ck_coin_lots_bucket_rules`, `ck_coin_transactions_currency` |
| One effect per idempotency key | U `coin_operations (user_id, operation_type, idempotency_key)` |
| Purchase credit needs a captured and verified payment of the same person and environment, and one payment is credited once, whatever key the caller used | T `trg_coin_lots_payment` · U `ux_coin_lots_payment` · C `ck_coin_transactions_type_bucket` |
| Sandbox money gives something only to a test account | T `trg_coin_lots_test_account`, `trg_entitlements_test_account` |
| A staff grant has a reason; above 5,000 coins also an approval | C `ck_coin_operations_staff`, `ck_coin_operations_four_eyes` |
| The limits for small grants add up over a rolling window (BR-853) | **S** `ApprovalsService`, under the locks of `app_lock_four_eyes(staff, user)` |
| A lot expires once | U `ux_coin_transactions_expiry_per_lot` |
| Spending order, expired lots not spendable, price and coins seen by the user | **S** `WalletService` |
| A frozen wallet cannot spend | **S**, under the wallet lock |

### 3.2 Access and money

| Invariant | Enforced by |
|---|---|
| One permanent unlock per user and episode, from any source | U `(user_id, episode_id)` |
| **At most `daily_limit` rewarded unlocks per account and day** | Lock and conditional update in `app_take_reward_slot()` · C `ck_daily_reward_counters_limit` · U `ux_rewarded_unlocks_slot` · T `trg_daily_reward_counters_guard`, `trg_rewarded_unlocks_guard` |
| A rewarded unlock has a verified ad session of the same user; one provider event backs one unlock | T `trg_rewarded_unlocks_guard` · U `ux_rewarded_unlocks_provider_event` |
| The states of an attempt run in order; evidence and result do not change; only REVERSED follows UNLOCKED | T `trg_rewarded_unlocks_guard` · C `ck_rewarded_unlocks_states`, `ck_rewarded_unlocks_unlocked` |
| One starting attempt per account, one running attempt per title | U `ux_rewarded_unlocks_starting`, `ux_rewarded_unlocks_open` |
| A policy version does not change; one live version per country and platform | T `trg_rewarded_unlock_policies_guard` · U `ux_rewarded_unlock_policies_live` |
| Limits per week and per title, and the pause between unlocks | `app_complete_rewarded_unlock()`, under the lock of the counter. The copy in the attempt equals the policy: T `trg_rewarded_unlocks_guard` |
| A proof that arrives late counts only with a signed time inside the attempt | T `trg_rewarded_unlocks_guard` |
| Account age, e-mail, risk; no ad while access exists | **S** `RewardedUnlocksService`, under the same lock |
| A film has one episode; the type is frozen after publication | T `trg_episodes_film_rules`, `trg_series_content_type_guard` · C `ck_series_content_type` |
| A coin unlock has an operation, and the price charged is the price stored | C `ck_episode_unlocks_source`, `ck_episode_unlocks_links` |
| An unlock is never deleted and can be revoked once | T `trg_episode_unlocks_no_delete`, `trg_episode_unlocks_guard_update` |
| A provider transaction is booked once | U `payments (provider, provider_key, provider_transaction_id)` |
| Owner, provider and environment of a payment never change; amount and product only while it is PENDING; capture, verification and credit are written once; a finished payment does not go back | T `trg_payments_guard_update` |
| A pass is given once for one payment | U `ux_entitlements_pass_payment` · T `trg_entitlements_payment` |
| All refunds of a payment together never exceed the captured amount, whoever reports them, also two at once; a dispute may come on top; never take back more coins than were credited | T `trg_refunds_guard`, which locks the payment (BR-728) |
| Payment, amount and references of a refund never change; its states run in order | T `trg_refunds_guard` · U `refunds (refund_reference)` |
| One receipt for a sale, one for a refund; never deleted | U `ux_fiscal_receipts_sale`, `(refund_id)` · T `trg_fiscal_receipts_no_delete` |
| Sandbox payments are test data and never expect a settlement | C `ck_payments_sandbox` |
| An order does not change after the checkout started; a payment fact is written once | T `trg_checkout_sessions_guard`, `trg_payment_events_append_only` · U `payment_events (dedupe_key)` |
| A provider inside a mobile app is the store, or has a policy reference | T `trg_payment_routes_guard` |
| A payout adds up; a bank booking does not change | C `ck_provider_settlements_arithmetic` · T `trg_bank_statement_lines_guard` |
| Amount, currency and reference of a callback equal the order; the state comes from the provider | **S** `confirmCheckout` |
| A webhook event is stored once and does not change | U `(source, provider_key, provider_event_id)` · T `trg_webhook_events_append_only` |
| One live subscription per plan group and store; one live entitlement per subscription | U `ux_subscriptions_live_per_group`, `ux_entitlements_live_per_subscription` |
| An ad without a proof of the network opens nothing, unless the owner allowed it; then it keeps the state CLIENT_ATTESTED. It never gives coins | T `trg_rewarded_unlocks_guard` · C `ck_rewarded_unlocks_unlocked`, `ck_ad_sessions_slot`, `ck_ad_providers_values` |
| A verified ad view for coins is credited once | U `ad_sessions (network, provider_transaction_id)`, `rewards (source, source_ref)` |
| One daily claim per user and per device | U `daily_check_ins (user_id, reward_day)`, `(device_id, reward_day)` |
| A playback token lives 10 minutes at most | C `ck_playback_sessions_times` |
| Two people for sensitive commands, or the owner alone and flagged; nothing but state, decision and result changes after the request, also in a column that is added later; nobody approves after the deadline; a closed request stays closed | C `ck_approvals_four_eyes` · T `trg_approvals_owner_decision`, `trg_approvals_guard_update` |
| An approval is used for its own action, its own account, and once | T `app_needs_approval()` on seven tables with `approval_id` (not `audit_logs` and `notification_campaigns`) · U `ux_*_approval`, `coin_operations (approval_id, user_id)` |
| A second owner needs an approval; the last active owner stays | T `trg_user_role_assignments_owner`, `trg_user_role_assignments_keep_owner`, `trg_users_keep_owner` (at commit) |
| A staff command runs once for one key | U `staff_operations (actor_id, route_id, idempotency_key)` · T `trg_staff_operations_append_only` |
| Resolver order, entitlement transitions, stream limit, earn cap, promo limits | **S**, with row or advisory locks |

### 3.3 Content, production and growth

| Invariant | Enforced by |
|---|---|
| Episode order is unique and frozen after first publication; REMOVED is final | U `ux_episodes_series_sequence` · T `trg_episodes_guard_update` |
| A published episode has a video and a date | C `ck_episodes_published` |
| A file is usable only when scanned, hashed and measured | C `ck_media_assets_ready`, `ck_media_assets_scan` |
| One published track per language and kind; one default audio; approval before publishing | U `ux_audio_tracks_published`, `ux_audio_tracks_default`, `ux_subtitle_tracks_published` · C `ck_audio_tracks_published`, `ck_subtitle_tracks_published` |
| **All gates passed before publication (BR-1001)** | **S** `CatalogService.transitionEpisode` with the publication checks. The database does not check it |
| A gate decision is bound to a hash and can only be invalidated | C `ck_gate_approvals_hash` · U `ux_gate_approvals_valid` · T `trg_gate_approvals_guard_update` |
| Identity states run in order; one LOCKED version; a locked version and its references do not change | T `trg_character_identity_versions_state`, `*_freeze` · U `ux_character_identity_versions_locked` |
| A locked character has an age; a real likeness has a release; a cloned voice has a consent | C `ck_character_identity_versions_age`, `ck_characters_likeness`, `ck_voice_profiles_consent` |
| Attempts, fallbacks and cost cap of an AI job are bounded; no attempt after cancellation | C `ck_generation_jobs_bounds` · T `trg_generation_attempts_cancel_guard` |
| Every cost line stays | T `trg_generation_cost_lines_append_only` |
| A budget is never over-reserved | **S**: conditional `UPDATE` with the limit in `WHERE` |
| Only one run of a stage per subject | U `ux_production_stage_runs_running` |
| A post needs an approval of its exact hash or a live grant with a free slot, and approved assets | T `trg_marketing_post_variants_guard` |
| Benchmarks freeze when published; a recommendation has a matching run | T `trg_benchmark_suites_freeze`, `trg_benchmark_prompts_freeze`, `trg_model_recommendations_evidence` |
| A page is indexable only with reviewed, unchanged text | C `ck_seo_pages_index_gate`. Thin pages and 18+: **S** |
| An experiment does not change after the start | T `trg_experiments_freeze`, `trg_experiment_variants_freeze` |
| A dead letter is replayed or discarded by a person | C `ck_dead_letter_jobs_state` |

### 3.4 Append-only, retention and TRUNCATE

Rows with a purge age can be deleted only by the job `retention.purge`, which sets `app.allow_purge = 'on'` with `SET LOCAL`, and only when older than the age in the trigger.

| Age | Tables |
|---|---|
| Never deleted | `coin_transactions` `coin_operations` `wallet_debt_ledger` `coin_wallets` `coin_lots` `episode_unlocks` `rewarded_unlocks` `daily_reward_counters` `rewarded_unlock_policies` `checkout_sessions` `payments` `payment_events` `provider_settlements` `provider_settlement_lines` `bank_statement_lines` `refunds` `fiscal_receipts` `subscriptions` `entitlements` `entitlement_events` `generation_cost_lines` `expense_records` `approvals` `users` `marketing_automation_grants` |
| 7 years | `audit_logs` `webhook_events` `attribution_conversions` |
| 13 months | `analytics_events` `advertising_events` `attribution_touches` |
| 90 days | `security_events` `metric_samples` |
| 30 days | `staff_operations` |
| Insert-only, deleted with the owner | `consent_records` `legal_acceptances` `story_bible_versions` `upload_scans` `slug_redirects` `quality_review_scores` |

These switches protect against mistakes, not against an attacker with the application's password. The protection against that is the role split in section 6.3: the application role does not own the tables, so it cannot disable a trigger.

`TRUNCATE` of protected tables works only in a database whose name ends in `_test`, with `app.allow_truncate = 'on'`. Test suites use that.

### 3.5 Database errors

`AllExceptionsFilter` maps them. The message of the database never reaches a client.

| SQLSTATE | Meaning | Answer |
|---|---|---|
| `VY001` | Change of an append-only or frozen row | 500 `INTERNAL_ERROR`, alert |
| `VY002` | Ledger continuity broken | 500 `INTERNAL_ERROR`, alert |
| `VY003` | Wallet does not reconcile at commit | 500 `INTERNAL_ERROR`, alert. Everything was rolled back |
| `VY004` | Episode order is locked | 409 `SEQUENCE_LOCKED` |
| `VY005` | TRUNCATE blocked | 500 `INTERNAL_ERROR`, alert |
| `VY006` | State change not allowed | 409 `INVALID_STATE` |
| `23505` | Unique violation | The service handles the expected ones; else 409 `UNIQUE_CONSTRAINT` |
| `23514`, `23503` | CHECK or foreign key | 500 `INTERNAL_ERROR`, alert: validation should have caught it |
| `40001`, `40P01` | Serialization, deadlock | Retried up to 3 times by `inTransaction` |

## 4. Indexes

Rule: an index exists for a constraint, a query in the code, or a job. Names `ux_*` and `ix_*_p` are written by hand in the SQL files; the others come from Prisma.

### 4.1 Hot paths

| Query | Index |
|---|---|
| Resolver: unlocks of a user for up to 100 episodes | U `episode_unlocks (user_id, episode_id)` |
| Resolver: live rewarded unlocks | `ix_rewarded_unlocks_live_p` where `UNLOCKED` |
| Daily counter, quota | U `daily_reward_counters (user_id, reward_day)` |
| Attempts to expire | `ix_rewarded_unlocks_expiry_p (expires_at)` where the attempt is running |
| Receipts to issue | `fiscal_receipts (status, created_at)` |
| Open checkouts, due renewals, unsettled payments | `ix_checkout_sessions_open_p`, `ix_subscriptions_charge_p`, `ix_payments_unsettled_p` |
| Resolver: live entitlement | `ix_entitlements_access_p (user_id, access_until)` where `ACTIVE` or `GRACE` |
| Resolver: admin grants | `ix_access_grants_active_p (user_id)` where not revoked |
| Wallet: spendable lots | `ix_coin_lots_spendable_p (wallet_id, bucket, expires_at, created_at)` where `remaining > 0` |
| Wallet: replay of a key, next ledger number, history | U `(user_id, operation_type, idempotency_key)`, U `(wallet_id, seq)`, `(user_id, created_at DESC)` |
| Progress upsert, continue watching | U `watch_progress (user_id, episode_id)`, `(user_id, updated_at DESC)`, the same two for guests |
| Stream limit | `ix_playback_sessions_live_p (user_id, lease_expires_at)` and `ix_playback_sessions_live_guest_p` for guests, where not ended |
| Series page, episode list | U `series (slug)`, `episodes (series_id, status, sequence_index)` |
| New and popular series | `series (status, published_at)`, `(status, latest_episode_published_at)`, U `series_stats_daily (series_id, date)` |
| Title search | GIN `ix_series_translations_title_trgm` |
| Session and guest lookup | U `refresh_tokens (token_hash)`, U `guest_sessions (token_hash)` |
| Sign-in delay | `security_events (account_key_hash, occurred_at)`, `(ip_hash, occurred_at)` |
| Scheduled publication | `ix_episodes_scheduled_p (publish_at)` where `SCHEDULED` |
| AI dispatch, status checks | `ix_generation_jobs_dispatch_p`, `ix_generation_attempts_inflight_p` |
| Sitemap | `ix_seo_pages_sitemap_p` where indexable |
| Events by time | BRIN on `occurred_at` of event tables: rows arrive in time order, so a tiny index is enough for range scans and purges |

### 4.2 Why partial indexes

Job and state tables keep all finished rows, but queries want the few open ones. A partial index holds only those, stays in memory and costs nothing for finished rows. The partial **unique** ones are also business rules, for example one LOCKED identity.

**Verified:** after all SQL files, `prisma migrate diff` from the database to `schema.prisma` is empty. Prisma 6.19 does not see the partial indexes, CHECKs and triggers as drift, so later generated migrations do not drop them.

### 4.3 Known gaps

| Gap | Effect | When to fix |
|---|---|---|
| 209 of the 452 foreign keys have no full leading index, 26 of them to `media_assets` | Only deleting a parent is slow. Most parents are never deleted | `generation_results (asset_id)` before the purge of unused AI files runs. Others when a delete appears in `pg_stat_statements` |
| Title search covers titles only | No search by description or character | With the search trigger in ARCHITECTURE §25 |

An index that is not used for 60 days in production (`pg_stat_user_indexes`) is a candidate for removal, except constraint indexes. With 751 indexes on 221 tables this review matters: every index slows writes.

## 5. Growth

Planning load from NFR-PERF-13: 100,000 daily viewers, 5,000 concurrent streams, 300 API requests/s, 50 unlocks/s. These are assumptions, not forecasts.

**Arithmetic that the plan must respect:** 5,000 streams with progress every 10 s and a heartbeat every 30 s are 667 requests/s, more than the 300 requests/s of the same NFR. Clients therefore record progress every 10 s but may send it in one batch per 30 s plus on pause, end and background. Two calls per 30 s are still 333 requests/s. The load test at 3 times the target must use these numbers.

| Table | Growth driver | Estimate at that load | Plan |
|---|---|---|---|
| `analytics_events` | About 60 events per viewer and day (assumption) | 180 M rows/month | Monthly partitions, see below |
| `watch_history`, `playback_sessions` | One row per started episode, about 15 per viewer (assumption) | 45 M rows/month | Partition by month at 100 M rows. Playback sessions need only 30 days |
| `watch_progress` | Viewer × episode | Hundreds of millions in years | Updates in place. Lower autovacuum scale factor (0.02), fill factor 85. Hash partitions by user if one table passes 500 M rows |
| `coin_transactions` | Unlocks and rewards | Tens of millions per year | Not partitioned: numbers and references must stay global. Fine on one node for years |
| `audit_logs` | Staff actions | Small | Not partitioned, because of the chain |
| `generation_jobs`, `generation_attempts` | Production volume | Small | Archive with the project |

### 5.1 Partitioning

Trigger: a table passes **50 million rows or 20 GB**, or the nightly purge takes more than 10 minutes. `analytics_events` already has `(id, occurred_at)` as primary key, which range partitions need.

The switch does not copy data: add a validated CHECK on the time range → rename the table → create the partitioned parent with the old name and its triggers → drop the same triggers on the old table → attach it as the first partition → create the next months. **Verified** on PostgreSQL 17: the parent's triggers then protect every partition, and attaching fails with `42710` if the old triggers are still there. `retention.purge` later detaches and drops whole months instead of deleting rows. `playback_sessions (token_jti)` is globally unique, so its uniqueness moves into the key with `issued_at` at that time.

### 5.2 Archive

Monthly partitions older than the reporting need go to object storage as compressed files before they are dropped, if the retention rule allows keeping them. Aggregates stay in the daily tables, without user ids. Finished productions keep their rows; intermediate files are deleted after 30 days.

### 5.3 Read replicas

Trigger: primary CPU above 60 % at peak for a week, or reports visibly slow viewers. Replicas may serve catalog pages, search, analytics, finance reports and admin lists. **Never from a replica:** access, wallet, sessions, entitlements, budgets, gates. Those need the newest row. `PrismaService.replica` falls back to the primary, so the code does not change.

Order of measures: fix the query → cache → larger machine → replica → partitions → move analytics to a separate database. Sharding is not planned.

### 5.4 Connections

Section 2 of ARCHITECTURE gives the pools: with two `api` processes the total is about 70 connections, below the PostgreSQL default of 100. Above that, use a transaction-mode pooler. All locks in this design are transaction-scoped (`pg_advisory_xact_lock`, row locks, `SET LOCAL`), so they work behind one. pg-boss and migrations need a direct connection.

## 6. Migrations

### 6.1 Files

| Migration | Content |
|---|---|
| `0001_init` | Generated from `schema.prisma` of wave 0 |
| `0002_integrity` | The files 001 to 003 of `prisma/sql` as they were then |
| `0003_review_schema` | Tables, columns and enum values of the architecture review |
| `0004_review_integrity` | What the review changed in 001 to 003, and `004_money_guards.sql` |
| `0005_collected_requests` | Requests of research, law, finance and the tools (ARCHITECTURE.md section 28): columns for the free-episode rule, the focus of a picture, ads without a proof and notes of a provider; stricter rules, the default rule with 72 hours |

- `npm run db:setup` (repository root, with `DATABASE_URL` in `apps/backend/.env`) creates the database in UTF-8, applies the migrations, creates the job queues and writes the reference data. It can run again. Single steps: `db:create`, `prisma:deploy`, `jobs:ensure`, `db:seed` in `apps/backend`.
- The seed writes reference data: languages, genres, roles, permissions, settings, flags, the ranking configuration, ad rules and networks, payment providers, plans and products without prices. In development and test it also writes marked placeholder legal texts. It writes no people, no prices and no demo content. The first owner comes from `npm run grant-owner -w @platform/backend`.
- Tests never use a development database. Each jest suite gets its own copy `app_s_*_test` of a template `app_tpl_*_test` that is built from the migrations, and drops it at the end.
- `prisma/sql/*.sql` stays the readable, idempotent source. A change there is copied into a new migration, in full for changed functions and triggers, and only the changed statements: a whole file locks about a hundred tables until its transaction ends. A migration file never changes after it has been applied anywhere.
- Only the orchestrator creates migrations. A package that needs a column describes it in its result; the column arrives before the package is merged.

### 6.2 Safe changes

Deployments run old and new code at the same time, so every change is **expand → migrate → contract** over at least two releases.

| Change | How |
|---|---|
| New column | Nullable or with a constant default. Backfill in batches of 5,000 by a job. `NOT NULL` later through a validated CHECK |
| Remove or rename a column | Stop writing and reading first, drop one release later |
| New enum value | `ALTER TYPE … ADD VALUE` in its own migration. It cannot be used in the same transaction |
| Remove an enum value | Not done. Prisma would recreate the type, which conflicts with CHECKs and partial indexes that mention it |
| New index on a large table | `CREATE INDEX CONCURRENTLY`, alone in its migration file, because it cannot run in a transaction. **Verified** with `prisma migrate deploy` 6.19 |
| New CHECK or foreign key on a large table | `NOT VALID`, then `VALIDATE CONSTRAINT` |
| Any DDL | `SET lock_timeout = '5s'`, so a waiting migration cannot block all traffic. Retry instead |

Rolling back means deploying the previous code on the expanded schema. There are no down migrations. A destructive step runs only after a fresh backup and a restore test of that backup.

### 6.3 Roles

| Role | Rights |
|---|---|
| `migrator` | Owns the objects. Used only by the deploy step |
| `app` | `SELECT`, `INSERT`, `UPDATE`, `DELETE`. No ownership, no DDL, no `TRUNCATE` |
| `worker_ai` | As `app`, without rights on wallet, payment, entitlement, session and token tables. Connection limit 15 |
| `reporting` | `SELECT` on the replica, without personal and credential columns |

### 6.4 Checks in CI

| Check | What it proves | Where it runs |
|---|---|---|
| `npm run db:verify` | All migrations apply from zero; `prisma migrate diff` against the datamodel is empty; columns, constraints, indexes, triggers and functions equal those built from `schema.prisma` and `prisma/sql`. A change in a source that was not copied into a migration fails here | CI, and by hand before a migration is merged |
| `apps/backend/test/money-guards.spec.ts` | Every guard of `004_money_guards.sql` refuses the forbidden write with its SQLSTATE, also from two connections at once | CI, with the backend tests |
| `npm run db:check` | The schema and all SQL files apply to an empty PostgreSQL 17, the SQL files twice. Server: `DATABASE_URL`, else the local one | CI, and by hand after a change in `prisma/sql` |
| `prisma/sql/reward-limit.proof.mjs` | The limit of 15 and the other limits hold with 40 connections | CI, by hand after a change in 003, and at the release gate |

The triggers and CHECKs of 001 to 003 are tested by the package that writes the table first. Until then they are proven only by the scripts above.

## 7. Backup and restore

Targets (NFR-AVAIL-02): lose at most 5 minutes of financial data, be back within 4 hours.

| What | How | Kept |
|---|---|---|
| Database | Managed point-in-time recovery from the write-ahead log | At least 7 days, 35 days with the daily copies |
| Daily logical copy | `pg_dump --format=custom`, encrypted, to a bucket at **another provider** | 35 days |
| Before a destructive migration | Extra snapshot | Until the next release |
| Masters in object storage | Keys are content hashes and are never overwritten. R2 has no object versioning ([source](https://developers.cloudflare.com/r2/api/s3/api/)), so a second copy at another provider is needed | As long as the production |
| HLS packages | Not backed up. They are rebuilt from masters | - |
| Master key and secrets | In the secret store and in an offline copy with the founder. **Without `CREDENTIALS_MASTER_KEY`, sealed credentials and TOTP seeds are lost** | - |

Restore drill every quarter, and once before launch:

1. Restore to a new instance at a chosen minute.
2. Run `app_audit_chain_breaks(0)` and the full wallet reconciliation.
3. Ask every payment provider for everything after that minute (`billing.reconcile`), because payments went on while the database was lost.
4. Re-apply deletions: compare with the list of erased accounts kept outside the database, so a restore does not bring back deleted people.
5. Set AI attempts that were in flight to `UNKNOWN`, so nothing paid is sent twice.
6. Record the time it took.

## 8. Open points

| Point | Needed decision |
|---|---|
| Deleted accounts and unlocks | NFR-RET and BR-1430 ask for hard deletion of unlocks and wallet. The triggers forbid it. This design anonymizes the user and keeps the rows without personal data. Legal review should confirm |
| Length of a rewarded unlock (72 h) and the reset time zone (UTC until set) | Defaults of the engineers. The owner confirms them in the panel |
| Retention of 7 years | Marked "confirm per jurisdiction" in the PRD |
| Where the second copies live | Provider and cost need the founder's approval |
