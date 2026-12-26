# DASTOVIA - Business Rules (BR-xxx)

| Field | Value |
|---|---|
| Version | 2.1: brief 6 (D-017) and the collected requests of research, law and finance (D-022 to D-029) |
| Date | 2026-12-17 |
| Owner | Agent 1 - Product Research & Business Logic |
| Companion | `docs/PRODUCT_REQUIREMENTS.md` (scope, journeys, priorities, sources S1-S24) |
| Status | Engineering defaults decided. Items marked **FOUNDER** need approval before production. Numbers are configuration defaults (section 19) unless marked "invariant" |

## 0. Conventions

- **Testability**: every rule is written so an automated test can assert it. Section 20 gives worked test vectors.
- **Invariant**: a rule that config can never change, for example "no negative balances".
- **Time**: the server clock (UTC) is authoritative. Timestamps are ISO-8601 UTC. "Day" is defined per rule. Durations use exact instants: `+30 days` means `+30×24 h`.
- **Coins**: integers. Real coins use currency code `VYC`; test coins use `VYT`. Money is integer minor units plus an ISO 4217 code.
- **Actors**: `user` (registered account), `guest` (guest_session), `staff` (any admin role), `system`. The **owner** is the staff role `owner`; it replaces the former super admin.
- **Episode** also means the one video of a film (BR-113), unless a rule says otherwise.
- **Sources**: `[S#]` is defined in PRODUCT_REQUIREMENTS.md section 11. `UNVERIFIED (model knowledge)` means the claim is not confirmed from an opened source.
- **Error codes** are API contract names, for example `402 INSUFFICIENT_COINS`.

### Glossary

| Term | Meaning |
|---|---|
| Episode sequence index | 1-based position of an episode in a series, ordered by `(season_number, episode_number)` and contiguous across seasons. Trailers have no index |
| Effective access type | FREE, LOCKED or PREMIUM_ONLY for an episode after series and episode config are applied (BR-101..105) |
| Grant | Any existing right to watch: ADMIN_GRANT, PROMO, PREMIUM (a plan), COIN_UNLOCK, AD_UNLOCK, GRANTED_UNLOCK |
| Unlock | Per-user right to one episode. Bought or granted: permanent, in `episode_unlocks`. By a rewarded ad: usually temporary, in `rewarded_unlocks`, and it can also cover a season or a bundle |
| Rewarded unlock day | Calendar day in the one reset time zone of the platform (BR-216). Not the reward day of a user |
| Verified ad | A completed rewarded ad that the ad network proved to the server with a signed callback or through its API (BR-503) |
| Lot | One credited quantity of coins: bucket, source, original amount, remaining, unit value, expiry |
| Bucket | PURCHASED, BONUS or TEST |
| Reward day | Calendar date in the user's `reward_timezone` (BR-452) |
| Entitlement | Premium or comp access record with a state machine (section 9) |

---

## 1. Content access and free episodes

| ID | Rule |
|---|---|
| BR-100 | **Sequence index.** Every published episode has a unique `sequence_index` within its series, computed from `(season_number, episode_number)`. It is recomputed only while the episode is not PUBLISHED. Inserting an episode before a published one is rejected (`409 SEQUENCE_LOCKED`). |
| BR-101 | **Default free rule.** Until a person sets a number, `series.free_episode_count` follows the season: `min(10, floor(60 % of its episodes))`, at least 1. So 5 episodes give 3 free ones, 10 give 6, 17 and more give 10. Both figures are settings (`access.free_episode_count_default`, `access.free_episode_share_max`); the function is `defaultFreeEpisodeCount` in the contracts, and `series.free_episode_count_auto = true` marks a series that follows it. The number is computed again when an episode is added, removed or published. After the first publication it only rises, so nobody loses an episode that was free. A number that the owner sets for a series stays until it is changed (BR-103). An episode with `sequence_index ≤ free_episode_count` and `access_override = INHERIT` has effective type **FREE**. |
| BR-102 | An episode with `sequence_index > free_episode_count` and `access_override = INHERIT` has effective type **LOCKED**, or **PREMIUM_ONLY** if `series.access_tier = PREMIUM_ONLY`. |
| BR-103 | `free_episode_count` is an integer in [0, 10000]. A value ≥ the number of episodes makes the whole series free. 0 means no free episodes (trailers remain free). |
| BR-104 | **Per-episode override.** `episode.access_override ∈ {INHERIT, FREE, LOCKED, PREMIUM_ONLY}`. Any value other than INHERIT wins over BR-101/102. Example: free count 10, Ep 5 override LOCKED, so Ep 5 is locked. |
| BR-105 | **Series tier.** `series.access_tier ∈ {STANDARD, PREMIUM_ONLY}`. For PREMIUM_ONLY series the default free count is `access.premium_only_free_count_default` = **3**. Validation: PREMIUM_ONLY requires `premium_eligible = true`. |
| BR-106 | **Grandfathering.** When a config change (free count lowered, override added, tier changed) turns a FREE episode non-free, every actor with `max_position_s > 0` on that episode at the change instant receives a grant `source = POLICY_GRANDFATHER`: a permanent unlock for users, or a guest-session grant that transfers at merge. Actors without progress get nothing. The job runs in the same transaction as the config change, or in a job that completes before the change is effective. |
| BR-107 | Access config changes are effective for new resolutions within **60 s** (cache TTL). Each change writes an audit record (BR-850) with before/after. |
| BR-108 | **Trailers** are always FREE for everyone, including guests. Rating (BR-1402) and geo (BR-1340) filters still apply. |
| BR-109 | **Coin price.** Effective price = `episode.coin_price` if set, else `series.coin_price_default` if set, else `access.episode_price_default_coins` = **40** (D-024: the price that the financial model finds sustainable; the owner can change it). Integer in [1, 5000]. |
| BR-110 | **Early release.** While `now < episode.early_access_until`, the episode is accessible only via ADMIN_GRANT, PREMIUM (plan has `early_access` benefit) or PROMO with `includes_early_access = true`. Coin and ad unlock are not offered (`LOCKED_PREMIUM`). After that instant, BR-101..105 apply. |
| BR-111 | Effective type PREMIUM_ONLY: coin and ad unlock are never offered. The resolver returns `LOCKED_PREMIUM`. |
| BR-112 | Series flags (defaults): `coin_unlock_enabled = true`, `ad_unlock_enabled = true`, `ad_unlock_scope = EPISODE`, `premium_eligible = true`. If `premium_eligible = false`, no plan ever grants that series' non-free episodes. If both unlock flags are false and the series is STANDARD, the episode is reachable only via grants (validation warning in Admin). |
| BR-113 | **Films.** `series.content_type ∈ {SERIES, FILM}`. A film is a title with one season and exactly one episode, so player, access, unlocks, languages and statistics work without a second code path. Differences: `free_episode_count` is 0 (a free film gets `access_override = FREE`), `ad_unlock_scope` is always FILM, the interface shows no episode number, list or "next episode", and production may target up to 4 h. The type is fixed after the first publication. |
| BR-114 | **Picture of an episode.** Everybody who may see the title (BR-1340, BR-1402) sees the picture of each published episode, also of a closed one: in the grid, behind the locked sheet and in link previews. So it reveals nothing of the story after the opening. A picture that the platform takes from the video itself comes from the first third of the episode, behind the first seconds, for free and closed episodes alike, because an episode may be closed later. It is taken only when the episode has no picture, has the rights of the video, goes with the video at a takedown and when another video takes its place, also when the new one gives no good frame, and never replaces a picture that a person chose. The clip, the pictures of the timeline and the video of a closed episode still need a playback token (BR-200). |

## 2. Access resolver, precedence and acquisition

**BR-200 (invariant).** Access decisions are made only by the backend resolver. The playback-token endpoint calls the resolver and issues a token only on `ALLOW`. Clients render lock state from resolver output and never decide access locally.

**BR-201 Resolver algorithm (normative).** For actor A, episode E and time `now`, the steps run in order; the first match returns.

```
1  if E.status != PUBLISHED or now < E.publish_at            -> DENY(NOT_PUBLISHED)
2  if country(A) not in E.available_countries               -> DENY(GEO_BLOCKED)        (BR-1340)
3  if E.rating > allowed_rating(A)                          -> DENY(RATING_RESTRICTED)  (BR-1402)
4  if A is user and A.state in {suspended, pending_deletion}-> DENY(ACCOUNT_RESTRICTED)
5  if E is trailer                                          -> ALLOW(FREE)
6  t := effective_type(E)                                   (BR-101..105)
7  if early_release(E, now)                                 -> check grants {ADMIN_GRANT, PROMO(early), PREMIUM(early)}; else LOCKED_PREMIUM
8  if t == FREE                                             -> ALLOW(FREE)
9  if A is guest  -> ALLOW(GRANTED_UNLOCK) if guest grandfather grant exists, else LOCKED(requires_account=true)
10 for src in [ADMIN_GRANT, PROMO, PREMIUM, COIN_UNLOCK, GRANTED_UNLOCK, AD_UNLOCK]:   (BR-202 order)
      if active_grant(A, E, src)                            -> ALLOW(src, until)
11 if t == PREMIUM_ONLY                                     -> LOCKED_PREMIUM(offers=[PREMIUM])
12 -> LOCKED(offers = [COINS(price) if coin_unlock_enabled]
                    + [REWARDED_AD(scope, duration, quota, blockedBy) if ad_unlock_enabled and offered here (BR-501)]
                    + [PREMIUM(lowest tier) if premium_eligible])
```

- `active_grant(PREMIUM)` is true iff A has an entitlement in state `active` or `grace` (BR-603), `series.premium_eligible = true`, and its plan covers the title (BR-601 `content_access`).
- `active_grant(COIN_UNLOCK / GRANTED_UNLOCK)` is a row in `episode_unlocks` that is not revoked. Its `source` decides between the two.
- `active_grant(AD_UNLOCK)` is a row in `rewarded_unlocks` with status UNLOCKED, not reversed, `access_expires_at` null or in the future, that covers E by scope: the episode, its title (FILM), its season, or a title in the bundle snapshot.
- A temporary grant returns `until`. A playback token never outlives it.
- A rewarded-ad offer that only the limit of the person blocks stays in the list with `blockedBy` and `retryAt`, so the interface can show "0 of 10 left, resets at 00:00" (BR-216).

| ID | Rule |
|---|---|
| BR-202 | **Precedence** (highest first): **ADMIN_GRANT > PROMO > PREMIUM > COIN_UNLOCK > GRANTED_UNLOCK > AD_UNLOCK > COINS > REWARDED_AD**. The first six are existing grants, checked in this order; the first active one is the recorded `access_source` on `playback_start`, which drives revenue and BI attribution. The last two are acquisition methods, offered only when no grant exists. Rationale: free-to-user sources are evaluated before paid ones, so a user is never charged when a non-paying path exists. A plan is attributed before an existing unlock so its value is measured. |
| BR-203 | Guests: only FREE, trailers and guest grandfather grants are ALLOW. Everything else returns `LOCKED` with `requires_account = true`. |
| BR-204 | **Offer presentation.** If spendable balance ≥ price, the primary CTA is "Unlock for N coins". Otherwise the primary CTA is "Get coins". The rewarded-ad option is shown with scope, duration and remaining unlocks, and disabled with the reset time when the limit is used up. The plan upsell names the lowest plan that opens the title. Cost and conditions are visible before the user chooses, and any offered method can be chosen. |
| BR-205 | **No double charge (invariant).** A coin debit or a rewarded unlock is executed only if, inside the same DB transaction, the resolver finds no existing grant. Otherwise the server returns `ALREADY_ENTITLED`, debits nothing and uses no slot of the daily limit. A subscriber therefore cannot spend coins or ads on titles that the plan covers. |
| BR-206 | Staff preview uses separate admin preview tokens that bypass BR-201 steps 1-12. They are logged and never issued to viewer clients. |
| BR-210 | **Coin unlock transaction.** `POST /episodes/{id}/unlock {expected_price, idempotency_key}`. In one DB transaction: (1) lock the wallet row; (2) re-run the resolver (BR-205); (3) check the price (BR-211); (4) compute spendable balance (BR-212); (5) consume lots per BR-310; (6) insert the `episode_unlocks` row; (7) insert ledger rows; (8) commit. Then issue the playback token. |
| BR-211 | If `expected_price ≠ effective price` at step 3: `409 PRICE_CHANGED {current_price}`, no debit. The unlock stores `price_snapshot` and `coins_spent`. Later price changes never affect existing unlocks. |
| BR-212 | Spendable balance = Σ `remaining` over lots with `remaining > 0` and (`expires_at` is null or `expires_at > now`). If spendable < price: `402 INSUFFICIENT_COINS {shortfall}`, no debit. |
| BR-213 | `episode_unlocks` is unique on `(user_id, episode_id)`. Fields: `source ∈ {COINS, PROMO, ADMIN, POLICY_GRANDFATHER, MERGE}`, `coins_spent`, `price_snapshot`, `operation_id`, `created_at`, `revoked_at` (nullable), `revoke_reason`. Rewarded ads write `rewarded_unlocks` instead, because those unlocks can end and can cover more than one episode. |
| BR-214 | **Rewarded unlock (D-017, replaces 3 ads per unlock and 5 per day).** **One verified rewarded ad opens one episode, one film, one season or one bundle.** The title decides the scope (`ad_unlock_scope`: EPISODE or SEASON for a series, FILM for a film); a bundle is an owner-made set of titles. Flow: the user taps a control that names the content and the ad → the server checks grant, offer, policy and counter and creates a `rewarded_unlocks` row PENDING with an ad session → the client shows the ad and reports what it saw → the network proves the view (BR-503) → one transaction takes a slot of the daily counter, sets UNLOCKED and the end of access → the client refreshes the playback authorization. States: PENDING → AD_REQUESTED → AD_SHOWN → VERIFICATION_PENDING → VERIFIED → UNLOCKED; or FAILED, EXPIRED, REJECTED, SUPERSEDED; an UNLOCKED row can be REVERSED for fraud. One attempt per account may be starting: a tap on a second device replaces it. Only VERIFIED can become UNLOCKED, and the database refuses any other way. An EXPIRED attempt becomes VERIFIED only by a proof whose signed time lies before its expiry (BR-507). A tap, an ad request, an impression and a client callback never unlock and never count. |
| BR-215 | **Auto-unlock** (opt-in, default off; unavailable to minors per BR-1403). When ON and episode N completes, if N+1 is LOCKED, coin-unlockable and affordable, the server performs BR-210 with idempotency key `auto:{user_id}:{episode_id}`. The client shows a non-blocking notice with the price. Max **20** auto-unlocks per user per reward day. Turning the setting OFF takes effect on the next request. |
| BR-216 | **Daily limit (invariant).** At most `daily_limit` (default **10** since D-036, 2026-12-20; brief 6 said 15) successful unlocks per **account** and calendar day, over all devices, sessions, platforms, networks and IP addresses together. The counter lives in `daily_reward_counters` and changes only inside `app_complete_rewarded_unlock` / `app_take_reward_slot`, under a lock per account, so 40 simultaneous proofs give exactly 10 unlocks. The day starts at midnight in **one** reset time zone for everybody: `rewards.unlock.reset_time_zone`, or `platform.time_zone` when it is empty; Asia/Bishkek is offered in the panel. An unlock belongs to the day of the moment it succeeds. A counter never goes down: not by a reversal, a new device, a reinstall or a new login. Changing the zone lets the running window end first, so it gives no second allowance. The viewer always sees limit, remaining and reset time. At the limit the option is disabled and the message says: "You have used all 10 rewarded unlocks for today. Your limit will reset at the next daily reset. You can still access eligible content using coins or a subscription." |
| BR-217 | **Rules per country and platform, owner only** (`economy.reward_limit.edit`, re-authentication, audit). `rewarded_unlock_policies`: on/off, daily limit, optional weekly limit (Monday to Sunday in the reset zone), optional limit per title and day, cooldown, minimum account age, verified email, highest risk score, allowed scopes, duration. The most exact row wins: country and platform, country, platform, default `ZZ`. Rows are versions: a change adds one and retires the old one. A running attempt keeps the version it started with. An attempt may start only while used + attempts in verification < limit, for the day, the week and the title, so nobody watches an ad for nothing. The same limits and the cooldown are checked again under the lock when the proof arrives, because two devices can start at the same moment; the attempt then ends REJECTED with `LIMIT_REACHED`, `WEEKLY_LIMIT_REACHED`, `TITLE_LIMIT_REACHED` or `COOLDOWN`. **Whose country.** The limits are those of the reward country of the account (`users.reward_country_code`): set from the request at the first attempt, changed by a later request from another country at most once per `rewards.unlock.country_change_min_days` (30). A VPN therefore never brings a larger limit. Whether the offer exists at all (rule switched on, ad network, days without ads) depends on the country of the request. |
| BR-218 | **Duration.** `PERIOD` (hours from the unlock), `FIXED_END` (a date) or `PERMANENT` (only if the terms of the ad network allow it). Default PERIOD **72 h** (D-023): brief 6 names no duration and asks for a setting, and a permanent unlock would take the reason to pay. The owner confirms or changes it (**FOUNDER**). It is never hard-coded and is shown before the ad. |
| BR-219 | **A valid unlock is never paid twice.** While any grant covers the content, the server refuses to start an ad (`409 ALREADY_ENTITLED`). If access appears while the ad runs, the attempt ends REJECTED / ALREADY_ENTITLED and uses no slot. Two proofs for the same content give one unlock and one used slot. |
| BR-220 | **Promotion types.** `FREE_WINDOW` (episodes or series; start/end; regions; audience) grants PROMO access while active and creates no unlock rows. `CODE_COINS` credits BONUS coins. `CODE_UNLOCK` creates permanent unlocks (`source = PROMO`) for listed episodes. `CODE_PREMIUM` creates a comp entitlement for N days (BR-612). |
| BR-221 | **Code redemption.** One redemption per user per code. Global `max_redemptions`. Valid in `[starts_at, ends_at)`. Region and `new_users_only` (account age ≤ 7 days) constraints. Codes are case-insensitive. Max 10 failed attempts per user per hour, then `429 PROMO_RATE_LIMIT`. Unique key `(user_id, promo_code_id)`. |
| BR-222 | Promo coins go to the BONUS bucket. Expiry is per promo (default 30 days, BR-320). |
| BR-223 | Promo premium days create an entitlement with `source = PROMO`, no auto-renew, stacked after the end of any existing comp entitlement. Store subscriptions are not modified. |
| BR-224 | When a FREE_WINDOW ends, the resolver denies new tokens from the end instant. Tokens issued before the end stay valid until their TTL (≤ 10 min). |
| BR-225 | Every promo has a coin budget cap. When `issued_coins + reward > cap`, redemption fails with `PROMO_EXHAUSTED`. Promo creation and edits are audited. |
| BR-226 | **Admin grants.** ADMIN_GRANT per episode or series, permanent or until `expires_at`. Requires a reason (BR-852). From the eleventh grant for one person within the window of BR-853 a request of the owner decides. |

## 3. What an unlock grants

| ID | Rule |
|---|---|
| BR-250 | **Scope.** An unlock is per user and per episode, valid on every platform and device of the account, for **all language versions** (every audio and subtitle track, including languages added later), and for all qualities allowed by the user's plan. Unlocks by coins, promotion, staff, grandfathering or merge are **permanent (invariant)**. A rewarded unlock lasts as long as its policy says (BR-218) and covers its scope (BR-214). Buying a film with coins unlocks its one episode. Rationale: one visual production serves many languages (brief section 13), so per-language charging would be user-hostile. |
| BR-251 | Unlocks are not transferable or giftable (gifting, if ever added, must follow Apple 3.1.1 gifting rules [S1]). |
| BR-252 | Re-edited episode versions (same `episode_id`) stay unlocked. A new `episode_id` (for example a split episode) is not covered unless Admin migrates unlocks (audited). |
| BR-253 | An unlock is revoked only by: (a) account hard deletion; (b) an admin fraud action with a case reference (BR-856); (c) refund-abuse handling (BR-713). It is **never** revoked by unpublish, price change, free-count change, plan changes, geo changes or a lower rewarded limit. The end of a rewarded unlock at its time is not a revocation. |
| BR-254 | Viewing with a plan never creates unlock rows. When the plan ends, access to non-free episodes not otherwise unlocked ends at the next resolver call (the playback token is not renewed). The same holds for a rewarded unlock that ended. |
| BR-255 | A grandfather grant is an unlock with `source = POLICY_GRANDFATHER` and `coins_spent = 0`. |
| BR-260 | **Permanent removal refund.** When an episode becomes `REMOVED`, each COINS-sourced unlock of it whose owner has `max_position < 90 %` of duration is refunded within 24 h. Ledger type `CONTENT_REMOVAL_REFUND`. Coins go back to the same buckets in the same amounts as the original consumption. Refunded BONUS lots get `expires_at = max(original_expires_at, now + 7 days)`. Ad-, promo- and admin-sourced unlocks get no refund. The user is notified. |
| BR-261 | Temporary unpublish: no refunds; unlocks are retained; access resumes on republish. |
| BR-262 | Geo restriction applies at playback time by IP country (BR-1340). There is no refund for travel or territory limits. The UI explains "Not available in your current region". |

## 4. Coin economy

### 4.1 Buckets and lots

| ID | Rule |
|---|---|
| BR-300 | Coins are integers. Each credit is ≥ 1. There are no fractional coins. |
| BR-301 | **Invariant.** Coins have no cash value. They cannot be withdrawn, transferred between users, or exchanged for physical goods, and are usable only inside DASTOVIA (Google Payments policy: virtual currency only within the app [S5]). |
| BR-302 | The wallet holds three buckets: **PURCHASED**, **BONUS** and **TEST**. Every credit creates a lot `{lot_id, bucket, source, original_amount, remaining, unit_value_micros, unit_currency, usd_unit_value_micros, expires_at (BONUS only), is_test, payment_id?, created_at}`. |
| BR-303 | **Bucket assignment (invariant).** Coin packs bought via Apple, Google or web, **including any pack "bonus" coins**, go to PURCHASED. Coins included in a paid premium plan go to PURCHASED. Daily bonus, tasks, rewarded ads, referral, promo codes, admin grants and compensation go to BONUS. Sandbox/test purchases and test ad units go to TEST. Rationale: coins delivered by an IAP are "purchased via in-app purchase" and may not expire (Apple 3.1.1 [S1]). |
| BR-304 | `unit_value_micros` of a PURCHASED lot = (gross price - tax) / `original_amount`, in the purchase currency, plus a USD value at the daily FX rate of the purchase date. BONUS and TEST lots have unit value 0. |

### 4.2 Spend order

| ID | Rule |
|---|---|
| BR-310 | **Spend order (invariant).** (1) TEST lots by `created_at` ascending; (2) BONUS lots by `expires_at` ascending, then `created_at` ascending; (3) PURCHASED lots by `created_at` ascending (FIFO). A spend consumes from the first lot until it is exhausted, then moves on. **Justification**: (a) consumer-favourable, because expiring coins are used before non-expiring ones and fewer coins are lost to expiry; (b) Apple forbids expiry of purchased credits [S1], so purchased coins are the safe long-lived store of value; (c) it lowers support and complaint volume about expired coins; (d) it keeps the purchased-coin liability traceable per lot for revenue attribution. Rejected alternative: purchased-first. It accelerates revenue recognition but leaves users holding expiring bonus coins, and is likely to generate complaints and EU fairness scrutiny [S15]. |
| BR-311 | **Accounting (FOUNDER/accountant).** Revenue from coins is recognised when PURCHASED coins are consumed: Σ consumed × `unit_value`, net of store fees. Breakage policy for never-consumed purchased coins needs the accountant to confirm. BONUS consumption is $0 revenue. |
| BR-312 | A spend that consumes k lots writes k ledger rows, one per lot, sharing one `operation_id`. |
| BR-315 | **Revenue attribution.** Episode coin revenue = Σ (purchased coins consumed by unlocks of that episode × lot `unit_value`). Premium revenue is allocated monthly to series pro rata by premium watch-seconds. Ad revenue is attributed via `series_id` in the ad session context. Series revenue = Σ episodes + allocations. |

### 4.3 Expiry

| ID | Rule |
|---|---|
| BR-320 | BONUS lots expire at `credited_at + N days`. N is configurable per source (`economy.bonus_expiry_days.<source>`, default **30**, range 7-365). The expiry instant is stored; the UI shows it in user local time. |
| BR-321 | **Invariant.** PURCHASED and TEST lots never expire. |
| BR-322 | A lot is spendable iff `expires_at > now` at spend-transaction time (strict). An expiry job runs at least hourly. For each lot with `expires_at ≤ now` and `remaining > 0` it writes one `EXPIRY` ledger row for `remaining` and sets `remaining = 0`. It is idempotent per lot (unique `(lot_id, type=EXPIRY)`). |
| BR-323 | Expiry reminder: one notification 72 h before expiry if ≥ 10 coins are due to expire in that 24 h window. Max 1 per user per day; obeys BR-1501..1503. |
| BR-324 | Suspended accounts cannot spend or earn. Expiry continues. If a suspension is overturned, staff may re-grant expired BONUS coins as `COMPENSATION`. |
| BR-325 | Account deletion forfeits all lots at hard deletion (BR-1430). The confirmation screen shows the PURCHASED balance explicitly. Restoring within 30 days restores the wallet; expiry continues during the window. |

### 4.4 Ledger invariants

| ID | Rule |
|---|---|
| BR-350 | **Append-only (invariant).** The application DB role has INSERT and SELECT only on `coin_ledger` and `wallet_debt_ledger`. UPDATE and DELETE are revoked and blocked by trigger. Corrections are compensating rows (BR-359). |
| BR-351 | **Required fields** (brief section 10.1 plus extras): `id` (UUIDv7), `wallet_id`, `user_id`, `seq` (per-wallet, gapless, starting at 1), `operation_id`, `type`, `bucket`, `lot_id`, `amount` (signed integer, ≠ 0), `currency` (`VYC` / `VYT`), `balance_before`, `balance_after` (total spendable incl. all buckets), `bucket_balance_after`, `source` (enum) + `source_ref` (for example `apple:2000000123`), `created_at` (server UTC), `idempotency_key`, `verification_state ∈ {VERIFIED, CLIENT_ATTESTED, NOT_REQUIRED}`, `is_test`, `actor_type`, `actor_id`, `reason_code`. |
| BR-352 | **Arithmetic (invariant).** `balance_after = balance_before + amount`. For consecutive rows of one wallet, `row[n].balance_before = row[n-1].balance_after` and `row[n].seq = row[n-1].seq + 1`. |
| BR-353 | **Non-negativity (invariant).** After every row, each bucket balance ≥ 0 and each lot's `remaining` ≥ 0. Enforced by DB CHECK constraints; any violation aborts the transaction. Shortfalls from refunds are recorded as **coin debt** (BR-710), never as a negative balance. |
| BR-354 | **Idempotency.** Every mutating wallet operation carries an idempotency key, unique on `(user_id, operation_type, idempotency_key)`. User-initiated operations use a client UUIDv4, retained ≥ 30 days. System operations use deterministic natural keys, retained forever: `payment:{paymentId}` for every purchase, whatever the store (the id is ours, and the database allows one purchase credit per payment), `clawback:{refundId}` and `clawback-reversal:{refundId}`, `ssv:{provider}:{transaction_id}`, `daily:{user_id}:{reward_day}`, `task:{user_id}:{task_id}:{period_key}`, `referral:{referee_id}:{role}`, `promo:{user_id}:{code_id}`, `expiry:{lot_id}`. A replay with the same key and same payload returns the original response; a replay with the same key and a different payload returns `409 IDEMPOTENCY_CONFLICT`. |
| BR-355 | **Server authority (invariant).** Clients never send credit amounts, prices to charge, or balances. Amounts come from the server catalog/config. Any client-supplied amount field on a credit endpoint returns `400`. |
| BR-356 | Credits from external events are written only after verification (`VERIFIED`, or `CLIENT_ATTESTED` for web ads per BR-520). Pending external events live in `payments` / `ad_sessions`, never in the ledger. Internal credits use `NOT_REQUIRED`. |
| BR-357 | **Concurrency (invariant).** All wallet mutations run in one DB transaction holding a row lock on the wallet (`SELECT … FOR UPDATE`). N concurrent unlocks of the same episode give exactly 1 debit. N concurrent unlocks of different episodes when the balance covers only k of them give exactly k successes and N-k `402`. |
| BR-358 | **Reconciliation.** Hourly for wallets changed in the last hour, nightly for all wallets, check `wallet.cached_balance[bucket] = Σ ledger.amount[bucket] = Σ lot.remaining[bucket]`. On mismatch: the wallet is frozen (spend → `423 WALLET_FROZEN`), a P1 alert fires and a finance case is created. |
| BR-359 | Corrections are `REVERSAL` rows referencing `reversed_entry_id`. They need reason + four-eyes (BR-853). A REVERSAL may not reduce any bucket below 0 (BR-353). |

**Ledger `type` enum:**
- `PURCHASE_CREDIT`
- `BONUS_CREDIT` (`source`: DAILY, TASK, AD_REWARD, REFERRAL, PROMO, ADMIN_GRANT, COMPENSATION)
- `TEST_CREDIT`
- `SPEND_UNLOCK`
- `EXPIRY`
- `REFUND_CLAWBACK`
- `CHARGEBACK_CLAWBACK`
- `DEBT_REPAYMENT`
- `REFUND_REVERSAL_CREDIT`
- `CONTENT_REMOVAL_REFUND`
- `REVERSAL`

### 4.5 Coin purchases

| ID | Rule |
|---|---|
| BR-400 | Coins and plans are sold in apps through native billing only: Apple IAP on iOS, Google Play Billing on Android [S1][S5]. The web uses the payment providers of BR-417. No in-app calls to action toward web purchase on non-US iOS storefronts [S1]. US storefront link-outs are off (**FOUNDER**, P2). Another provider inside an app needs the reference of the store programme that allows it (`payment_routes.store_policy_ref`); the database refuses the route without it. **Every in-app route is off at the start**, per store, country and product type (`payment_routes.is_enabled`), because a company in the Kyrgyz Republic can publish on Google Play but cannot sell there today, and Apple needs a signed contract first (D-022). While a route is off, the app shows no price and no link to another shop; a locked episode then offers the ad, and what the account already owns works. |
| BR-401 | Credit only after server verification. Apple: signed transaction verified (signature chain, bundleId, productId, environment). Google: Play Developer API purchase state PURCHASED for the token. Web: the signed callback is valid **and** the state read from the API of the provider is captured with the amount, currency and reference of our checkout session (BR-416). The return page of the browser proves nothing. |
| BR-402 | `product_id → coins` comes from the server catalog. An unknown product_id gives no credit, a P1 alert and a support case. |
| BR-403 | **Exactly-once.** Unique on `(store, provider_key, store_transaction_id)`: Apple `transactionId`, Google `orderId` (fallback purchase token), web PSP payment ID. A report of a known payment updates its state under a row lock; it is a duplicate only if the coins or the plan were already given. So a payment first seen as PENDING or AUTHORIZED is credited by the later report that says captured. Duplicates return the original result. |
| BR-404 | **Account binding.** Every user has a `billing_uuid` that is used nowhere else. Apple `appAccountToken` = `billing_uuid`. Google `obfuscatedAccountId` = lower-case hex of SHA-256 over `billing_uuid` written in lower case with hyphens [S4]; the database fills `users.play_obfuscated_account_id` itself, and the apps test against the shared vector TV-57. If the binding identifies another user, coins go to the bound user and a support log is written. If unbound, they go to the authenticated requester. |
| BR-405 | **Default pack catalog (FOUNDER to approve prices).** Base rate 100 coins ≈ USD 0.99. Proposed packs (USD → coins credited): 0.99 → 100; 4.99 → 550; 9.99 → 1,150; 19.99 → 2,400; 49.99 → 6,250. One first-purchase offer: 0.99 → 300, once per account lifetime. All credited to PURCHASED. Coin amounts per product are identical in all regions; fiat price follows store tiers and the web price list. |
| BR-406 | Google: acknowledge/consume after the credit commits, and always within 3 days, or Google auto-refunds [S4]. Alert when an un-acknowledged purchase is older than 24 h. |
| BR-407 | Google PENDING purchases: no credit until PURCHASED. Cancelled pending purchases produce no ledger rows [S4]. |
| BR-408 | First-purchase offer eligibility: the account has no prior `PURCHASE_CREDIT` (real) on any platform. The web allows one open order with the offer. The rule is checked again when the money arrives, under the wallet lock: if another purchase was faster, the buyer gets the coins the same price buys without the offer (100), and the record says why. The buyer is told, and a refund on request needs no discussion. |
| BR-409 | Web purchases require age ≥ 18 (BR-1403). Limits: max 5 purchases and USD 200 equivalent per user per day (config). Also subject to the BR-713 block. |
| BR-410 | Web checkout for EU customers requires an unticked-by-default acknowledgement that delivery starts immediately and the withdrawal right is lost once coins are delivered [S22]. The order stores the text version and the time (`withdrawal_waiver_version`, `withdrawal_waiver_at`), `applyPurchase` copies both to the payment, and the buyer gets them with the receipt. Without this record the withdrawal right stands. |
| BR-411 | Displayed prices come from the store's localized product details (StoreKit / Play) or the web price list. They are never hardcoded in clients. A price change is a new row with a start date, so old payments keep their price. A crossed-out price must be one that was really charged before. The web shop of a country shows the currency of that country: for Kyrgyzstan som (`price_points` with country KG and currency KGS). A product without an active price row for the country is not offered there; nothing is converted on the fly. |
| BR-412 | **EU real-money equivalent** [S15]. For users whose country is in the EU, every coin price shown for an episode shows `≈ {money}` = `ceil_to_minor_unit(price_coins × P_base / 100)`, where `P_base` is the localized price of the 100-coin pack. Labelled "approx.". If `P_base` is unavailable, the equivalent is hidden (never guessed). |
| BR-413 | **Multiplatform parity** (Apple 3.1.3(b) [S1]). A web coin pack or plan can be activated only if an app-store product with the same coin amount / benefits exists and is active. Web-bought coins and premium are honoured in apps. |
| BR-414 | Tax: store sales are recorded as reported by the store (gross, tax, fee, proceeds). Web sales get tax from the tax engine or merchant of record (**FOUNDER**: OSS vs MoR [S20]). Every payment record has gross, tax, fee, net, currency and FX rate. |
| BR-415 | FX: daily USD rate snapshot (source configured by finance) stored per payment. Reports convert with the stored rate, never today's rate. |
| BR-416 | **Checkout session.** Before the buyer leaves for a payment page, the server stores an order: product, amount, currency, promised coins, provider, unique merchant reference, expiry (`payments.checkout_ttl_min`, 30 min), consents. A callback is matched by the reference, its signature is checked over the raw bytes, and then the payment state is fetched from the provider. Amount, currency and reference must equal the order, else nothing is credited and an alert is raised. Duplicates change nothing. **Repeating the request** with the same idempotency key gives the same order: with its payment page if the provider has answered; if our server stopped before the answer, the provider is called again with the same merchant reference. It is never a second order. A job polls unfinished sessions until they expire, because gateways stop repeating callbacks after a while. **Freedom Pay signs its callbacks with MD5 only.** Such a callback is a hint that something happened; only the answer of the status request, with our order, amount and currency, makes a payment paid. Card numbers, CVV and 3-D Secure codes never reach our servers; saved methods are tokens of the provider. |
| BR-417 | **Payment providers.** One interface for Stripe, the two stores and any bank gateway with a hosted page (Visa, Mastercard, Elcard, QR; 3-D Secure where the gateway offers it). A provider declares what it can do: capture, refund, partial refund, saved card, currencies. `payment_routes` decides by country, platform and product type which providers are offered and in which order; the owner edits it (`platform.payment_provider.manage`). States: AWAITING_CONFIGURATION, SANDBOX (refused in production), ACTIVE (only after a successful connection test), DISABLED, ERROR. Nothing is simulated: without credentials the answer is `INTEGRATION_AWAITING_CONFIGURATION`. A gateway without a refund call gets a PENDING refund that a person requests from the bank and that closes when the settlement report or the bank statement shows it. **Order for the web in Kyrgyzstan** (D-022): Freedom Pay (cards), Finik (bank QR), KICB in reserve; all routes are entered and switched off. Stripe opens no accounts for companies in the Kyrgyz Republic, so its adapter waits for a company in another country. |
| BR-418 | **Fiscal receipt.** Every web payment and every refund gets a receipt of a registered cash service (`fiscal_receipts`, job `billing.receipt`), sent to the buyer. Until a service is chosen the row waits as PENDING, the panel says "awaiting configuration", and web sales in Kyrgyzstan are not switched on (B-11). A receipt that fails is repeated and shown to finance. Nothing invents a receipt number. |

## 5. Daily bonus, tasks, referral

### 5.1 Daily bonus

| ID | Rule |
|---|---|
| BR-450 | Registered users only (guests excluded, BR-757). Minors are eligible. |
| BR-451 | 7-day cycle amounts `rewards.daily.schedule = [5, 5, 10, 10, 15, 15, 30]` coins, BONUS bucket, expiry per BR-320 (source DAILY). |
| BR-452 | **Reward day.** The calendar date in `user.reward_timezone` (IANA). It is initialized at the first claim from the client-reported timezone if that is a valid IANA name, otherwise UTC. The server computes the date; client dates are ignored. |
| BR-453 | `reward_timezone` may change at most once per 30 days. The change takes effect from the next midnight of the new time zone (`startsAt` in the answer); until then the old zone counts. Only `UTC` and names with a slash that PostgreSQL knows are accepted, no offsets and no abbreviations. Further attempts return `409 TZ_CHANGE_LIMIT`. |
| BR-454 | **Min interval.** Two consecutive daily claims must be ≥ **12 h** apart. If a new reward day has started but less than 12 h have passed, the claim opens at `last_claim_at + 12 h`. |
| BR-455 | **Streak.** If the previous claim was on reward day D-1, `streak = streak mod 7 + 1`. Otherwise `streak = 1`. The amount is `schedule[streak - 1]`. |
| BR-456 | Unique `(user_id, reward_day)`. Also max one claim per device per reward day across accounts (`device_hash`); the second account gets `409 DEVICE_ALREADY_CLAIMED`. |
| BR-457 | Claims are explicit (tap). Missed days are never back-filled. |
| BR-458 | Premium users get the same schedule (no multiplier in v1). |

### 5.2 Tasks and earn caps

| ID | Rule |
|---|---|
| BR-460 | **Daily earn cap.** Σ BONUS credits from sources {DAILY, TASK, AD_REWARD} per user per reward day ≤ `rewards.daily_earn_cap` = **300**. Task and daily claims that would exceed the cap are rejected with `409 EARN_CAP_REACHED`. Partial credits are never given. For ads the cap is checked at session creation (BR-515). PROMO, REFERRAL, ADMIN_GRANT and COMPENSATION are outside this cap. |
| BR-461 | A task definition has: `task_id`, `recurrence ∈ {ONCE, DAILY, WEEKLY}`, a `condition` (a predicate over server events, for example `count(playback_complete) ≥ 3`), `reward`, `active_from/to`, platforms, regions, `min_app_version`. |
| BR-462 | Completion is evaluated only from server-recorded events. `playback_complete` requires server-accepted progress ≥ 90 % (BR-760). Watch time counts only if Σ reported seconds ≤ 2.0 × wall-clock seconds between consecutive progress events. Client "task done" calls are ignored. |
| BR-463 | Claim windows: DAILY until the end of the reward day; WEEKLY until the end of the reward week (Monday-Sunday in the reward timezone); ONCE while the task is active. Unclaimed rewards lapse. |
| BR-464 | Unique `(user_id, task_id, period_key)` where `period_key` = reward_day, ISO week or `once`. |
| BR-465 | **Prohibited tasks (invariant):** rating or reviewing the app, installing other apps (Apple 3.2.2(x) [S1]), enabling tracking/ATT, granting contacts or other permissions, purchasing as a condition for a coin reward, and anything requiring personal data beyond the account. |

### 5.3 Referral (P2)

| ID | Rule |
|---|---|
| BR-470 | **Referee qualifies** when all hold: (a) the code was applied ≤ 7 days after the referee registered; (b) email or phone is verified; (c) ≥ 3 distinct episodes are completed (≥ 90 %) within 14 days of registration; (d) the referee's device was never linked to another DASTOVIA account; (e) the referee shares no `device_hash` or payment fingerprint with the referrer. |
| BR-471 | Rewards at qualification, in one transaction: referrer **100**, referee **50** BONUS coins. Keys `referral:{referee_id}:referrer` and `referral:{referee_id}:referee`. |
| BR-472 | A referrer is credited for at most 10 qualified referrals per calendar month (UTC) and 50 in their lifetime. |
| BR-473 | Self-referral (same user, device or payment fingerprint) is rejected at code application. |
| BR-474 | **Risk hold.** If ≥ 3 referees of one referrer share an IPv4 /24 or IPv6 /48 within 24 h, or any party fails the device integrity check, the referral is `HELD` and reviewed within 7 days. A rejected referral is never credited. |
| BR-475 | One referrer per referee. It is immutable after application. |
| BR-476 | Both accounts must be `active` at qualification. Otherwise the referral is `VOID`. |
| BR-477 | Guests cannot apply codes. The deferred deep link stores the code until registration. |
| BR-478 | Referral codes are random 8-character base32 strings, not derived from user data. |
| BR-479 | If either account is found fraudulent within 30 days, both credits are reversed up to the available BONUS balance. BONUS clawbacks never create debt. |

## 6. Rewarded and other advertising

| ID | Rule |
|---|---|
| BR-500 | **Voluntary (invariant).** A rewarded ad starts only after an explicit tap on a control that states the reward ("Watch an ad to unlock Ep 12 for 72 h" or "+10 coins") [S8]. Rewarded ads never auto-start. Declining has no consequence. Nobody is asked to click an ad or to watch one as support, and no text suggests that the network checks or endorses the reward. |
| BR-501 | **Eligibility at session creation:** registered user; not on an ad-free plan, unless `ads.rewarded.allow_premium = true` (default false); for coins the country is in `ads.rewarded.enabled_countries`, for content the reward rule of the country is on (BR-217); no day without ads (BR-513); a provider of this platform is ACTIVE, can prove views (or the owner allowed it without, BR-521) and is approved for content unlocks (BR-520); limits not reached (content: BR-216/217; coins: BR-510/515); no OPEN session younger than 3 min (BR-516); consent state resolved where CMP is required (BR-1404); device not blocked (BR-541). |
| BR-502 | **Ad session.** `ad_session_id` is a UUIDv4. It is bound to user, device, platform, network, `purpose ∈ {COINS, CONTENT_UNLOCK}`, for content the `rewarded_unlocks` row, for coins `reward_amount` (fixed at creation), and `expires_at = created_at + 60 min`. States: `OPEN` → `CREDITED` or `EXPIRED` or `REJECTED` or `CANCELLED`. |
| BR-503 | **Server-side verification** [S7]. Only a proof of the network counts: a signed callback (AdMob, Ad Manager app, AppLixir) or a state read from its API. For AdMob the signature is verified against the provider public key for `key_id`; keys are cached ≤ 24 h. `ad_unit` must be configured. `user_id` must equal the session user. `custom_data` must equal `ad_session_id`. The session must be OPEN, and the time that the network signed ∈ [created_at, expires_at]; the time of arrival does not matter (BR-507). The signed query string must be unmodified (verified on the raw query). A network with only a browser event (Yandex web today) has `verification_method = NONE`: it never credits coins and unlocks no content, unless the owner accepted that risk by name (BR-521, off by default). |
| BR-504 | The credited amount is `session.reward_amount`. A callback `reward_amount` that differs is logged as an anomaly; the credit still equals the session amount. |
| BR-505 | **Exactly-once (invariant).** Unique on `(provider, provider_transaction_id)`, one credit per `ad_session_id`, one unlock per provider event. Duplicate callbacks (AdMob retries up to 5 times [S7]) return HTTP 200 and do not credit or unlock. |
| BR-506 | Client-side reward callbacks never credit or unlock by themselves, on no platform (the only exception is the owner's switch of BR-521). They move the attempt to "waiting for proof"; the UI shows "pending" until the server reports CREDITED or UNLOCKED. |
| BR-507 | What counts is when the ad was watched, not when the callback came. A proof signed at or before `expires_at` still unlocks, also when it arrives later (our outage, a retry of the network) or after the client reported an error; it uses a slot of the day on which it is processed. A proof signed after `expires_at` gives nothing and is logged (LATE_CALLBACK). Support may compensate manually (BR-855). |
| BR-508 | The callback endpoint returns 200 for valid-but-rejected callbacks (with a logged reason), so the provider stops retrying. It returns 5xx only on internal failure, so the provider retries. |
| BR-509 | Events recorded: `ad_requested`, `ad_impression`, `ad_start`, `ad_complete`, `reward_verified`, `reward_credited`, each with provider, ad_unit, session ID, platform, country and server timestamp (brief section 10.2). |
| BR-510 | **User caps for coin ads.** ≤ **15** coin sessions (CREDITED + OPEN) per rolling 60 min. ≤ **15** per reward day. The hourly cap equals the limit of brief 6, so one evening is enough for all 15 ads; the owner can lower it against abuse (D-025). ≥ **30 s** between the previous session's credit and creation of the next session. Violations return `429 AD_CAP_HOURLY / AD_CAP_DAILY / AD_COOLDOWN {retry_after}`. **Content unlocks have no hourly cap** and do not use these caps: their limits are in BR-216/217 and answer `429 REWARD_LIMIT_REACHED {period, limit, used, resetsAt}`. |
| BR-511 | **Device cap (fraud).** ≤ 30 verified rewarded sessions per device per reward day across all accounts and purposes. The effective cap is never below twice the highest daily limit of BR-216, so one account can always use its full allowance. |
| BR-512 | Content unlocks follow BR-502..509 and BR-214. They never credit coins. |
| BR-513 | **Regional settings.** `ads.rewarded.enabled_countries` and the per-country override of `reward_amount` and caps concern **coin ads** only; unlocks with an ad are switched per country and platform in the reward rules (BR-217). `ads.days_without_ads` lists days (with country, or everywhere) on which no ad of any kind is offered or shown, for example a day of mourning; the local calendar day of the country counts. A running attempt is finished normally. The panel names the reason when an offer is hidden: rule off, day without ads, no network, network not approved. |
| BR-514 | Coin ads are **off** by default (BR-517). Default `reward_amount` = **10** BONUS coins (source AD_REWARD). |
| BR-515 | At session creation, the remaining daily earn cap (BR-460) must be ≥ `reward_amount`, else `409 EARN_CAP_REACHED`. Once created, the session's promised reward is honoured on valid verification, because AdMob policy requires delivering the promised reward [S8]. |
| BR-516 | While an OPEN session younger than 3 min exists, new session creation returns `409 SESSION_IN_PROGRESS`. Older OPEN sessions remain creditable until expiry and count toward caps. |
| BR-517 | **Coins for ads must not weaken the daily limit (10, D-036).** `ads.coin_rewards.enabled` is false. When the owner switches it on, every credited coin ad takes one slot of the same daily counter as an unlock. So a person can never watch more than `daily_limit` rewarded ads a day for value, in whatever form. |
| BR-520 | **Ad provider per platform.** `ad_providers` has one row per platform and network; web, Android and iOS are configured separately. A row unlocks content only with a verification method, `content_unlock_approved = true` and a dated link to the current policy of the network. First providers: AdMob on Android and iOS. On the web the option stays **off** until a network with a verifiable callback is configured (Ad Manager needs a captured real callback first; AppLixir signs its callback). The former client-attested web reward (caps 2 and 5) is withdrawn; the caps of coin ads on the web are 15 and 15, like in the apps. Order of the networks: AdMob, then AppLixir and Yandex on the web. Findings and sources: `docs/research/ads-providers-2026-12.md`. |
| BR-521 | **Proof level.** Every network has one: `SERVER_VERIFIED` (signed callback or API) or `CLIENT_ATTESTED` (only the app or the browser says that the ad ended, which a script can forge). A client-attested view opens **nothing** by default. Only the owner can allow it, per network and platform, after a fresh sign-in: `ad_providers.client_attested_allowed` with person and time. The panel shows the level, and before the switch the text "Views of this network can be forged. Every forged view gives an episode away. The daily limit still holds". If allowed: the attempt must have been shown and reported in time, it takes a slot of the same daily limit, the row keeps the state `CLIENT_ATTESTED` for ever, and reports count such unlocks separately, never as verified. It never credits coins. The database refuses everything else. |
| BR-530 | **No mid-roll (invariant).** No ad interrupts an episode's playback in any tier. |
| BR-531 | **Interstitials (plans with FULL_ADS only):** only at an episode boundary; not before the 3rd completed episode of the session; at most 1 per 3 boundaries; ≥ 5 min since the last interstitial; none in the first 10 min after first install; always skippable per provider format. |
| BR-532 | The plan decides (BR-601 `ad_experience`). REDUCED_ADS: no interstitials. AD_FREE: no interstitial, native, banner or rewarded prompts (except BR-501 `allow_premium`). |
| BR-533 | Minors: non-personalized ads only. Interstitials ≥ 10 min apart. |
| BR-534 | Ads are labelled "Ad" or "Sponsored". No creative or placement may imitate an episode, player control or system dialog. |
| BR-535 | Banners only on non-player screens (series page, rewards, wallet) for plans that are not AD_FREE. They never overlay video. |
| BR-540 | Device identity: per-install ID plus a platform attestation verdict where available. Stored hashed. |
| BR-541 | **Reward risk score** 0-100, additive and capped at 100: attestation failed or emulator/rooted +50; > 3 accounts on the device in 30 days +30; datacenter/VPN IP +20; daily ad cap hit 7 days in a row +10. ≥ 70: coin rewards are `HELD` in the review queue (credited or rejected within 7 days) and a rewarded unlock is refused (policy `max_risk_score`, default 69). ≥ 90: rewards blocked for 30 days. The viewer sees a generic message (BR-545). |
| BR-542 | Max 3 accounts per device may earn rewards in any 30-day window. |
| BR-543 | Accounts < 24 h old: max 5 rewarded **coin** credits in total. It does not limit content unlocks: a new person may use all 10 on the first evening. |
| BR-544 | Rewards later proven fraudulent are reversed (`REVERSAL`) up to the available BONUS balance. No debt. |
| BR-545 | Blocked or held users see generic messages. Fraud signals are not disclosed. |
| BR-546 | Every fraud decision is stored with its signals and is appealable through support. |

## 7. Plans and entitlements

| ID | Rule |
|---|---|
| BR-600 | **Plans.** Tiers FREE, BASIC, STANDARD, PREMIUM and CUSTOM; the owner can add, change and switch off plans. Periods: NONE (only the one FREE plan, which everybody has), WEEKLY (7 days), MONTHLY (1 calendar month), ANNUAL (12 months), all paid ones auto-renewing, and **CUSTOM**: an auto-renewing period limited to store-supported periods (Apple minimum 7 days [S1]), or a **non-renewing pass** of 1-365 days (web; on iOS only as a non-renewing IAP product). All tiers are in one plan group: changing the tier replaces the plan. Tier, period and renewal never change after creation. Names, prices and currencies are **FOUNDER**. |
| BR-601 | What a plan includes: `content_access` (FREE_ONLY; SELECTED titles, genres and collections of the plan, **not sold in the MVP and refused by the database**, because a changed list would take content from people who paid and there are no versions of it yet; STANDARD = every plan-eligible title except PREMIUM_ONLY ones; ALL), `ad_experience` (FULL_ADS, REDUCED_ADS, AD_FREE), `early_access`, `max_quality_height`, `max_streams`, `max_devices`, `downloads_allowed` (a right; the apps offer downloads only once that feature exists), `trial_days`, `grace_days`, `monthly_bonus_coins`, benefit texts. The entitlement stores a copy, so a change never takes anything from a paid period. Start values, all **FOUNDER** to confirm: Free = FREE_ONLY, FULL_ADS, 720p, 1 stream. Basic = STANDARD, REDUCED_ADS, 720p, 1. Standard = STANDARD, AD_FREE, 1080p, 2. Premium = ALL, AD_FREE, early access, 1080p, 4, downloads. If bonus coins > 0, they are credited to PURCHASED (BR-303) once per paid period, key `plancoins:{entitlement_id}:{period_start}`. |
| BR-602 | **Entitlement states**: `pending`, `active`, `grace`, `on_hold`, `paused`, `expired`, `revoked`, `refunded`. Cancellation is not a state: it is `active` with `auto_renew = false`. |
| BR-603 | **Access by state (invariant).** Access only in `active` and `grace`. No access in `pending`, `on_hold`, `paused`, `expired`, `revoked`, `refunded`. Access also requires `now < access_until`, where `access_until` = period end, or grace end in `grace`. |
| BR-604 | Each provider event is normalized into one of: PURCHASED, PURCHASE_PENDING, PENDING_CANCELLED, RENEWED, RECOVERED, AUTO_RENEW_OFF, AUTO_RENEW_ON, RENEWAL_FAILED_GRACE, RENEWAL_FAILED_NO_GRACE, GRACE_EXPIRED, PAUSE_STARTED, RESUMED, EXPIRED, REVOKED, REFUNDED, REFUND_REVERSED. Transitions are in 7.1. |
| BR-605 | **Source of truth.** A notification triggers a fetch of the authoritative state: Google `purchases.subscriptionsv2.get` [S3]; Apple subscription status for `originalTransactionId`; PSP subscription object. The state is derived from the fetched object, so out-of-order notifications are harmless. |
| BR-606 | Notifications are stored raw first, then processed. Idempotent on `(provider, notification_id)`. Signature/JWS verification is mandatory. Unverifiable payloads are rejected and alerted. |
| BR-607 | Trials and intro offers: entitlement `active` during the trial. **No trials on the web in the MVP**: `trial_days` is 0, because a trial needs a saved card, a reminder before the first charge and a limit of one per person. Stores enforce their own rules. |
| BR-610 | **Multiple sources.** A user may hold several entitlements (for example iOS and web). Access is effective if any entitlement grants it (BR-603). Benefits are the union; without any, the FREE plan applies. `access_until` is the max. |
| BR-611 | **No double billing.** One renewing web plan per account: a second one is refused before the payment page, and changing the plan goes through BR-613. If a plan of an app store still renews, we cannot end it, so the client shows a blocking warning that names the platform, and the buyer may confirm (`acceptDoubleBilling`). Buying the **same** plan while it is in `grace` or `on_hold` is not a second plan: it pays the open period, replaces the saved card and gives RECOVERED. |
| BR-612 | **Comp entitlements** (admin or promo): non-renewing, 1-365 days, start at `max(now, end of latest comp)`. They go `active → expired`, or `revoked` by an admin with a reason. |
| BR-613 | Upgrade/downgrade follows store rules. On Stripe: upgrades are immediate with proration; downgrades apply at period end. On a bank gateway the rules below apply, and Stripe shows the same figures. **Upgrade** = a higher tier, or the same tier with a longer period (CUSTOM plans are compared by price per day). It starts now: the buyer pays the full price of the new plan, and the unused part of the old period comes back as extra days **by value, not day by day**: `credit = floor(period_value × unused_days / period_days)`, `extra_days = floor(credit × new_period_days / new_price)`. `period_value` is what the old period cost, including its own credit; `unused_days` are whole days. The figures are fixed in the order and shown before paying. When the money is there, one transaction ends the old subscription (SUPERSEDED) and its saved charge and starts the new one; the next charge comes after `new_period_days + extra_days`. The credit counts only if the old subscription is still live and not refunded at that moment, and a later refund of the old payment removes the extra days. **Downgrade**, or a plan in another currency: at period end. `next_plan_id`, the new price and the newly accepted renewal terms (BR-626) are stored, nothing is due now, and the buyer may take it back until then. |
| BR-614 | Cancellation: `auto_renew = false`. Access continues until period end, then `expired` [S3]. Leaving at once with money back: BR-627. |
| BR-615 | Paused (Google): no access while paused. RESUMED gives `active`. A resume with a failed payment goes to `on_hold` [S3]. |
| BR-616 | `grace` keeps access [S2][S3]. `on_hold` removes access [S3]. RECOVERED from either gives `active`. |
| BR-617 | REVOKED: immediate loss of access [S3]. |
| BR-618 | REFUNDED: immediate loss of access. Plan bonus coins of the refunded period are clawed back per BR-701. DASTOVIA does not prorate store refunds. |
| BR-619 | When premium access ends, the next resolver call follows BR-254. In-flight playback stops at token expiry (≤ 10 min). |
| BR-621 | Apple Family Sharing is **off** for subscription products by default (**FOUNDER**). If enabled, an Apple `REVOKE` revokes the family member's entitlement [S2]. |
| BR-622 | Price-increase notifications (Apple `PRICE_INCREASE` [S2], Google price-change RTDNs [S3]) trigger an in-app notice. State changes only on the resulting provider state. |
| BR-623 | **Web dunning.** On a failed renewal: `grace` for `grace_days` of the plan (default 7) with retries on days 1, 3, 5 and 7 (Stripe) or `payments.gateway.retry_days` (gateways). Then `on_hold` until day 30 with weekly retries. Then `expired` and the subscription is cancelled. Any successful retry gives `active` (RECOVERED). |
| BR-624 | **Restore** re-syncs store transactions for the signed-in account. If a store subscription is bound to another DASTOVIA account, it moves to the current account at most once per 90 days per `originalTransactionId` / purchase token (audited). Otherwise the user is told to contact support. |
| BR-625 | Entitlement changes propagate to clients within 60 s (invalidation event). Clients also refresh entitlements on app foreground. |
| BR-626 | **Renewal through a bank gateway.** Most banks have no subscription object, so this server charges the saved card (`subscriptions.next_charge_at`). Conditions: the gateway supports it and the contract allows it; the buyer accepted the renewal terms (price, period, first charge, how to cancel) before paying, stored with version and time (else `422 RENEWAL_CONSENT_REQUIRED`); one charge per period, idempotent by `renewal:{subscription_id}:{period_start}`; **the amount is the one the buyer accepted** (`subscriptions.renewal_amount_minor`, currency and version of the terms), never today's list price: a new price reaches an old subscriber only with a new consent, and without one the subscription ends at the period end; the database refuses a renewing gateway plan without the accepted price; a receipt after each charge and a message after each failed one, with the date of the next try; cancelling stops the next charge at once and is as easy as buying. A gateway without saved cards sells non-renewing passes only. |
| BR-627 | **Leaving a web plan at once** (law of the Kyrgyz Republic, Art. 116(4) of the Digital Code, B-04). Only in countries of `payments.refund.leaving_plan_countries`, which is empty until the lawyer and the founder decide (S-5); elsewhere BR-614 is the only way. The buyer ends the plan now and gets back `floor(paid × unused_days / period_days)`: whole unused days, the price really paid for this period, its currency. Access ends when the refund is written. Plans of an app store follow the store. |

### 7.1 Entitlement state transitions

| From | Event | To |
|---|---|---|
| (none) | PURCHASE_PENDING | pending |
| (none), pending, expired | PURCHASED | active |
| pending | PENDING_CANCELLED | (none; record closed) |
| active | RENEWED | active (period extended) |
| active | AUTO_RENEW_OFF / AUTO_RENEW_ON | active (flag change) |
| active | RENEWAL_FAILED_GRACE | grace |
| active | RENEWAL_FAILED_NO_GRACE | on_hold |
| grace | GRACE_EXPIRED | on_hold, or expired if the provider has no hold |
| grace, on_hold | RECOVERED | active |
| on_hold | EXPIRED | expired |
| active | PAUSE_STARTED | paused |
| paused | RESUMED | active |
| paused | RENEWAL_FAILED_NO_GRACE | on_hold |
| active (auto_renew off), grace, on_hold, paused | EXPIRED | expired |
| any except refunded | REVOKED | revoked |
| any | REFUNDED | refunded |
| refunded | REFUND_REVERSED | active if `now < period_end`, else expired |
| revoked, refunded, expired | new purchase (new original transaction) | new entitlement row (`active`) |

Any transition not in this table is rejected and alerted.

### 7.2 Provider event mapping

| Normalized | Apple App Store Server Notifications v2 [S2] | Google RTDN [S3] | Web PSP |
|---|---|---|---|
| PURCHASED | `SUBSCRIBED` (INITIAL_BUY, RESUBSCRIBE) | `SUBSCRIPTION_PURCHASED` | subscription created + first invoice paid |
| PURCHASE_PENDING / PENDING_CANCELLED | n/a | pending purchase state [S4] | payment processing / failed |
| RENEWED | `DID_RENEW` | `SUBSCRIPTION_RENEWED` | invoice paid |
| RECOVERED | `DID_RENEW` subtype BILLING_RECOVERY | `SUBSCRIPTION_RECOVERED` | retry succeeded |
| AUTO_RENEW_OFF / ON | `DID_CHANGE_RENEWAL_STATUS` (AUTO_RENEW_DISABLED / ENABLED) | `SUBSCRIPTION_CANCELED` (expiry in future) / `SUBSCRIPTION_RESTARTED` | cancel_at_period_end true / false |
| RENEWAL_FAILED_GRACE | `DID_FAIL_TO_RENEW` subtype GRACE_PERIOD | `SUBSCRIPTION_IN_GRACE_PERIOD` | first failed renewal (BR-623) |
| RENEWAL_FAILED_NO_GRACE | `DID_FAIL_TO_RENEW` without subtype | `SUBSCRIPTION_ON_HOLD` (without prior grace) | n/a |
| GRACE_EXPIRED | `GRACE_PERIOD_EXPIRED` | `SUBSCRIPTION_ON_HOLD` after grace | day 7 without recovery |
| PAUSE_STARTED / RESUMED | n/a | `SUBSCRIPTION_PAUSED` / state ACTIVE after pause (`SUBSCRIPTION_PAUSE_SCHEDULE_CHANGED` means no access change [S3]) | n/a |
| EXPIRED | `EXPIRED` | `SUBSCRIPTION_EXPIRED`, or `SUBSCRIPTION_CANCELED` with expiry in the past [S3] | subscription ended |
| REVOKED | `REVOKE` | `SUBSCRIPTION_REVOKED` [S3] | admin cancel-with-revoke |
| REFUNDED | `REFUND` | voided purchase notification / Voided Purchases API [S4] | refund issued |
| REFUND_REVERSED | `REFUND_REVERSED` | n/a | dispute won |
| (consumption data) | `CONSUMPTION_REQUEST` → BR-714 | n/a | n/a |
| (ignored, logged) | `TEST`, `RENEWAL_EXTENDED` (extends period), `OFFER_REDEEMED`, `PRICE_INCREASE` (BR-622) | `SUBSCRIPTION_PRICE_CHANGE_*`, `SUBSCRIPTION_PLAN_TRANSITION_UPDATED`, `SUBSCRIPTION_DEFERRED` (extends period) | n/a |

Apple `RESCIND_CONSENT` [S2] (a guardian withdrew consent for a child): the account is flagged as a minor, personalized ads are disabled and the account is queued for review.

## 8. Refunds and chargebacks

| ID | Rule |
|---|---|
| BR-700 | **Inputs**: Apple `REFUND`, `REFUND_REVERSED`, `CONSUMPTION_REQUEST` [S2]; Google voided purchases and `SUBSCRIPTION_REVOKED` [S3][S4]; PSP refund and dispute webhooks; finance-initiated web refunds. All are idempotent by provider refund/void/dispute ID. |
| BR-701 | **Coin clawback algorithm.** For a refunded coin purchase with lot L: `C = floor(L.original_amount × min(refunded, gross) / gross) − already_clawed_back`, where `refunded` is the sum of all refunds and disputes of this payment with the new one. So two partial refunds take parts, the last one takes the rest, and a dispute after a refund takes nothing twice. The payment row is locked first, and the database refuses a total above the credited coins. C is taken in this order until it is exhausted: (1) L.remaining; (2) other BONUS lots, soonest `expires_at` first; (3) other PURCHASED lots, FIFO; (4) the rest is added to `coin_debt` (BR-710). TEST lots are never used. One ledger row per lot touched (`REFUND_CLAWBACK`, or `CHARGEBACK_CLAWBACK` for disputes). |
| BR-702 | Unlocks are **not** revoked automatically by a refund. Rationale: the content was already consumed. Exposure is recovered via clawback and debt, and repeat abusers are handled by BR-713. Rewarded unlocks cost no money and are never refunded. |
| BR-703 | **Debt journal.** Debt changes are recorded in the append-only `wallet_debt_ledger` with `debt_before`, `debt_after`, `cause_ref` and `idempotency_key`. |
| BR-710 | **Coin debt.** Decision: balances never go negative (BR-353). The unrecovered amount becomes `wallet.coin_debt ≥ 0`. While debt > 0, every new real credit (any bucket except TEST) is immediately followed by `DEBT_REPAYMENT` rows of `min(credit, debt)`, in the same transaction. The wallet UI shows debt and its cause. **Justification**: a hard non-negative invariant is simpler to verify and prevents any spending of unbacked coins, while the debt keeps the claim. **FOUNDER/legal**: confirm per market that new paid credits may repay debt (MR-53). |
| BR-711 | Debt does not block free content, premium access or ad unlocks. Coin spending is impossible because the balance is 0. |
| BR-712 | **Refund reversal** (Apple `REFUND_REVERSED` [S2], dispute won): first cancel the debt created by that refund, then re-credit the remaining clawed coins as new lots in the original buckets (`REFUND_REVERSAL_CREDIT`). PURCHASED lots keep the original unit value. BONUS lots get `expires_at = max(original, now + 7 days)`. |
| BR-713 | **Refund abuse.** ≥ 2 coin-purchase refunds or chargebacks within 180 days: web purchases are blocked and the account is flagged for finance review. Finance may revoke unlocks whose spend consumed the refunded lots (traced via `operation_id → lot_id`). This is audited and the user is notified. |
| BR-714 | Apple `CONSUMPTION_REQUEST`: respond automatically within 1 h (internal SLO) with consumption data computed from lot consumption, only where the user has consented to share consumption data (consent requirement: UNVERIFIED (model knowledge); confirm against the Apple Send Consumption Information docs). |
| BR-715 | **Premium refund**: entitlement becomes `refunded` immediately (BR-618). Plan bonus coins of that period are clawed back per BR-701. |
| BR-720 | **Web dispute opened** (webhook, or recorded by finance from the letter of the bank): immediate `CHARGEBACK_CLAWBACK` per BR-701, only for coins that no refund has taken yet. Web purchases blocked until closure. If the dispute concerns premium: entitlement `revoked`. |
| BR-721 | Dispute won: BR-712 reversal; the block is lifted unless BR-713 applies. |
| BR-722 | Dispute lost: clawback is final; the dispute fee is recorded in finance; account flagged. |
| BR-723 | **Web refund policy**: a refund requested within `payments.refund.auto_window_days` (14; another value per country; 0 = a person always decides) after purchase is granted automatically iff `L.remaining = L.original_amount` (no coins of that lot consumed). Otherwise it is discretionary (finance). A refund that we start is always the whole rest of the payment. A bank or store may refund a part, and BR-701 handles it. |
| BR-724 | Store refunds are decided by Apple/Google. DASTOVIA support links users to the store refund flow and never promises store outcomes. |
| BR-727 | **Unspent coins when leaving** (B-05). Only in countries of `payments.refund.leaving_coins_countries`, empty until decided (S-5). A person who deletes the account gets back, per web purchase, `floor(gross × remaining / original_amount)` of the purchased coins that are left. Bonus coins and coins of an app store have no refund from us. The refund follows BR-726 before the wallet is erased. |
| BR-725 | Every refund, chargeback and fee record stores gross, fee, currency, FX, `is_test` and links to the payment and the ledger operation. |
| BR-728 | **Never more than was paid (invariant).** All refunds and voided purchases of one payment together never exceed the captured amount, in its currency, whoever reports them and however many arrive at the same time: the database locks the payment and counts. Only a dispute of the bank may come on top of a refund, because it is a fact: it is recorded, takes no coins twice (BR-701), and finance contests it. If the coins were already spent, the missing part becomes a debt (BR-710), never a silent loss. |
| BR-726 | **Order of a web refund.** (1) One transaction: lock the payment, check that the refund is still possible, take the coins or the plan back, insert the refund PENDING with our own `refund_reference`, finish the approval. (2) A job calls the bank with that reference. (3) The bank says yes: SUCCEEDED. A clear no: FAILED, and the coins or the plan come back (BR-712). No answer: the state is asked by the reference, and the refund is **never sent again** while it is unknown; after 24 h it becomes a reconciliation item for a person. Taking first and paying second means that nobody can spend the coins while the money is on its way. |

## 9. Guest sessions, merge and watch progress

| ID | Rule |
|---|---|
| BR-750 | A merge is offered at registration, and at login, whenever the device's guest session is `ACTIVE` and non-empty (progress, history, likes, favorites, language prefs or grandfather grants). |
| BR-751 | Guest session TTL: 90 days sliding from last activity, then hard delete. |
| BR-752 | **Merge semantics.** Progress per episode: `position` from the record with the later `client_ts` (BR-762), `max_position = max`, `completed = OR`. History: union. Likes/favorites: union. Preferences (languages, quality, data saver, captions and the rest of `getPreferences`): guest values are copied only if the account's were never explicitly set. Auto-unlock is not a guest preference, because it spends coins. Guest grandfather grants become unlocks (`source = MERGE`). |
| BR-753 | A guest session merges at most once. Afterwards its status is `MERGED` with `merged_into_user_id`, and other accounts get `409 MERGE_NOT_AVAILABLE`. |
| BR-754 | A merge is atomic and idempotent (key `merge:{guest_session_id}`). |
| BR-755 | If the merge is declined, guest data is kept for 30 days (BR-751 still caps it) and the offer is repeated once at the next login on that device. It is never offered again after that. |
| BR-756 | Nothing financial is merged (guests have no wallet), except when GUEST-006 (`guest.wallet_enabled`) is on, in which case guest lots move with their original buckets and expiries. |
| BR-757 | Guests cannot purchase, earn, spend or claim rewards, or use rewarded ads, unless GUEST-006 is on. **Exception (D-035, awaiting the founder for production):** while `guest.rewarded_unlocks_enabled` is on (default off), a guest may open a locked episode or film with one verified rewarded ad, under the limits of the rules counted per guest session and per device. |
| BR-760 | Progress record per (actor, episode): `position_s`, `max_position_s`, `duration_s`, `completed`, `client_ts`, `server_ts`. `completed = true` when `position ≥ 0.9 × duration` or the credits marker is reached. |
| BR-761 | Clients report every 10 s while playing and on pause, background, swipe or close. The server accepts `0 ≤ position ≤ duration` and rejects other values with `422`. |
| BR-762 | **Cross-device conflict rule.** Last writer wins by `client_ts`, clamped to `[server_ts - 5 min, server_ts]`. `completed` is sticky. `max_position` is monotonic. |
| BR-763 | **Offline**: clients queue up to 500 progress events and flush them in order on reconnect. Events with `client_ts` older than 30 days are dropped. |
| BR-765 | **Valid view.** A playback session is one valid view when the server accepted at least `minSeconds` (10) or `minPercent` (30 %) of watch time, the viewer has no valid view of the same episode in the last `dedupeMinutes` (30), and no rule marks it suspicious (impossible speed, data-center traffic, blocked device, the same device in many accounts). The thresholds are in `analytics.valid_view`. Each valid view counts once under its access method: free, rewarded ad, coins, plan or granted. Suspicious sessions stay visible as a separate number and never enter rankings or revenue attribution. |

## 10. Test vs real transaction segregation

| ID | Rule |
|---|---|
| BR-800 | **Invariant.** Every payment, lot, ledger row, entitlement, ad event, AI cost line and analytics event carries `is_test`. |
| BR-801 | `is_test = true` when any holds: the Apple transaction environment is Sandbox; the Google purchase is a test purchase (license tester; exact field: UNVERIFIED (model knowledge)); the PSP event is test-mode; the user is a test account; the ad unit is a test unit. Test coin credits go to the TEST bucket (`VYT`). |
| BR-802 | In production a sandbox purchase gives something only to an account that the owner marked as a test account (BR-804), and only TEST coins or a plan with `is_test`. App Review uses one prepared test account, whose sign-in is in the review notes. Any other sandbox purchase is stored with `is_test` and credits nothing. The database refuses test value for an ordinary account. |
| BR-803 | TEST coins are spent first (BR-310) and are excluded from revenue, liability, KPIs and revenue attribution. |
| BR-804 | `is_test_account` can be set only by the owner (audited) and is irreversible for that account. Test accounts are excluded from DAU/MAU and all BI by default. |
| BR-805 | Finance reports and exports filter `is_test = false`. Including test data needs the owner, and the output is watermarked "TEST DATA INCLUDED" in the file name and header. |
| BR-806 | **Environment segregation.** Dev and staging hold only sandbox/test credentials. Live payment and ad credentials exist only in production, sealed in `integration_credentials` (AES-256-GCM, write-only) or in the secret store. A deploy-time check fails a non-production deployment if any configured key matches a live-mode pattern, and production refuses a provider in state SANDBOX. |
| BR-807 | Non-production uses test ad units and test devices only. |
| BR-808 | Non-production AI spend is `is_test`, excluded from production cost reports, and counted against a separate non-production budget (default USD 0, so paid calls are blocked until set). |

## 11. Admin overrides and audit

| ID | Rule |
|---|---|
| BR-850 | **Audited actions** (minimum): role changes; login as staff; access config changes; price/catalog/plan changes; **reward-limit, payment-provider, payment-route and ad-provider changes**; coin grants/deductions/reversals; unlock grants/revokes; rewarded unlock reversals; comp premium; refunds and disputes; reset of two-step sign-in; settlement and bank-line decisions; tax and exchange rates; account suspend/restore/delete; content publish/unpublish/remove; moderation decisions; copyright actions; AI provider, key, model, routing and budget changes; feature flags/kill switches; promo creation; exports of personal or financial data and **every look at the full financial reports**; test-account flags. |
| BR-851 | Audit record: `id`, `ts`, `actor_id`, `actor_roles`, `action`, `entity_type`, `entity_id`, `before`, `after`, `reason_code`, `reason_text`, `approval_id`, `request_id`, `ip_hash`, `user_agent`, `result`, `prev_hash`, `hash`. |
| BR-852 | Overrides require a `reason_code` (enum: SUPPORT_COMPENSATION, BUG_REMEDIATION, FRAUD, LEGAL, PROMO, TEST, OTHER) plus `reason_text` ≥ 10 characters. |
| BR-853 | **Four-eyes** (a second staff member, not the initiator, approves within 72 h or the request expires) is required for: coin grants > 5,000 to one user; bulk coin actions > 50,000 total or > 100 users; any ledger REVERSAL; any unlock revoke; comp premium > 90 days for one user; more than 10 opened episodes or series for one user; a web refund > USD 100 equivalent; a correction in finance; moving a store subscription by hand; another owner; disabling audit, payments or kill-switch protections; automatic publishing of a language; a broadcast. **The limits add up**: for one user over all staff members in the last `admin.four_eyes.window_days` (30), and for one staff member in 24 h (20,000 coins, USD 500 of refunds), counted under a lock, so that many small actions or two colleagues cannot go around them. Who decides is fixed per action in code (`APPROVAL_PERMISSIONS`): the owner (`finance.approval.decide`) for money and access, `roles.manage`, `platform.flags.edit`, `localization.auto_publish.edit` and `notifications.campaign.manage` for the others. Every row made from a request names it, and the database checks action, person and state. A decided request never changes again. The limits can be lowered; the one for coins never goes above 5,000. |
| BR-854 | **No self-dealing (invariant).** A staff member cannot target their own account with grants, refunds or reversals, and cannot approve their own request (`403 SELF_APPROVAL_FORBIDDEN`). The one exception is BR-859. |
| BR-855 | Admin coin grants go to BONUS (source ADMIN_GRANT or COMPENSATION) with an expiry of 30 days or an explicit 7-365 days. Admins cannot create PURCHASED coins. The only exception is a REVERSAL of an erroneous clawback, which recreates the original purchased lot values. |
| BR-856 | Unlock revocation requires `reason_code = FRAUD` or `LEGAL`, a case ID and four-eyes. The user is notified. Reversing a rewarded unlock ends the access but gives no slot back (BR-216). |
| BR-857 | **Audit log integrity (invariant).** Append-only (same DB controls as BR-350). Hash chain `hash = SHA-256(prev_hash ∥ canonical_json(record))`, verified daily; a break raises a P0 alert. Retention 7 years. |
| BR-858 | **Owner-only money settings (brief 6).** Only the role `owner` may change: rewarded limits and duration; coin, plan and episode prices; free episodes, access rules, rewards and promotions; payment and ad providers with their credentials; and may read and export the full financial reports and approve sensitive finance actions. Each write needs a re-authentication younger than 5 min and an audit record; reading a full report needs one younger than 30 min and is recorded too. All owners are notified immediately of: role changes, API key create/rotate/delete, kill-switch toggles, AI budget changes, provider changes, bulk financial actions, audit-chain alerts, a reset of the two-step sign-in of a staff member, and a change of the integrations for e-mail and sign-in, because whoever controls those can take over accounts. "Immediately" is an e-mail from the outbox plus an entry on the dashboard. |
| BR-859 | **The owner may decide alone.** A platform with one owner has no second person, so an action of BR-853 that the owner starts runs at once. It is stored as `approvals.is_owner_decision = true`, flagged in the audit log and shown in the daily summary. It never applies to the owner's own account (BR-854), and the database checks that the decider really holds the active role `owner`. |
| BR-860 | **Owner protection.** Only an owner may grant or remove the role `owner`, or suspend, reset MFA, end sessions or change roles of an account that holds it (`403 OWNER_PROTECTED`). The last owner cannot be removed (`409 LAST_OWNER`); the database holds this too, and the role has no end date. **Two-step sign-in of staff** is reset only by an owner: two steps stay required, the old app and codes stop working, all sessions end, and the owner gets one one-time code to hand over in person. The staff member signs in with it and sets up a new app. `tech_admin` resets viewers only. A second owner helps an owner; if there is none, the command line on the server is the way (RUNBOOK). |

### 11.1 Revenue, settlement and tax (brief 6)

| ID | Rule |
|---|---|
| BR-890 | **Confirmed and estimated never mix (invariant).** Every money figure is CONFIRMED (captured payment, finalized ad report, booked invoice, bank line) or ESTIMATED (ad earnings before finalization, contract fee, open cost, tax). They are separate fields, separate columns in exports and separate marks on screen, and no total adds one to the other. Net revenue = payments − taxes − fees − refunds − chargebacks + **finalized** ad earnings. A missing source is shown as missing, never as 0. |
| BR-891 | **Life of a payment.** `status`: PENDING → AUTHORIZED → COMPLETED (captured) or FAILED/CANCELLED, then PARTIALLY_REFUNDED, REFUNDED, CHARGEBACK_OPEN or CHARGEBACK_LOST. `settlement_status`: PENDING (the provider holds the money) → SETTLED (in a payout) or HELD; NOT_EXPECTED for test payments. Access and coins depend on the capture, never on the settlement. Each fact is one append-only row in `payment_events`. Fee and tax start as ESTIMATED from the contract rate and become MEASURED when the provider names them. |
| BR-892 | **Settlement.** Payout reports of providers, stores and ad networks are imported from a file or their API. The database checks gross − refunds − chargebacks − fees − withheld tax + adjustments = net. Every line is matched to a payment or refund by the provider's transaction id. Unknown lines, other amounts, missing payments and payouts later than `settlement_days` become reconciliation items, which a person closes with an explanation. An import never changes a payment amount or a wallet. |
| BR-893 | **Bank statement.** Imported as CSV with a column mapping. It is the only source of "money on the account" and of cash flow. A line is matched to a payout or an expense, or explained. Amounts are read-only. The account gets a label; its number is not stored. |
| BR-894 | **Tax estimate.** Rates are entered by a person with country, kind, start date and legal source. The estimate is always labelled an estimate, is null without a rate, and is no tax return. An accountant confirms it. |

## 12. Recommendation ranking v1 (transparent, no ML infrastructure)

| ID | Rule |
|---|---|
| BR-900 | **Pipeline**: candidate generation → hard filters (BR-902) → score (BR-903) → penalties (BR-904) → diversity re-rank (BR-906) → injections (BR-905, BR-907, BR-912) → page of 10. |
| BR-901 | **Candidates** (≤ 500 per request): (a) continuation, meaning the next unwatched episode of series the user completed ≥ 1 episode of in the last 14 days; (b) hook, meaning episode 1 (or the trailer, per series setting) of series the user has not started, drawn from the user's top-3 affinity genres, trending top 200, series published ≤ 14 days ago, and editor picks. |
| BR-902 | **Hard filters**: published; region allowed; rating allowed; at least one audio or subtitle track in the user's content-language list; not hidden; not marked not-interested in the last 90 days; not reported by the user; the episode is not already completed. |
| BR-903 | **Score.** `S = 0.25·cont + 0.20·aff + 0.15·qual + 0.10·lang + 0.10·pop + 0.10·fresh + 0.05·eng + 0.05·rewatch`. Every signal is in [0, 1]; definitions below. Weights are config, versioned and sum to 1.0 (validation). |
| BR-904 | **Penalties** (multiplicative): ×0.5 if the user fast-skipped (< 3 s watched) an item of this series in the last 7 days, ×0.25 if twice or more. ×0.8 if the candidate is locked for this user, the user is not premium, and their balance < price. `final = S × Π penalties`. |
| BR-905 | **Continue injection**: position 1 of every new feed session is the highest-scored continuation candidate, if one exists. |
| BR-906 | **Diversity (invariant for For You).** In any 5 consecutive items: ≤ 2 from the same series and ≤ 3 with the same primary genre. No two adjacent items from the same series (except in series mode, entered when the user taps "Next episode"). Greedy re-rank: take the highest remaining item that satisfies the constraints; if none does, relax the genre constraint first, then the series constraint. |
| BR-907 | **Exploration**: positions 5, 15, 25, … hold one random item drawn uniformly from the top 50 by `qual` among eligible candidates outside the user's top-3 genres or published ≤ 72 h ago. The random seed = hash(user_id, feed_session_id), so results are reproducible. |
| BR-908 | **Cold start** (guests, or < 5 completed episodes): weights `lang 0.25, qual 0.30, pop 0.25, fresh 0.20`, all others 0. |
| BR-909 | **Non-personalized mode** (user setting): cold-start weights, plus the user's hide and not-interested lists. |
| BR-910 | "Not interested" excludes the series for 90 days and lowers that genre's affinity by 0.05 (floor 0). "Hide series" excludes it until unhidden. Both take effect on the next page. |
| BR-911 | **Determinism and transparency.** For a fixed data snapshot, ranking is deterministic, with ties broken by `series_id` ascending. Signal values and the weights version are logged for a 1 % impression sample and for every "Why am I seeing this?" request, which shows the top 2 contributing signals in plain language. |
| BR-912 | Locked cards: ≤ 1 per 10 feed items. A dismissed locked series is not shown again for 24 h. |
| BR-913 | Weight changes need the owner, are audited, and the version is stored on each impression. A/B testing is P2. |

**Signal definitions:**

| Signal | Definition |
|---|---|
| `cont` | 1 if the candidate is a continuation candidate (BR-901a), else 0 |
| `aff` | `(watch_s_genre + 60) / (watch_s_total + 60·G)`, using the user's watch seconds in the candidate's primary genre over the last 30 days, with G = number of active genres; then divided by the user's max genre value (normalized to [0, 1]) |
| `qual` | Bayesian completion of episodes 1-3 of the series: `(completes + 50·C) / (starts + 50)`, where C is the platform mean completion rate |
| `lang` | 1.0 if audio is in the user's first content language; 0.8 if audio is in any of the user's languages; 0.5 if only subtitles are |
| `pop` | Percentile rank of 7-day distinct viewers among eligible series in the same original-language market |
| `fresh` | `0.5^(age_days / 7)`, where `age_days` counts from the latest episode's `publish_at` |
| `eng` | 1 if the user liked, favorited or follows the series, else 0 |
| `rewatch` | Percentile rank of the series' 30-day rewatch rate (share of viewers who watched ≥ 50 % of an episode twice) |

## 13. Production approval gates (Creator Studio)

| Gate | Artifact | Approver | Evidence required | Blocks |
|---|---|---|---|---|
| G1 | Screenplay version | Producer (own) or owner | Continuity check report, runtime estimate | Scene breakdown |
| G2 | Character (reference set + voice) | Producer or owner | References selected; voice licence or consent ID | Scene generation using that character |
| G3 | Storyboard / shot list (optional per project) | Producer | Frames per scene | Video generation if enabled |
| G4 | Scene output version | Producer | Output asset + safety check pass | Assembly |
| G5 | Automated QC | System | QC report pass (BR-1010) | Submission |
| G6 | Rights and compliance checklist | Producer submits; owner verifies | BR-1015 items complete | Publication |
| G7 | Language version | Localization reviewer or owner (BR-1102) | Localization QC pass (BR-1106) | Publishing that language |
| G8 | Publication | Owner or content_manager, not the producer (ROLE-005) | G1-G7 status, cost summary | Publication |

| ID | Rule |
|---|---|
| BR-1000 | Gates apply in the order above. A stage cannot start while its blocking gate for the input artifact version is unapproved (`409 GATE_NOT_PASSED {gate}`). |
| BR-1001 | **Publication preconditions (invariant).** AI-produced episodes need G1, G2 (all characters in the episode), G4 (all scenes), G5, G6, G7 (at least the original language) and G8, all bound to the current versions. Uploaded (non-AI) episodes need G5, G6 and G8. |
| BR-1002 | Every script version stores its generation context: `story_bible_version`, IDs of the episode summaries used, prompt template version, model + version. |
| BR-1003 | Approvals bind to the artifact's content hash. Any edit creates a new DRAFT version. It invalidates that artifact's approval and marks dependent artifacts `STALE`: a script change marks changed scenes STALE; a character change marks scenes containing that character STALE. STALE artifacts are never auto-regenerated. |
| BR-1004 | A generation request over the job approval threshold needs budget approval (BR-1204) before submission. |
| BR-1006 | **Resumability.** Each stage has a state ∈ {PENDING, RUNNING, SUCCEEDED, FAILED, STALE}. Resume re-runs only non-SUCCEEDED stages, or SUCCEEDED stages whose input hash changed. |
| BR-1007 | Scene regeneration touches only that scene plus downstream assembly and QC. Other scenes' assets are reused. |
| BR-1008 | The G8 record stores approver, timestamp, episode version, language versions, QC report ID, rights checklist ID and cost summary. |
| BR-1009 | Scheduled publication re-validates BR-1001 at `publish_at`. On failure: no publish, state `SCHEDULE_FAILED`, owner and approver notified. |
| BR-1010 | **Automated QC thresholds (DASTOVIA defaults).** Blocking checks: the file decodes end to end; aspect exactly 9:16 (1080×1920 or 720×1280 renditions); duration within ±10 % of the script target; no black segment > 0.5 s unless tagged as an intentional fade; no frozen video > 2.0 s unless tagged; audio-video offset ≤ 80 ms; true peak ≤ -1 dBTP; no missing scenes vs the scene list; subtitle cues non-overlapping and within ±200 ms of the dialogue line; every dialogue line has a subtitle cue. |
| BR-1014 | Loudness target: integrated -16 LUFS ±1 LU, true peak ≤ -1 dBTP (DASTOVIA default; not a cited standard). |
| BR-1015 | **Rights checklist (G6)**, all items required: (a) every asset has a rights record (`ORIGINAL_AI`, `LICENSED`, `OWNED_UPLOAD`) with territory and term covering the publication; (b) music licensed for the territory and term; (c) each cloned voice has an active consent record whose scope covers this project and language (BR-1335); (d) no real-person likeness without a release record; (e) every model used has `commercial_use_allowed = true` and terms checked ≤ 180 days ago (BR-1337); (f) AI disclosure flags set (BR-1336). |
| BR-1016 | Unpublish/republish needs no new approvals if no artifact version changed. |

## 14. Localization publish policy

| ID | Rule |
|---|---|
| BR-1100 | **Language version states**: `NOT_STARTED → GENERATING → QC_FAILED / IN_REVIEW → CHANGES_REQUESTED → IN_REVIEW → APPROVED → PUBLISHED ⇄ UNPUBLISHED`. Audio and subtitle tracks are separate versions, each with its own state. |
| BR-1101 | Viewers see only PUBLISHED tracks. The language picker lists only those. |
| BR-1102 | **No auto-publish by default (invariant default).** A track reaches APPROVED only by explicit human approval from a localization_reviewer or owner, after QC passes. |
| BR-1103 | **Auto-publish policy (opt-in).** The owner may enable `loc.auto_publish` per (series, language, track type). It is audited, needs four-eyes, and expires after 90 days unless renewed. While enabled, a track with zero blocking QC issues is auto-APPROVED with `auto_approved = true` and is labelled per BR-1107. It cannot be enabled globally, or for series rated 18+. |
| BR-1104 | The original-language version must be PUBLISHED no later than any localized version of the same episode. |
| BR-1105 | Glossary lock: character names and glossary terms follow the series glossary per language. A deviation is a blocking QC issue. |
| BR-1106 | **Localization QC (blocking)**: dialogue line count equals the source; speaker of each line equals the source speaker; each dubbed line's duration ≤ 115 % of its slot after retiming; true peak ≤ -1 dBTP; subtitle cue start within ±200 ms of the dubbed line start; each character uses the voice assigned for that language; reading speed ≤ 20 characters/s (≤ 10 for zh, ja, ko) (DASTOVIA defaults). Non-blocking warnings: back-translation similarity below threshold; untranslated-token detection. |
| BR-1107 | **Labels.** Tracks generated by TTS show "AI voice". Auto-approved, unreviewed subtitles show "Auto-translated". Reviewed machine translations show "AI-assisted translation". This is consistent with MR-24 [S24]. |
| BR-1108 | A reviewer correction creates a new version. Approval binds to its hash (BR-1003). |
| BR-1109 | A cloned character voice may be used in language X only if the consent scope covers X. Otherwise a licensed library voice must be cast (G2 for that language). |
| BR-1110 | Captions in the original language are mandatory for publication (NFR-A11Y-03). |

## 15. AI cost limits, retries and routing

### 15.1 Budgets

| ID | Rule |
|---|---|
| BR-1200 | **Budget scopes**: platform per calendar month (UTC); per project (lifetime); per episode; per job (max). Optional per-provider monthly cap. |
| BR-1201 | **Default platform budget = USD 0 (invariant default).** Every job with estimated cost > 0 is blocked (`BUDGET_NOT_SET`) until the owner sets a budget (brief section 2.5: no spending without authorization). Zero-cost jobs (self-hosted) are allowed. The owner sets two limits, per UTC day and per UTC month; a paid job must fit both, and a new period keeps the last limit (D-045). |
| BR-1202 | **Estimate** before submission = Σ (model unit price × units) using the model's current `price_version`. If pricing is unknown, the estimate is null and the job needs manual approval with an explicit cost cap. |
| BR-1203 | **Reservation.** `reserve = estimate × 1.2` is atomically reserved against every scope. If any scope's `remaining < reserve`, the result is `BUDGET_EXCEEDED {scope}` and nothing is submitted. A paid cloud model with an exact price per second reserves that price, tax included, and one second more instead of the factor: its seller bills the seconds of the finished file (D-045). |
| BR-1204 | Jobs with estimate > USD 5 (config `ai.job_approval_threshold_usd`), or that would push an episode over its budget, need approval: from a producer with budget permission within the project budget, otherwise from the owner. A paid cloud take (D-045) can be started only by the owner, and his confirmation of the exact price is the approval. |
| BR-1205 | Alerts at 50 %, 80 % and 100 % of each scope. At 100 % new reservations are blocked; running jobs finish. |
| BR-1206 | **Settlement.** Actual cost (provider-reported, or computed from metered usage) replaces the reservation and the remainder is released. Any overage is recorded and alerted. If a scope is now exceeded, BR-1205 applies. |
| BR-1207 | Every attempt, including failed attempts the provider bills, writes a cost line: `job_id`, `attempt_no`, provider, model, `price_version`, units, estimated, actual, currency, `is_test`. |
| BR-1208 | Cost per finished minute = Σ cost lines of all attempts and variants for a published episode version ÷ runtime in minutes. |
| BR-1209 | Per-model concurrency and rate limits use tokens. Jobs over the limit wait in the queue and never fail for it. |
| BR-1210 | Budget changes are audited and alerted (BR-858). |

### 15.2 Retry and fallback

| Error class | Examples | Auto-retry? |
|---|---|---|
| TRANSIENT | timeout, 408, 5xx, network reset | Yes (BR-1221) |
| PROVIDER_CAPACITY | 429 / Retry-After | Yes, honouring Retry-After ≤ 10 min |
| CONTENT_REJECTED | provider safety/policy refusal | **No** |
| INVALID_INPUT | 400/422, unsupported parameters | **No** |
| AUTH_OR_QUOTA | 401/402/403, key revoked, credits exhausted | **No**; opens the circuit (BR-1230) and alerts |
| UNKNOWN_STATE | submitted, no reliable status | **No resubmit**; reconcile (BR-1226) |

| ID | Rule |
|---|---|
| BR-1220 | Every provider error is mapped to exactly one class above by the adapter. Unmapped errors are UNKNOWN_STATE if the request may have been accepted, otherwise TRANSIENT. |
| BR-1221 | **Max attempts on the same model**: CHEAP class (text, translation, STT, short TTS, image) 3; EXPENSIVE class (video, lip sync, upscale, music, voice-model training) **2**. Backoff `30 s × 2^(n-1)` ±20 % jitter. |
| BR-1222 | CONTENT_REJECTED, INVALID_INPUT, AUTH_OR_QUOTA and user-cancelled jobs are never auto-retried, and are never auto-sent to a fallback model. Routing around a safety refusal is forbidden. |
| BR-1223 | **Fallback.** After TRANSIENT/CAPACITY exhaustion, if `fallback_enabled`, the next fallback model is eligible, its estimate ≤ 1.5 × the original estimate, and BR-1203 succeeds: 1 attempt per fallback model, at most 1 fallback model for EXPENSIVE and 2 for CHEAP. |
| BR-1224 | **Per-job spend cap (invariant).** Cumulative (actual + reserved) cost across all attempts ≤ 2.0 × the original estimate. The next attempt is skipped if it could exceed the cap. |
| BR-1225 | After exhaustion the job is `FAILED_NEEDS_REVIEW`, the owner is notified and it goes to the DLQ (BR-1231). No further automatic action. |
| BR-1226 | **No blind resubmission (invariant).** Before any retry of an attempt that may have been accepted, query provider status by provider job ID or idempotency key. If still unknown after 3 checks over 15 min: `UNKNOWN_NEEDS_RECONCILE`. Reconciliation polls for 24 h, then a human decides. The attempt is never resubmitted automatically. |
| BR-1227 | Idempotency: the caller's job key dedupes job creation (same key gives the same job). Attempt key `{job_id}:{attempt_no}` is sent to providers that support idempotency. |
| BR-1228 | Manual retry is allowed from `FAILED_NEEDS_REVIEW` or a QC rejection, as a new attempt with a new reservation. ≤ 5 manual retries per scene per day; more needs the owner. |
| BR-1229 | Max wall time per class (config, per-model override): text 2 min, image 5 min, TTS 5 min, video 30 min, lip sync 30 min, upscale 30 min. Then a BR-1226 status check. |
| BR-1230 | **Circuit breaker** per (provider, model): opens on ≥ 50 % TRANSIENT failures over the last 20 calls within 10 min, or on any AUTH_OR_QUOTA error. Open for 5 min, then half-open with 1 probe (cheapest task type); success closes it. Open circuits are skipped by routing (BR-1240). |
| BR-1231 | DLQ items are visible in Admin and never auto-replayed. |
| BR-1232 | One user action may enqueue ≤ 50 generation jobs (for example "generate all scenes"); more needs the owner. |

### 15.3 Routing

| ID | Rule |
|---|---|
| BR-1240 | **Score** for each eligible model: `R = wq·quality + wc·(1 - cost_n) + wl·(1 - latency_n) + wa·availability`. `quality` = mean admin rating (1-5)/5, default 0.6 if there are < 10 ratings. `cost_n` = estimate / max estimate among eligible models. `latency_n` = p50 latency / max. `availability` = 1 - 24 h error rate. Presets: QUALITY (0.6, 0.1, 0.1, 0.2), ECONOMY (0.2, 0.6, 0.1, 0.1), SPEED (0.2, 0.1, 0.6, 0.1). An admin-pinned default model is used if it is eligible and its circuit is closed. Otherwise the highest R wins, with ties broken by lower cost. |
| BR-1241 | **Hard filters**: capability, input types (reference images, audio), output format, aspect 9:16, duration, resolution, language, provider region allowed for the project, model `active`, circuit not open, `commercial_use_allowed` for publishable projects, budget reservable. |
| BR-1242 | `deprecated` models are not selected for new jobs. Running jobs complete. |

## 16. Content moderation and copyright

| ID | Rule |
|---|---|
| BR-1300 | **Invariant.** Only original, licensed or otherwise authorized content may be published (BR-1015). |
| BR-1310 | **Report categories and action SLAs**: P0 (child sexual exploitation, imminent harm, terrorism) ≤ 1 h; P1 (copyright, real-person likeness/privacy, non-consensual intimate content, other illegal content) ≤ 24 h; P2 (violence, hate, harassment, sexual content beyond rating, misleading deepfake) ≤ 72 h; P3 (spam, quality, other) ≤ 7 days. The SLA clock starts at report receipt. **A complaint of a person is answered within `support.answer_due_working_days` = 5 working days** (law of the Kyrgyz Republic, Art. 119), or the person is told why it takes longer; the earlier of the two deadlines counts. The answer names the regulator as the next step. |
| BR-1311 | Reporters get an immediate acknowledgement, and a decision notice for P0-P2 when the case closes. |
| BR-1312 | The affected party gets a statement of reasons: action, ground, facts, automated or not, and redress. They may appeal within 6 months. A different moderator decides within 5 working days (the same setting as BR-1310). These rules align with the EU DSA (UNVERIFIED (model knowledge)). |
| BR-1313 | **Actions**: NONE, AGE_RESTRICT, GEO_RESTRICT, UNPUBLISH, REMOVE, WARN, SUSPEND (7 or 30 days), TERMINATE. An emergency unpublish takes effect ≤ 60 s. |
| BR-1314 | **Suspected child sexual abuse material**: immediate removal, evidence preserved per law, reported to the competent authority (for example NCMEC in the US, UNVERIFIED (model knowledge)), uploader terminated. Never re-shared internally beyond the legal minimum. |
| BR-1315 | Report abuse controls: ≥ 10 reports per day per actor are rate-limited. Reporters with > 80 % of their last ≥ 30 reports rejected are deprioritized. |
| BR-1320 | **Copyright notice intake**: web form plus designated agent email. Completeness is checked against the 512(c)(3) elements: signature, identification of the work and material, contact details, good-faith statement, accuracy statement under penalty of perjury [S14]. An incomplete notice gets a request to complete it and no takedown. |
| BR-1321 | A complete notice leads to disabling access to the identified material within 24 h ("expeditiously" [S14]) and notifying the uploader or producer with a redacted copy. |
| BR-1322 | **Repeat infringer policy** (required by 512 [S14]; thresholds are DASTOVIA's): 3 valid strikes in 12 months terminate upload/creator privileges. Strikes expire after 12 months. Strikes whose material was restored after a counter-notice are removed. |
| BR-1323 | **Counter-notice**: forwarded to the claimant. The material is restored no less than 10 and no more than 14 business days after receipt, unless the claimant reports a court action [S14]. |
| BR-1324 | During a copyright dispute the episode is UNPUBLISHED (not REMOVED). Final removal triggers the BR-260 refunds. |
| BR-1325 | A licence `end_date` or territory end auto-unpublishes (or geo-restricts) at that instant. Alerts go out 30 days ahead. |
| BR-1326 | Notices, counter-notices and decisions are retained 3 years. |
| BR-1330 | **Originality screening**: prompts and generated scripts are checked against an admin-maintained protected-franchise/character list. A match blocks the prompt, or flags the output for review. A text-similarity check against known works is P2. |
| BR-1331 | **Real persons**: prompts naming a real person (public-figure list + NER) are blocked for image, video and voice tasks unless a likeness release record is linked. |
| BR-1332 | **Invariant.** No sexual content involving minors in any prompt or output. A hard block, plus account review. |
| BR-1333 | Generated outputs pass an automated safety classifier where available before G4. Flagged outputs go to moderator review. |
| BR-1334 | Prompts, model and version, and outputs are retained with the job for audit (NFR-RET). |
| BR-1335 | **Voice cloning** requires an active consent record: identity, scope (projects, languages), term, compensation reference, revocation contact. After revocation there are no new generations, and published assets using the voice are flagged for review within 30 days under the contract terms. |
| BR-1336 | **AI disclosure**: every series or episode with AI-generated video or audio shows an "AI-generated" label on the series page and in player info, and carries machine-readable metadata on its assets. Required before EU availability (EU AI Act Art. 50, applicable from 2 Aug 2026 per secondary sources [S24]; final wording needs legal review). |
| BR-1337 | A model with `commercial_use_allowed = false`, or with terms unchecked for > 180 days, cannot run jobs for projects marked for publication. |
| BR-1340 | **Geo**: `available_countries` per series, with episode overrides. The playback country is the IP geolocation at token issuance. Rights territories are enforced automatically from rights records. |

## 17. Accounts, age, consent, devices

| ID | Rule |
|---|---|
| BR-1400 | `min_age` default **13**, configurable per country; the higher of the two values applies. **Kyrgyzstan: 14** (`account.min_age_by_country`), the age of own consent in Art. 81 of the Digital Code. **FOUNDER** may choose a 16+ or 18+ platform. |
| BR-1401 | Age below `min_age` at the gate: registration refused, DOB not stored, the device blocked from the age gate for 24 h, neutral message (COPPA context [S12]). |
| BR-1402 | **Ratings** ALL, 13+, 16+, 18+. Max allowed: guest 16+ (`guest.max_rating`); age 13-15 → 13+; age 16-17 → 16+; age ≥ 18 → 18+, only if 18+ is enabled in the country and age is verified where law requires (MR-03). **Every title has a rating**, and it is shown on the series page, on tiles and, at the start of an episode, in a corner of the picture on at least 5 % of the frame (Law No. 185, Art. 3(1-1)). |
| BR-1403 | **Minor profile (13-17)**: no personalized ads; no web purchases; no auto-unlock; promotions push off by default; app-store purchases governed by store parental controls. |
| BR-1404 | Personalized ads iff age ≥ 18 AND consent given where a CMP applies [S10] AND no opt-out (GPC/"do not share"). Otherwise non-personalized ads only. |
| BR-1405 | **Age-signal precedence**: store-verified signal > parent/store-declared signal > self-declared DOB ([S17][S18]). If signals conflict, the lower age applies. |
| BR-1406 | **Served countries.** `platform.served_countries` says where new guests and new accounts can start; elsewhere the answer is `403 REGION_NOT_SERVED`. Who already has an account or a guest session keeps it, also when travelling. An unknown country is served, but titles with a country list stay closed there (BR-1340). |
| BR-1410 | Legal documents (Terms, Privacy, Community Guidelines) are versioned `MAJOR.MINOR`. An acceptance record stores `{user_id, doc_type, version, locale, ts, platform, ip_hash}`. |
| BR-1411 | A MAJOR change requires blocking re-acceptance at next app open or login, before any purchase, reward or unlock. A MINOR change shows an in-app notice only. **Notice:** a MAJOR change of a text that already applies starts at the earliest `legal.terms_notice_days` = **30 days** after its publication, and the server moves an earlier date. Until then the old text applies and nobody is blocked. |
| BR-1412 | Users who decline re-acceptance may only export data, ask for the refunds of BR-627 and BR-727 where they apply, or delete their account. |
| BR-1420 | Signed-in devices per account: `max_devices` of the plan (default **5**). Login on one more device prompts the user to sign one out (the oldest is suggested). |
| BR-1421 | Concurrent streams per account: `max_streams` of the plan (Free 1, see BR-601; heartbeat every 30 s, lease TTL 60 s). One more gets `409 STREAM_LIMIT` with an option to stop the others. |
| BR-1430 | **Deletion**: `pending_deletion` immediately (sessions revoked); restorable by logging in within 30 days; at day 30, hard delete of PII, profile, history, unlocks and wallet (forfeited); payment and ledger records pseudonymized (tombstone ID) and retained per NFR-RET. Rewarded unlocks and counters keep only the tombstone id, so deleting and registering again with a new account does not change the old day. Required by [S1][S6]. |
| BR-1431 | Deletion is allowed with an active store subscription. The flow shows store cancellation steps. Later store events attach to the tombstone and never recreate the account. |
| BR-1432 | **Data export**: at most 1 request per 7 days; delivered within `privacy.request_due_working_days` = **7 working days** (target 72 h; Art. 73 of the Digital Code; Saturdays and Sundays do not count, public holidays are not taken into account, so the deadline is never too late); the same deadline for corrections; link TTL 7 days; re-authentication required to download. |

## 18. Notifications

| ID | Rule |
|---|---|
| BR-1500 | **Categories**: SECURITY (mandatory), TRANSACTIONAL (mandatory email), NEW_EPISODES (opt-in per followed series), REWARDS (daily/expiry reminders), PROMOTIONS (explicit opt-in in EEA/UK/CH; off by default for minors). |
| BR-1501 | A push is sent only if OS permission is granted AND the category is enabled. |
| BR-1502 | Quiet hours default 22:00-08:00 user local time. Non-security pushes are deferred to the end of quiet hours. |
| BR-1503 | ≤ 3 non-transactional pushes per user per day, and ≤ 1 promotion per day. |
| BR-1504 | Every marketing email or push has an unsubscribe/settings link. Opt-out is effective ≤ 24 h. |
| BR-1505 | Content is localized to the UI language. Push payloads contain no PII or tokens. |
| BR-1506 | Campaigns targeting > 10,000 users need the owner and are audited. |

## 19. Configuration registry (defaults)

All keys are changeable only by the owner unless noted. Every change is audited (BR-850). Code: `packages/contracts/src/settings.ts`. Limits of rewarded unlocks are versioned rows (`rewarded_unlock_policies`) and benefits are columns of the plan, not settings.

| Key | Default | Range / notes |
|---|---|---|
| `access.free_episode_count_default` / `access.free_episode_share_max` | 10 / 60 % | The smaller one, at least 1 (BR-101) |
| `access.premium_only_free_count_default` | 3 | 0-10000 |
| `access.episode_price_default_coins` | 40 | 1-5000 (BR-109) |
| `rewarded_unlock_policies.daily_limit` | 10 (D-036; was 15) | 0-100, per country and platform. Owner only (BR-217) |
| `rewarded_unlock_policies.duration` | PERIOD 72 h | **FOUNDER** (BR-218) |
| `platform.time_zone` | UTC | **FOUNDER** |
| `rewards.unlock.reset_time_zone` | empty = platform zone | Asia/Bishkek is offered (BR-216) |
| `rewards.unlock.country_change_min_days` | 30 | 1-365 (BR-217) |
| `ads.coin_rewards.enabled` | false | Takes slots of the daily limit (BR-517) |
| `access.auto_unlock_daily_max` | 20 | 0-100 |
| `economy.bonus_expiry_days.*` | 30 | 7-365 |
| `economy.coin_packs` | BR-405 (**FOUNDER**) | Owner only |
| `economy.web_purchase_daily_max` | 5 purchases / USD 200 | Owner only |
| `payments.checkout_ttl_min` | 30 | 5-1440 |
| `payments.gateway.retry_days` | [1, 3, 6] | BR-626 |
| `payments.refund.auto_window_days` / `_by_country` | 14 / empty | 0-60, 0 = a person decides (BR-723) |
| `payments.refund.leaving_plan_countries` / `leaving_coins_countries` | no country | **FOUNDER** with the lawyer (BR-627, BR-727) |
| `rewards.daily.schedule` | [5,5,10,10,15,15,30] | 7 integers ≥ 0 |
| `rewards.daily_earn_cap` | 300 | 0-10000 |
| `rewards.claim_min_interval_h` | 12 | 1-23 |
| `rewards.tz_change_min_days` | 30 | 1-365 |
| `referral.referrer_reward` / `referee_reward` | 100 / 50 | ≥ 0 |
| `referral.monthly_cap` / `lifetime_cap` | 10 / 50 | ≥ 0 |
| `ads.rewarded.reward_amount` | 10 | 1-1000, per-country override |
| `ads.rewarded.hourly_cap` / `daily_cap` / `cooldown_s` | 15 / 15 / 30 | Coin ads only (BR-510) |
| `ads.rewarded.device_daily_cap` | 30 | |
| `ads.rewarded.session_ttl_min` | 60 | 10-120 |
| `ads.rewarded.allow_premium` | false | |
| `ads.rewarded.enabled_countries` | empty list = all | Coin ads only (BR-513) |
| `ads.days_without_ads` | empty | Date, country or everywhere, reason (BR-513) |
| `ads.web_rewarded.enabled` | false | Coin ads on the web. Needs a network with verifiable callback (BR-520) |
| `ads.web_rewarded.hourly_cap` / `daily_cap` | 15 / 15 | Coin ads only |
| `ad_providers.client_attested_allowed` | false | Per network and platform, owner only (BR-521) |
| `ads.interstitial.every_n_boundaries` / `min_gap_min` | 3 / 5 | Minors: gap 10 |
| `subscription_plans.grace_days` / `premium.web_hold_until_day` | 7 / 30 | The grace period belongs to the plan |
| `premium.family_sharing` | false | **FOUNDER** |
| `guest.session_ttl_days` | 90 | |
| `guest.max_rating` | 16+ | |
| `guest.wallet_enabled` | false | GUEST-006 |
| `account.min_age` / `account.min_age_by_country` | 13 / KG 14 | **FOUNDER** (BR-1400) |
| `privacy.request_due_working_days` | 7 | 1-20 (BR-1432) |
| `support.answer_due_working_days` | 5 | 1-20 (BR-1310, BR-1312) |
| `legal.terms_notice_days` | 30 | 0-180 (BR-1411) |
| `platform.served_countries` | everywhere | **FOUNDER**, all except a list or only a list (BR-1406) |
| `subscription_plans.max_devices` / `max_streams` | 5 / 1-4 | Per plan (BR-601) |
| `analytics.valid_view` | 10 s, 30 %, 30 min | BR-765 |
| `auth.reauth_max_age_min` / `auth.reauth_report_max_age_min` | 5 / 30 | BR-858 |
| `admin.four_eyes.coin_grant_threshold` | 5000 | 0-5000, can only be lowered |
| `admin.four_eyes.refund_threshold_usd` | 100 | |
| `admin.four_eyes.window_days` | 30 | 1-365, for the sums per user (BR-853) |
| `admin.four_eyes.staff_daily_coins` / `staff_daily_refund_usd` | 20000 / 500 | One staff member in 24 h |
| `admin.four_eyes.comp_premium_days` / `access_grants_per_user` | 90 / 10 | 0-90 / 0-100, per user in the window |
| `rec.weights` | BR-903 | Sum = 1.0 |
| `rec.exploration_every_n` | 10 | |
| `ai.budget.platform_monthly_usd` | 0 | **FOUNDER** sets |
| `ai.job_approval_threshold_usd` | 5 | |
| `ai.reservation_factor` | 1.2 | 1.0-2.0 |
| `ai.job_cost_cap_factor` | 2.0 | 1.0-2.0 |
| `ai.retries.cheap` / `ai.retries.expensive` | 3 / 2 | ≤ 5 / ≤ 3 |
| `ai.fallback.max_cost_factor` | 1.5 | |
| `ai.circuit.fail_ratio` / `window_calls` / `open_min` | 0.5 / 20 / 5 | |
| `loc.auto_publish` | false (per series/language) | Four-eyes; 90-day expiry |
| `qc.loudness_lufs` / `true_peak_dbtp` | -16 / -1 | |
| `notif.quiet_hours` | 22:00-08:00 | User-editable |
| `notif.daily_push_cap` | 3 | |

## 20. Worked test vectors

Each vector is Given / When / Then. Each maps to at least one automated test in the QA plan.

| # | Rules | Given | When | Then |
|---|---|---|---|---|
| TV-01 | BR-101/102/203 | Series free count 10; guest | Guest opens Ep 10, then Ep 11 | Ep 10 `ALLOW(FREE)` + token. Ep 11 `LOCKED{requires_account:true}` and no token issued |
| TV-02 | BR-104 | Free count 10; Ep 5 override LOCKED | Viewer with no grants opens Ep 5 | `LOCKED`, offers include `COINS(40)` |
| TV-03 | BR-106 | Free count 10; user U has `max_position = 30 s` on Ep 9, none on Ep 10 | Admin sets free count to 8 | U: Ep 9 `ALLOW(GRANTED_UNLOCK)` (unlock source POLICY_GRANDFATHER, 0 coins). Ep 10 `LOCKED`. User V (no progress): Ep 9 `LOCKED` |
| TV-04 | BR-310/312/352 | Lots: B1 bonus 20 (exp D+2), B2 bonus 30 (exp D+10), P1 purchased 100 (created D-5), P2 purchased 50 (created D-1); balance 200 | Unlock price 60 | Consumes B1 20, B2 30, P1 10. 3 ledger rows with one operation_id; balances 200→180→150→140. P1.remaining = 90 |
| TV-05 | BR-322 | Bonus lot of 40 expires at T; no other coins; price 40 | Unlock at T-1 ms; separately, unlock at T | First succeeds. Second returns `402 INSUFFICIENT_COINS`, and the expiry job writes `EXPIRY -40` |
| TV-06 | BR-357/205 | Balance 50; price 50 | Two concurrent unlocks of Ep 12 with different keys | Exactly one debit of 50. The other returns `ALREADY_ENTITLED, debited 0`. Final balance 0; one unlock row |
| TV-07 | BR-357 | Balance 50; price 50 each | Concurrent unlocks of Ep 12 and Ep 13 | Exactly one succeeds; the other `402`. Balance 0 |
| TV-08 | BR-354 | Unlock succeeded with key K | Same request replayed with K; then K with a different episode | First replay: identical response, ledger row count unchanged. Second: `409 IDEMPOTENCY_CONFLICT` |
| TV-09 | BR-505/508 | Valid SSV callback `transaction_id = X` | Delivered 5 times | One `BONUS_CREDIT +10`; five HTTP 200 responses; session CREDITED |
| TV-10 | BR-503 | Callback with `custom_data` = an unknown session ID | Received | No credit; HTTP 200; logged REJECTED(unknown_session) |
| TV-11 | BR-510 | Coin ads are on, the owner lowered the hourly cap to 6; 6 coin sessions credited in the last 60 min | User requests a new session | `429 AD_CAP_HOURLY {retry_after}` |
| TV-12 | BR-452/454/455 | `reward_timezone = Asia/Tashkent` (UTC+5); claimed at 2026-12-16 23:30 local (18:30Z), streak 3 | Claim at 2026-12-17 08:00 local; again at 11:30 local | 08:00 → `409` (opens 11:30 local = 06:30Z). 11:30 → success, streak 4, +10 coins |
| TV-13 | BR-455 | Last claim on reward day D-2 | Claim on D | streak = 1, +5 |
| TV-14 | BR-701 | Lot P1 (550 purchased, remaining 100), bonus lot 30, lot P2 purchased 1150 | Apple REFUND for P1 | Clawback 550 = 100 (P1) + 30 (bonus) + 420 (P2). P2 remaining 730; debt 0 |
| TV-15 | BR-701/710 | As TV-14 but no P2 | Apple REFUND for P1 | Clawback 130; `coin_debt = 420`; all balances 0 |
| TV-16 | BR-710 | `coin_debt = 420` | Daily bonus +10 | `BONUS_CREDIT +10` then `DEBT_REPAYMENT -10`; balance 0; debt 410 |
| TV-17 | BR-712 | State after TV-15 | Apple REFUND_REVERSED for P1 | Debt → 0. Re-credit 130: purchased 100 at P1's unit value, plus bonus 30 with expiry ≥ now + 7 d |
| TV-18 | BR-603/616 | Google subscription active | RTDN `SUBSCRIPTION_IN_GRACE_PERIOD`, then `SUBSCRIPTION_ON_HOLD` | After first: state grace, premium episode `ALLOW(PREMIUM)`. After second: state on_hold, `LOCKED` |
| TV-19 | BR-614 | Apple subscription, period end E | `DID_CHANGE_RENEWAL_STATUS AUTO_RENEW_DISABLED` at E-3 d | Access until E; at E with `EXPIRED` → state expired → locked |
| TV-20 | BR-202/205 | User has premium (active) and a coin unlock for Ep 20 | Plays Ep 20; then calls unlock Ep 21 (premium-covered) | Ep 20 `access_source = PREMIUM`. Ep 21 unlock → `ALREADY_ENTITLED`, 0 debit |
| TV-21 | BR-752/762 | Guest progress Ep 3: pos 40 s (`client_ts` 10:00). Account progress Ep 3: pos 100 s (`client_ts` 09:00), completed false | Merge | pos 40 s, `max_position` 100 s, completed false; guest session MERGED |
| TV-22 | BR-753 | Guest session G already merged into account A | Account B logs in on the device | No merge offer; API merge attempt → `409 MERGE_NOT_AVAILABLE` |
| TV-23 | BR-801/802/803/805 | Apple Sandbox transaction for the 550 pack in production | Once for an account marked as test account, once for an ordinary one | Test account: TEST lot 550 (VYT). Ordinary account: payment stored with `is_test`, nothing credited. Finance revenue report for the day unchanged (0) |
| TV-24 | BR-853/854/859 | Finance manager F1, owner O | F1 grants 6,000 coins to user U; F1, then finance manager F2, then O try to approve. Later O grants 6,000 coins to U, and then to O | Request PENDING_APPROVAL; F1 → `403 SELF_APPROVAL_FORBIDDEN`; F2 → `403 FORBIDDEN`; O → credited BONUS 6,000 with audit rows. The grant of O runs at once with `is_owner_decision`. The grant to O itself → `403 SELF_TARGET_FORBIDDEN` |
| TV-25 | BR-906 | Scored list top 6: S1e1, S1e2, S2e1, S1e3, S3e1, S4e1, all genre Drama except S4 Comedy | Re-rank | Greedy output: S1e1, S2e1, S1e2, S4e1, S3e1 (genre constraint relaxed: no candidate satisfied both), S1e3 (genre relaxed again). No adjacent same series; ≤ 2 per series in every 5-window |
| TV-26 | BR-1201/1203 | Platform budget 0 | Submit video job, estimate USD 2 | `BUDGET_NOT_SET`; nothing submitted |
| TV-27 | BR-1203 | Platform budget 100, spent 95 | Job estimate USD 5 (reserve 6) | `BUDGET_EXCEEDED{scope: platform}` |
| TV-28 | BR-1221/1223/1225 | Video job estimate USD 2; fallback model estimate USD 2.8 | Attempt 1 timeout (status check: failed), attempt 2 HTTP 503, fallback attempt HTTP 503 | 3 attempts total, then `FAILED_NEEDS_REVIEW`; 3 cost lines; no 4th attempt |
| TV-29 | BR-1222 | Video job | Provider returns content-policy refusal | No retry, no fallback; `FAILED_NEEDS_REVIEW (CONTENT_REJECTED)` |
| TV-30 | BR-1226 | Submit times out after the provider may have accepted | Status unknown after 3 checks in 15 min | `UNKNOWN_NEEDS_RECONCILE`; zero resubmissions |
| TV-31 | BR-1102/1101 | `loc.auto_publish = false`; DE audio passes QC | Pipeline completes | State IN_REVIEW; DE not listed for viewers |
| TV-32 | BR-1001 | Episode with all gates except G6 | Admin clicks Publish | `409 GATE_NOT_PASSED{G6}`; still unpublished |
| TV-33 | BR-260 | User U unlocked Ep 30 for 50 coins (30 bonus + 20 purchased), watched 40 %; user V unlocked and watched 95 % | Ep 30 set REMOVED | U refunded 30 bonus (new expiry ≥ now + 7 d) + 20 purchased; V gets nothing |
| TV-34 | BR-1401 | Age gate entry gives age 12 | Submit | Registration refused; no DOB persisted; gate blocked 24 h on the device |
| TV-35 | BR-214/216 | Limit 10, fresh account | 1st verified ad for Ep 12 | UNLOCKED, counter 0 → 1, "9 remaining", `access_expires_at` = now + 72 h, playback token issued |
| TV-36 | BR-216 | 9 unlocks used today | 10th and then 11th verified ad | 10th: UNLOCKED, 9 → 10, 0 remaining. 11th: refused at the start with `429 REWARD_LIMIT_REACHED`; a proof that still arrives ends REJECTED / LIMIT_REACHED |
| TV-37 | BR-216 | 15 used; reset zone Asia/Bishkek | Request at 23:59:59 and at 00:00:00 Bishkek time (17:59:59Z, 18:00:00Z) | First refused, second starts with 15 remaining |
| TV-38 | BR-216 | 15 used | Owner changes the zone to UTC and back; the user logs out, reinstalls, uses a second device and another IP | Still 0 remaining until the window that was open ends |
| TV-39 | BR-216/505 | 40 attempts with valid proofs for 40 episodes | 40 connections complete them at the same moment | Exactly 10 UNLOCKED with slots 1-10, 30 LIMIT_REACHED. Proven in SQL: `apps/backend/prisma/sql/reward-limit.proof.mjs` |
| TV-40 | BR-505 | One attempt | The same callback arrives 40 times at once | 1 UNLOCKED, 39 ALREADY_DONE, counter +1 |
| TV-41 | BR-219 | Ep 12 unlocked by an ad 10 h ago (72 h) | User opens Ep 12, then asks for an ad for it | `ALLOW(AD_UNLOCK, until)`; `409 ALREADY_ENTITLED`, counter unchanged |
| TV-42 | BR-254 | Ep 12 unlocked by an ad 72 h and 1 s ago | User opens Ep 12 | `LOCKED`; the ad offer is available again |
| TV-43 | BR-214/503 | Attempt in AD_SHOWN | The client reports `EARNED`; no callback arrives for 60 min | VERIFICATION_PENDING, then EXPIRED. Never unlocked, counter unchanged |
| TV-44 | BR-503/520 | Web, only Yandex configured | User opens a locked episode | No REWARDED_AD offer |
| TV-45 | BR-113/214 | Film F with ad unlock | One verified ad | Scope FILM: the whole film is open for 72 h, counter +1 |
| TV-46 | BR-517 | Coin ads on; 10 unlocks and 5 coin ads today | One more ad of either kind | `429 REWARD_LIMIT_REACHED` |
| TV-47 | BR-601/1421 | Standard plan, 2 streams | Third stream; STANDARD title; PREMIUM_ONLY title | `409 STREAM_LIMIT`; `ALLOW(PREMIUM)`; `LOCKED_PREMIUM` with `fromTier = PREMIUM` |
| TV-48 | BR-416 | Order 350.00 KGS | Signed callback says paid, the API of the provider says 3.50 KGS | No credit, alert, session stays open for review |
| TV-49 | BR-890 | Payments net USD 100; ads finalized USD 20; ads reported, not finalized USD 30 | Owner overview | Net revenue 120 confirmed; 30 as a separate estimate; no 150 anywhere |
| TV-50 | BR-892 | Payout report misses one payment and has another fee | Import | Payout saved; two reconciliation items; no payment or wallet changed |
| TV-51 | BR-613 | Basic annual, 3,650.00 KGS for 365 days, 300 whole days unused | Upgrade to Premium weekly, 350.00 KGS | Due now 350.00. Credit 3,000.00, extra days 60, next charge in 67 days. Old subscription SUPERSEDED and never charged again. (Day by day would have given 300 days of Premium) |
| TV-52 | BR-626 | Premium monthly bought at 499.00 KGS; the owner raises the list price to 599.00 | The renewal runs | The bank is asked for 499.00. Without a stored accepted price the database refuses the renewing subscription |
| TV-53 | BR-403 | Payment reported as AUTHORIZED, no credit | The report COMPLETED arrives twice at the same moment | One credit; the other call answers `duplicate: true` |
| TV-54 | BR-701/720 | 550 coins for USD 4.99, all unspent | Partial refund of USD 2.00, then a dispute over the full 4.99 | First takes `floor(550 × 200 / 499)` = 220, the dispute takes 330. Total 550, debt 0 |
| TV-55 | BR-217 | Limit 10 in KG, 25 in country X; reward country KG; 10 used | The user asks again from an address in X | `429 REWARD_LIMIT_REACHED`, limit 10. The reward country changes 30 days after the last change at the earliest, and the used unlocks stay counted |
| TV-56 | BR-853 | Finance manager F1 gave user U 3,000 coins ten days ago | F2 grants U 3,000 coins | 6,000 in 30 days: request PENDING_APPROVAL, nothing credited. Two such grants at the same moment: one is credited, one waits |
| TV-57 | BR-404 | `billing_uuid` = `00000000-0000-4000-8000-000000000001` | Computed by the database, the backend and the Android app | `11e594f481958c10e3015d0bf0447a22f068a8a647f475df15ce2c7ab4b8f3f1` in all three |
| TV-58 | BR-726 | Refund of a payment; the bank times out | The job runs again | No second refund call. The state is asked by `refund_reference`; the coins stay taken until the answer is clear |
| TV-59 | BR-217 | Weekly limit 20, 19 used this week; two devices start at the same moment | Both proofs arrive | One UNLOCKED, the other REJECTED / WEEKLY_LIMIT_REACHED |
| TV-60 | BR-507 | Attempt expired at 12:00 | A proof signed 11:58 arrives at 12:20; another one, signed 12:01, arrives too | First UNLOCKED, second gives nothing (LATE_CALLBACK) |
| TV-61 | BR-101 | Cap 10, share 60 %; nobody set a number | Seasons of 1, 2, 5, 10, 16, 17 and 60 episodes | 1, 1, 3, 6, 9, 10, 10 free episodes |
| TV-62 | BR-101/103 | Published series with 10 episodes, automatic, 6 free | Two episodes are removed; later ten are added; then the owner sets 2 | Still 6; then 10; then 2 and no longer automatic (BR-106 protects who watched) |
| TV-63 | BR-728 | Payment 100.00 captured | Our refund of 60.00 and a voided purchase of 60.00 from the store arrive at the same moment; then the bank opens a dispute over 100.00 | One of the two is written, the other refused; the dispute is written |
| TV-64 | BR-521 | Web, Yandex, `client_attested_allowed` false, then true | The browser reports the end of the ad | First: refused by the database. Then: UNLOCKED, state CLIENT_ATTESTED, one slot used, counted apart from verified ones |
| TV-65 | BR-1411/1432 | Terms 1.0 apply; a person asks for a copy of the data on Thursday 2026-12-17 | Terms 2.0 are published with "effective now" | 2.0 starts after 30 days, 1.0 applies until then. The copy is due on 2026-12-28 |
