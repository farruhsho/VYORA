# DASTOVIA - Product Requirements Document (PRD)

| Field | Value |
|---|---|
| Version | 2.0: amended for founder brief 6 (D-017): one ad opens one episode or film, films, plans, owner, payment providers, settlements |
| Date | 2026-12-17 |
| Owner | Agent 1 - Product Research & Business Logic |
| Status | Draft for orchestrator review. Pricing, legal and market items need founder input (see section 10) |
| Covers brief sections | 1, 2 (missing requirements), 6, 9, 10, 12, 13, 15, 16, 19 (critical journeys), 22, 23 |
| Companion doc | `docs/BUSINESS_RULES.md`: exact, testable rules (BR-xxx) and configuration defaults. Where the two disagree, BUSINESS_RULES.md wins for numbers and algorithms, and this PRD wins for scope and priority |
| Brand | "DASTOVIA" and "Stories Without Limits" are provisional until trademark, domain and store checks are done (brief section 1) |

## 0. Conventions

- **Requirement IDs**: `<MODULE>-NNN`, for example `PLAY-004`. IDs are stable: deprecated IDs are struck through, never reused.
- **Priority** follows brief section 22:
  - **P0** Critical: app starts, authentication, guest viewing, player, DB integrity, security, episode access control, payment/coin integrity.
  - **P1** Essential: series management, admin panel, AI provider architecture, production jobs, basic screenplay workflow, multilingual audio, analytics.
  - **P2** Growth: advanced recommendations, referrals, creator ecosystem, advanced automation, more providers and languages, personalization.
  - **P3** Future: social community, creator revenue share, live events, advanced AI editing, new formats.
- **MUST / SHOULD / MAY** have their RFC 2119 meanings.
- **Source tags**: `[S#]` refers to the source table in section 11. A claim tagged `UNVERIFIED (model knowledge)` could not be confirmed from a source opened during this research. It needs legal or vendor confirmation before anyone relies on it.
- **System letters**: A = Viewer Platform (web, Android, iOS), B = Creator Studio, C = Super Admin, D = AI Orchestration Engine, X = shared core (identity, content, entitlement, wallet, analytics, notifications).
- All monetary and coin numbers in this PRD are **configurable defaults**. Their keys are in BUSINESS_RULES.md section 19.

---

## 1. Product summary (brief sections 1, 6)

DASTOVIA is one product with four systems on one NestJS backend. They share one identity system, one content DB, one entitlement engine and one wallet ledger.

| System | Users | Core job | Clients |
|---|---|---|---|
| A Viewer Platform | Guests, viewers, premium viewers | Discover and watch vertical (9:16) episodic short dramas and films. Unlock episodes and films with coins, one rewarded ad or a plan | Next.js web; Flutter Android and iOS |
| B Creator Studio | Creators/producers (internal at first) | AI-assisted production: idea, Story Bible, script, characters, scenes, voice, localization, assembly, QC, submit | Next.js web (desktop-first) |
| C Super Admin | Owner, finance, content, support and marketing managers, moderators, technical administrator | Operate content, users, economy, AI providers, moderation, finance and BI | Next.js web (desktop-first) |
| D AI Orchestration Engine | Systems B and C (no end-user UI) | Provider-agnostic AI gateway: model registry, routing, job queue, cost control, retries, fallbacks | Backend module plus pg-boss workers |

**Business goal** (brief section 1): first, a compelling short-drama viewing experience. Second, original content at competitive cost through AI production.

### 1.1 Product KPIs

All KPIs are computed only from recorded events (brief section 16).

| KPI | Definition (event-based) | Owner |
|---|---|---|
| DAU / MAU | Distinct `actor_id` (user_id, or guest_session_id for guests) with at least 1 `session_start` in the UTC day / trailing 30 UTC days. Test accounts excluded | BI |
| Guest-to-registered conversion | Guests whose guest_session is merged into a new account within 30 days, divided by new guest sessions | BI |
| Episode completion rate | `playback_complete` (at least 90% of duration watched) / `playback_start`, per episode | BI |
| Unlock conversion | Users with at least 1 `episode_unlocked` (any paid source) / users who saw at least 1 `locked_episode_view` | BI |
| D1 / D7 / D30 retention | Share of a day-0 cohort with a `session_start` on day N | BI |
| ARPDAU | Confirmed net revenue (coins + plans + finalized ads, after refunds and fees) / DAU. Ad estimates are shown beside it, never inside it (BR-890) | Owner |
| Rewarded unlocks per active viewer | Successful rewarded unlocks / registered viewers of the day, with the share who reached the limit of 15 | Owner |
| Valid view | Session that passes BR-765. Rankings, revenue per title and reports count these only | BI |
| Cost per finished minute | Sum of AI + render costs of a published episode version / its runtime in minutes | Production |
| Gross margin (estimated) | (Net revenue - payment fees - AI costs - storage - delivery - infra) / net revenue | Finance |

---

## 2. Personas, roles and permissions

### 2.1 Personas

| Persona | Description | Primary goals | Key risks to manage |
|---|---|---|---|
| Guest | Anonymous visitor on web or mobile with a server-side `guest_session` | Watch free episodes, browse, search, trailers | Losing progress; being pushed to sign up too early (brief section 9.3) |
| Viewer | Registered account, free tier | Continue series; unlock with coins or ads; earn bonuses | Surprise charges; coin confusion; ad fatigue |
| Premium viewer | Registered account with an active or grace plan (Basic, Standard, Premium or an own plan of the owner) | What the plan includes: titles, ads, quality, streams, early access | Billing failures; access lost while still paying |
| Creator / producer | Internal producer at first; external creators are P2 (brief section 22) | Produce series efficiently within budget | Runaway AI cost; continuity errors; rights violations |
| Moderator | Trust & Safety staff | Triage reports, copyright notices, content actions | Over- or under-enforcement; slow response |
| Finance manager | Finance staff | Payments, refunds, settlements, bank lines, expenses, reconciliation | Test and real data mixed; unauthorized coin grants; seeing more than the job needs |
| Owner | Founder | One place for money: what came in, what is still owed by a bank, what an ad limit costs. Sets prices, limits and providers | Single point of compromise; estimates mistaken for money |
| Technical administrator | Operations staff | Integrations, AI gateway, languages, health, security | Access to money settings (not given) |

**The other roles** are permission bundles. They are not new code paths: `content_manager` (catalog and publication, no finance), `support_agent` (Support manager: tickets, read user, wallet and subscriptions; grant unlocks up to a limit), `marketing_manager` (campaigns, branding, SEO), `tech_admin` (integrations, AI gateway, infrastructure, security; no prices, payment secrets or reports), `localization_reviewer` (language QC and approval only), `ai_ops` (queue and provider health, no keys), `security_analyst` (security center). The exact keys are in `packages/contracts/src/permissions.ts`.

### 2.2 Permission matrix

Legend:
- **Y** allowed
- **O** own or assigned resources only
- **R** read-only
- **L** within a configured limit; above the limit it needs a second approver (four-eyes, BR-853)
- **-** denied

Every Admin/Studio permission is checked server-side (RBAC, brief section 17).

| # | Permission | Guest | Viewer | Premium | Creator | Moderator | Finance manager | Owner |
|---|---|---|---|---|---|---|---|---|
| 1 | Browse catalog, search, trailers | Y | Y | Y | Y | Y | Y | Y |
| 2 | Watch free episodes | Y | Y | Y | Y | Y | Y | Y |
| 3 | Watch locked episodes (when entitled, BR-201) | - | Y | Y | Y | R (review player) | - | Y |
| 4 | Watch premium-only and early-release episodes | - | - | Y (if the plan includes them) | O (own drafts) | R | - | Y |
| 5 | Save progress and history | Y (guest session) | Y | Y | Y | Y | Y | Y |
| 6 | Like / favorite | Y (guest session, merged later) | Y | Y | Y | Y | Y | Y |
| 7 | Follow series, notifications | - | Y | Y | Y | Y | Y | Y |
| 8 | Report content | Y (rate-limited) | Y | Y | Y | Y | Y | Y |
| 9 | Wallet: view, buy coins, spend | - (P0) | Y | Y | Y | Y | Y | Y |
| 10 | Claim daily bonus, tasks, referral; open content with a rewarded ad | - | Y | Y (ads only on plans that are not ad-free) | Y | Y | Y | Y |
| 11 | Buy or restore premium | - | Y | Y | Y | Y | Y | Y |
| 12 | Delete own account / export own data | n/a (clear guest data) | Y | Y | Y | Y | Y | Y (not the last owner) |
| 13 | Studio: create production project | - | - | - | Y | - | - | Y |
| 14 | Studio: edit project, Story Bible, script, scenes | - | - | - | O | - | - | Y |
| 15 | Studio: start AI generation jobs | - | - | - | O + L (budget) | - | - | Y |
| 16 | Studio: approve script, characters, scenes (gates G1-G4) | - | - | - | O | - | - | Y |
| 17 | Studio: approve a language version (G7) | - | - | - | O (if `allow_self_approval`) | - | - | Y (or localization_reviewer) |
| 18 | Submit episode for publication | - | - | - | O | - | - | Y |
| 19 | Approve publication / schedule / publish (G8) | - | - | - | - | - | - | Y (or content_manager) |
| 20 | Unpublish (emergency takedown) | - | - | - | - | Y | - | Y |
| 21 | Upload videos and episodes manually; edit metadata, categories, posters, trailers | - | - | - | O (drafts) | - | - | Y |
| 22 | Configure free episodes, unlock methods, access tier | - | - | - | - | - | R | Y |
| 22a | Coin, plan and episode prices; limits and duration of rewarded unlocks; payment and ad providers | - | - | - | - | - | R (prices) | **Y, only the owner** |
| 23 | Moderation queue: review and act on reports | - | - | - | - | Y | - | Y |
| 24 | Copyright notices and counter-notices | - | - | - | - | Y | - | Y |
| 25 | Search users, view profile (PII-minimized) | - | - | - | - | Y (no payment data) | Y (billing fields) | Y |
| 26 | Suspend / restore accounts | - | - | - | - | Y | - | Y |
| 27 | Manage roles and permissions | - | - | - | - | - | - | Y (MFA required; only an owner may touch an owner account) |
| 28 | View wallet ledger, subscriptions, payments of a user | - | O | O | O | - | R | R |
| 29 | Grant or deduct coins; grant or revoke unlocks; comp premium | - | - | - | - | - | L | L |
| 30 | Process web refunds; record chargebacks | - | - | - | - | - | L (above USD 100 the owner decides) | Y |
| 31 | Payments, settlements, bank lines, expenses, reconciliation and their exports | - | - | - | - | - | Y | Y |
| 31a | Full financial reports: overview, revenue, profitability, cash flow; approve sensitive finance actions | - | - | - | - | - | - | **Y, only the owner, after a fresh re-authentication** |
| 32 | AI providers, API keys (write-only), models, routing, fallbacks | - | - | - | - | - | - | Y (providers and models also `tech_admin`; keys owner only) |
| 33 | AI cost limits and budgets | - | - | - | R (own project) | - | R | Y |
| 34 | AI queue management (pause, cancel, re-prioritize) | - | - | - | O | - | - | Y |
| 35 | Prompt templates | - | - | - | R | - | - | Y |
| 36 | Platform settings, feature flags, kill switches | - | - | - | - | - | - | Y (integrations without money also `tech_admin`) |
| 37 | Audit log viewer | - | - | - | - | R (moderation domain) | R (finance domain) | R (all) |
| 38 | BI dashboards | - | - | - | O (own content) | R (T&S metrics) | R (finance operations) | Y |
| 39 | Manage test accounts and tester allowlist | - | - | - | - | - | R | Y |

**Role rules** (testable versions are in BUSINESS_RULES.md section 11):
- **ROLE-001 P0** A user may hold several roles. Effective permissions are the union of the roles. "Premium" is an entitlement, not a role.
- **ROLE-002 P0** Only the owner can assign or remove staff roles. Every change is audit-logged. The last active owner cannot be removed or deleted, and only an owner can act on an owner account (BR-860).
- **ROLE-003 P0** Staff roles (creator and above) require MFA. A staff session expires after 12 h, or 30 min idle, whichever comes first.
- **ROLE-004 P0** Separation of duties: nobody may approve a financial override they initiated, except the owner, whose single-handed decisions are flagged (BR-859). No staff member, the owner included, may grant coins, unlocks or a plan to their own account.
- **ROLE-005 P1** Separation of duties: the publication approval (G8) approver must not be the episode's producer, unless the platform setting `studio.allow_self_approval=true` (default `false` in production). If self-approval is used, the audit record is flagged.
- **ROLE-006 P1** Staff accounts cannot spend real money from staff privileges. Staff wallets are ordinary viewer wallets.
- **ROLE-007 P0** Money settings (row 22a) and full financial reports (row 31a) belong to the owner alone and cannot be given to another role. Writing needs a re-authentication younger than 5 minutes, reading a full report one younger than 30 minutes. Both are audited.

---

## 3. User journeys

Format: preconditions, then numbered steps, then **S** (success) and **F#** (failure paths). `CJ-xx` marks the brief section 19 critical journeys; see the traceability table in 3.5.

### 3.1 System A - Viewer journeys

**J-01 Guest opens DASTOVIA (CJ-01)**
- Pre: first launch, no account.
- Steps:
  1. App or web starts. The client requests `POST /guest-sessions` and receives a guest token (server-side `guest_session`, device-bound, TTL 90 days sliding).
  2. Locale is detected from device or browser. UI language is set to the best match among the 16 supported languages, falling back to en-US. Content language preference starts equal to the UI language.
  3. Age-rating default: guests see content rated at most `guest.max_rating` (default 16+). 18+ content is hidden (BR-1402).
  4. Consent: in regions that need a CMP (EEA, UK, CH [S10]), the consent dialog is shown before any non-essential SDK or ad loads. Elsewhere, the privacy notice is linked.
  5. The vertical feed loads: first item auto-plays muted on web (browser autoplay policies, UNVERIFIED (model knowledge)) and with sound on mobile unless the device is silent. The next item is preloaded under the data budget (NFR-PERF-07).
- S: first frame shown within NFR-PERF-01. A `session_start` event is recorded.
- F1: network offline. Show the offline state with retry, plus cached last feed if one exists. No crash.
- F2: guest-session creation fails. Retry 3 times with backoff, then show the error state. Playback of free content still needs a session: fail closed for locked content, fail open for the landing page.
- F3: region not served (geo-block config). Show a "not available in your region" page.

**J-02 Guest watches episodes 1 to 10 (CJ-02, CJ-03)**
- Steps:
  1. Guest taps a series card, then sees the series page (synopsis, episode list with lock badges, trailer).
  2. Guest taps Ep 1. Access resolver (BR-201) returns FREE. The server issues a short-lived signed playback token (TTL 10 min, scope episode+rendition).
  3. Player starts and reports progress every 10 s and on pause, background or swipe (BR-761).
  4. At the end of the episode, the next episode starts after a 3 s countdown with a cancel option. Ep 2 to Ep 10 repeat steps 2 and 3.
- S: all 10 play. Progress is stored on the guest session. Continue-watching shows the series.
- F1: playback token expired mid-episode. The client silently refreshes the token; no visible stall above 1 s.
- F2: the CDN rendition fails. The player switches rendition or CDN host, then shows retry. A `playback_error` event is recorded with its code.
- F3: an admin changed the free count from 10 to 8 while the guest was watching Ep 9. If the guest had progress > 0 on Ep 9, access continues (BR-106 grandfathering); Ep 10 is then locked.

**J-03 Guest tries to open Ep 11 (CJ-04)**
- Steps:
  1. Guest swipes or taps to Ep 11. Resolver returns `LOCKED` with `requires_account=true` and offers `[sign_up, premium_info]`.
  2. A locked screen shows the poster, a blurred frame, the price in coins (and an approximate real-money price in the EU, BR-412), "Create a free account to unlock" and a premium explanation. Ep 11 never plays: the server never issues a playback token.
  3. Guest taps sign up, which goes to J-04. After registration the app returns to Ep 11's locked screen with the user's options.
- S: account created; guest data merged after consent (J-04 step 6). The user sees the unlock options.
- F1: guest dismisses. They return to the feed without penalty. The locked card is not shown again for the same series within 24 h (BR-912).
- F2: guest tries to fetch the HLS URL directly. The CDN rejects it (signed URL required) and the API returns 403 `ENTITLEMENT_REQUIRED`.

**J-04 Registration and guest merge**
- Steps:
  1. User chooses a method: email + password (with email verification), Sign in with Apple (required on iOS when any social login exists, Apple 4.8 [S1]), or Google. Phone OTP is P2.
  2. Age gate: date of birth (or year + month), collected neutrally. Under `min_age` (default 13): registration is refused and the device is flagged for 24 h; no DOB is stored (BR-1401). Ages 13-17 get a minor profile (BR-1403). Where platform age signals are available (Apple Declared Age Range [S17], Google Play Age Signals [S18]), they take precedence over self-declaration (P1).
  3. Terms of Service and Privacy Policy are accepted (checkbox not pre-ticked). Acceptance records `{doc_type, version, locale, timestamp, platform, ip_hash}` (BR-1410).
  4. Marketing-notification consent is a separate opt-in (default off in the EEA, UK and CH).
  5. The account is created and a session is issued (access token 15 min plus rotating refresh token). The email-verification mail is sent. Unverified accounts can watch and unlock, but cannot redeem referral rewards (BR-470).
  6. Merge prompt: "Keep your watch progress, favorites and likes from this device?" with Yes (default focus) or No. Yes merges per BR-750. No keeps the guest data on the device for 30 days, then deletes it.
- S: account active; merge result shown ("Merged 12 episodes of progress").
- F1: email already registered. Offer login and password reset. Do not reveal whether the email exists beyond what is necessary (generic message plus email-based flow).
- F2: OAuth cancelled. Return to the method choice.
- F3: merge conflict (guest session already merged into another account). Skip the merge and inform the user (BR-753).

**J-05 Login on another device, history sync (CJ-09, CJ-10)**
- Steps:
  1. User logs in on device B. Device B's current guest session triggers the merge prompt (J-04 step 6).
  2. Client fetches `/me/continue-watching`, `/me/history`, `/me/unlocks`, `/me/entitlements` and the wallet balance (server-authoritative).
  3. Opening a series resumes at the server position for the latest episode (BR-762 conflict rule).
- S: within 5 s of login, device B shows the same continue-watching row, unlocks, premium status and coin balance as device A.
- F1: device limit exceeded (BR-1420). Show the device list and let the user sign out another device.
- F2: refresh-token reuse detected (token theft). End this session with all its tokens (AUTH-004), write a security event and send an email. The other devices stay signed in; the person can sign them out from there.

**J-06 Password recovery**
- Steps: request reset by email, then a one-time link (single use, TTL 30 min), then a new password (strength check, breached-password check optional P2), then all other sessions are revoked.
- S: user logged in with the new password.
- F1: link expired or used. Offer a new link. F2: more than 5 requests/hour per email or IP gives a rate-limited response.

**J-07 Unlock an episode with coins (CJ-05)**
- Pre: viewer is logged in; episode locked; coin unlock is enabled for the series.
- Steps:
  1. Locked screen shows `price=40 coins`, spendable balance, and buttons: Unlock (coins), Watch one ad (if offered, with duration and remaining unlocks of today), Get a plan.
  2. User taps Unlock. Client sends `POST /episodes/{id}/unlock {expected_price, idempotency_key}`.
  3. In one DB transaction the server: locks the wallet; re-runs the resolver; validates the price; debits bonus coins first, then purchased (BR-310); inserts `episode_unlock`; writes ledger rows; commits.
  4. Response: `{unlocked:true, balance_after, playback_token}`. Playback starts.
- S: exactly one debit and one unlock. Balance shown equals the server balance.
- F1: insufficient coins, so 402 `INSUFFICIENT_COINS`. Open the coin store sheet with the smallest pack that covers the shortfall highlighted.
- F2: price changed, so 409 `PRICE_CHANGED`. Show the new price; no debit.
- F3: double tap or concurrent request on two devices. One debit only; the second request returns `ALREADY_ENTITLED` (BR-357).
- F4: network drops after the server committed. The client retries with the same idempotency key and receives the original result (BR-354).
- F5: the user already has access through a plan, a promo or a rewarded unlock that still runs. No debit; `ALREADY_ENTITLED` (BR-205).

**J-08 Buy coins**
- iOS: StoreKit purchase of a consumable product. The client sends the signed transaction to the backend, the backend verifies it with Apple, credits the PURCHASED bucket (BR-401), and the client finishes the transaction.
- Android: Play Billing purchase. Backend verifies the purchase token, credits coins, then consumes the purchase. It must be acknowledged/consumed within 3 days or Google auto-refunds [S4]. Pending purchases are not credited until they reach PURCHASED [S4].
- Web (P1): the API lists the payment options for the country, for Kyrgyzstan a local gateway with Visa, Mastercard and Elcard. The buyer pays on the page of the gateway, 3-D Secure included. Back on our page the client asks for the state until it is final. Coins are credited only when the gateway confirms the payment to our server and amount, currency and order match (BR-416). The EU withdrawal-right waiver checkbox is required before delivery (BR-723, [S22]).
- S: coins visible within 5 s of store confirmation. Ledger row `PURCHASE_CREDIT` with `verification_state=verified`.
- F1: store verification fails. No credit; the client is told "Purchase could not be verified - contact support" with a reference ID; finance alert if repeated.
- F2: app killed after payment, before backend credit. Store re-delivery or RTDN/notification, then the backend credits idempotently by store transaction ID (BR-403).
- F3: a sandbox purchase in production goes to the TEST bucket only (BR-801).
- F4: the gateway sends no callback, or the buyer closes the page. A job asks the gateway until the order expires. The buyer sees "We are checking your payment", never a guess.
- F5: the card is refused or 3-D Secure fails. Nothing is credited; the buyer can choose another method.

**J-09 Open an episode or a film with one rewarded ad (CJ-06, CJ-07, CJ-22)**
- Pre: viewer is logged in; the title is locked and offers ad unlock; fewer than 15 unlocks used today.
- Steps:
  1. The locked screen says what the ad opens, for how long, and how many unlocks are left: "Watch one ad to open episode 12 for 72 hours. 9 of 15 left today."
  2. User taps it. Client calls `POST /ads/rewarded/sessions`. The server checks access, rules, limits and provider, and returns the session with its signed values.
  3. The client shows the ad and reports what it saw (`SHOWN`, `EARNED`, `DISMISSED` ...). This never opens anything.
  4. The ad network calls our server. The server checks the signature [S7], the session and that the event is new, then takes one unlock of the day and opens the content in one transaction (BR-214, BR-216).
  5. The client polls `getAdSession` (or gets a push), sees UNLOCKED, and plays. The counter shows 8 left.
- S: one verified ad, one opened episode, film, season or bundle, one used unlock. The same on web, Android and iOS.
- F1: ad closed early. Nothing opened, nothing counted: "Watch the whole ad to open the episode".
- F2: no ad available. "No ads available right now". Nothing counted.
- F3: proof delayed. "Confirming your ad..." and the content opens when the proof arrives (up to 60 min). Without proof the attempt ends and counts nothing.
- F4: 15 used. The option is disabled with the message and the reset time of BR-216. Coins and plans stay available.
- F5: the content is already open (an unlock that still runs, coins, plan). No ad starts.
- F6: 16 devices at once, a second session, another IP, a reinstall: still 15 (proof in `docs/AUDIT.md`).
- Web: the option appears only when a web ad network with a signed callback is connected. Until then the web offers coins and plans.
- Ads for coins exist in the code but are off. When the owner switches them on, each one uses one of the 15 (BR-517).

**J-10 Daily bonus and tasks**
- Steps:
  1. The Rewards screen shows the 7-day check-in strip, today's claimable amount, the task list with progress, and reward expiry dates.
  2. User taps Claim. The server computes `reward_day` in the user's `reward_timezone` (BR-452), checks that no claim exists for that day, credits the BONUS bucket, and advances the streak.
  3. Tasks progress from server-observed events only (for example "watch 3 episodes to 80% or more"). The user taps Claim on completed tasks.
- S: one claim per reward-day; task rewards once per period.
- F1: already claimed. The button is disabled. F2: timezone changed more than once in 30 days; the change is rejected (BR-453). F3: daily earned cap reached; the claim is blocked with an explanation (BR-460).

**J-11 Referral (P2)**
- Referrer shares a link or code. The referee installs, registers, verifies email or phone, and watches 3 episodes to 80% or more within 14 days. Both are credited (BR-470..BR-479). Fraud checks may hold the reward for review.

**J-12 Buy premium (CJ-08)**
- Steps:
  1. The paywall compares Free, Basic, Standard and Premium (and own plans of the owner) by titles, ads, quality, streams and early access, with price, period, renewal terms and trial terms, as Apple 3.1.2(c) requires [S1]. It also shows "Restore purchases" and links to Terms and Privacy.
  2. Purchase uses the platform's billing (Apple IAP on iOS, Google Play Billing on Android [S1][S5], a payment provider of the country on the web). Where a bank gateway charges the saved card, the buyer accepts the renewal terms first (BR-626).
  3. The backend verifies the purchase and creates or updates the `entitlement` (state `active`) with a copy of the plan's benefits. Ads, quality, streams and titles follow the plan.
- S: within 5 s, the locked premium episode plays and ads disappear.
- F1: purchase pending (Google). Entitlement stays `pending` with no access (BR-602).
- F2: the user already has an active premium from another platform. Warn about double billing before purchase (BR-611).
- F3: store error or cancellation. No state change.

**J-13 Premium renewal failure**
- Steps: renewal fails, then the provider notification arrives, then the state becomes `grace` (access kept) or `on_hold` (no access), depending on the provider (BUSINESS_RULES.md section 7.2 mapping). An in-app banner says "Update payment method" with a deep link to store subscription management. Recovery returns the state to `active`. If not recovered, the state becomes `expired`.
- S: access matches the state at all times. No access lost during grace.

**J-14 Cancel, refund, chargeback**
- Cancel: auto-renew off. The state stays `active` until period end, then becomes `expired` [S3].
- Refund or chargeback: see BR-700..BR-725. Coins are clawed back; entitlement becomes `refunded` or `revoked` immediately.

**J-15 Switch audio language and subtitles (CJ-11, CJ-12)**
- Steps:
  1. In the player the user opens the language sheet. It lists available audio tracks (published language versions only, BR-1101) and subtitle tracks, labelled in their own language ("Deutsch", "العربية").
  2. The user selects audio DE. The player switches track without restarting the episode (target under 1 s gap, NFR-PERF-12) and saves the preference.
  3. The user selects subtitles AR. Subtitles render right-to-left with correct bidi shaping.
- S: preference persists for later episodes and across devices (account setting). Missing tracks fall back along the user's language fallback list.
- F1: the chosen audio is not available for the next episode. Fall back to the original audio and show a toast "German audio not available for this episode".

**J-16 Search and explore**
- Search by title, genre, tag, character name or actor name (AI cast names), with typo tolerance and results in the user's language. Genre pages; trending (7-day views); new releases.
- F1: no results. Show suggestions and popular series. F2: search service down. Fall back to DB prefix search on titles.

**J-17 Engage: like, favorite, follow, share, report**
- Like or favorite is optimistic in the UI and confirmed by the server; the server is idempotent. Follow (account only) enables new-episode notifications if the user opted in.
- Share: a deep link (universal or app link) to the series or episode, with an attribution parameter. Only metadata is shared, never a playback URL.
- Report: category plus optional text, which goes to the moderation queue (J-44). The user gets an acknowledgement and, where required, the decision (BR-1310).

**J-18 Continue watching**
- A row on Home lists series with an unfinished episode or a next episode available, ordered by last-watched time. Tapping it resumes at the saved position, or starts the next episode at 0 if the previous one is complete.

**J-19 Notification preferences**
- Settings has toggles per category (new episodes of followed series, rewards reminders, coin expiry reminders, promotions, account/security, which is mandatory). Quiet hours. Delivered under BR-1501..BR-1506.

**J-20 Account deletion and data export**
- Deletion:
  1. Settings, then Delete account.
  2. The screen explains the consequences: unspent purchased coins are forfeited, store subscriptions must be cancelled in the store, and there is a 30-day restore window.
  3. Re-authenticate.
  4. Confirm.
  5. Account is soft-deleted; sessions revoked.
  6. Hard deletion after 30 days (BR-1430).
  7. A web deletion page exists for users without the app [S6].
- Export (P1): request, then an async job builds a ZIP (JSON + CSV of profile, history, unlocks, ledger, subscriptions, consents) within 30 days. The download link is emailed (TTL 7 days).
- F1: active store subscription. Warn and deep-link to store management; deletion is not blocked.

**J-21 Locked premium-only or early-release episode**
- Resolver returns `LOCKED_PREMIUM`. The screen offers premium only. Coins are not offered (BR-110, BR-111). After premium purchase it plays.

### 3.2 System B - Creator Studio journeys

**J-30 Create series (wizard) and develop the story**
- Steps:
  1. Producer opens New Series: working title, genre(s), target audience and rating, original language, planned episode count and length (default 60-120 s per episode), visual style, project budget (USD).
  2. Claude story development (AI task `script.concept`): 3 concept options (logline, synopsis, arcs, cliffhanger plan).
  3. Producer picks or edits one. The system creates a Story Bible v1 (synopsis, characters, locations, timeline, style, continuity rules).
  4. Claude produces the episode outline (`script.outline`) for N episodes.
- S: project in state `DEVELOPMENT` with Story Bible v1 and outline stored and versioned. Costs are recorded per AI call.
- F1: the AI provider fails. Retry per BR-1220, then show the error with a manual retry. The project stays editable.
- F2: budget exceeded. Job blocked (BR-1205); request approval.
- F3: an originality check flags similarity to protected works (named franchises or characters in the output). The output is flagged and regeneration is suggested (BR-1330).

**J-31 Claude generates the screenplay, then script approval (CJ-14)**
- Steps:
  1. For episode N, the system retrieves a structured context: the Story Bible summary, character sheets for characters in this episode, the previous 2 episode summaries, unresolved plot points, continuity rules (brief section 12.2: concise summary, not the full history).
  2. Claude generates the screenplay: scenes, dialogue, camera directions, cliffhanger.
  3. Automatic checks: runtime estimate within ±20% of target; characters exist in the Bible; no banned content; dialogue languages tagged.
  4. Producer edits in the Story editor and submits to gate G1.
  5. Approver approves. The script version is locked, and the Bible is updated with the episode summary and new facts.
- S: approved script vN with a content hash. Downstream stages are unlocked.
- F1: continuity violation detected (for example a dead character speaks). Flag shown and the user must resolve it or override with a reason.

**J-32 AI creates a character, then character approval (CJ-15)**
- Steps:
  1. Create a character: name, description, personality, clothing presets, voice profile.
  2. Image model generates reference sheets (front, 3/4, profile, expressions).
  3. Producer selects references.
  4. Voice casting: pick a licensed library voice, or a cloned voice only with a consent record ID (BR-1335).
  5. Gate G2 approval. The character gets a unique ID and is locked as a reference set.
- S: the character is usable in scenes. The UI states that identity consistency is best-effort (brief section 12.4).
- F1: likeness similarity to a real public figure above threshold (if a detector is available, P2), or the prompt names a real person. Block it (BR-1331).

**J-33 Scene production (CJ-16)**
- Steps:
  1. Scene breakdown from the approved script into scene records (fields per brief section 12.5).
  2. Storyboard frames (image model).
  3. Shot prompts generated, then editable.
  4. Model selection by the routing engine (or manual override).
  5. Cost estimate shown.
  6. Producer confirms. The budget is reserved (BR-1203).
  7. The video job runs async; the UI shows status.
  8. Output is stored as a versioned scene asset.
  9. Producer approves the scene (G4) or regenerates only that scene.
- S: all scenes approved, so the episode can go to voice and assembly.
- F1: provider rejects the prompt for its content policy. Not retried (BR-1222); the user edits the prompt.

**J-34 Generation fails and is retried (CJ-17)**
- Steps:
  1. Transient error (timeout, 429, 5xx).
  2. Automatic retry with backoff (attempt 2 of 2 for video).
  3. If it still fails and fallback is enabled with cost ≤ 1.5× the estimate, run one attempt on the fallback model.
  4. If that also fails, the state becomes `FAILED_NEEDS_REVIEW` and the producer is notified.
  5. A manual retry after review counts against the budget.
- S: no infinite loops. The cost of every attempt is recorded. There is never a duplicate charge from blind resubmission (BR-1226).

**J-35 Voice generation and audio mixing (CJ-19)**
- TTS per dialogue line with the character's voice profile and an emotion tag. Lines are aligned to scene timings. Music, SFX and ambience come from a licensed library. The mix is normalized to the loudness target (BR-1014). Audio stems are stored as independent tracks (brief section 13.2).
- F1: a line's TTS duration exceeds its slot by more than 15%. Auto-retime (speech rate within limits) or flag for edit.

**J-36 Generate a language version (CJ-18)**
- Steps:
  1. Producer selects target languages.
  2. Pipeline: extract dialogue, speaker IDs, translate with cultural adaptation, glossary/character-name lock, TTS per character voice in the target language, timing sync, subtitles, mix, automated QC (BR-1106).
  3. Language version state becomes `IN_REVIEW`.
- S: QC report attached. The version waits for human review (BR-1102).
- F1: QC fails (missing line, speaker mismatch, clipping, subtitle drift). The language version shows a failure list with jump-to-timestamp.

**J-37 Lip sync (when supported)**
- Optional per language version. Only models that declare the `lip_sync` capability are offered. Applied per scene. On failure the dubbed version without lip sync can still be approved, flagged "no lip sync".

**J-38 Assembly, QC, submit**
- FFmpeg assembly: scenes, intro/outro, audio mix, subtitle tracks, then ABR renditions (HLS), thumbnails, preview clip. Automated QC checks: duration, black or frozen frames, missing scenes, audio sync, clipping, 9:16 aspect, subtitle timing (brief section 14). Then the rights checklist (G6). Then submit for publication.

### 3.3 System C - Super Admin journeys

**J-40 Admin uploads an episode or a batch (CJ-13)**
- Steps:
  1. Admin goes to Series and creates or selects a series (title, description, genres, rating, original language, posters, trailer).
  2. Upload episode files (resumable, chunked; MP4 or MOV; validated for 9:16, duration and codec).
  3. Bulk upload: zip or multi-select with a CSV manifest (episode number, title, language, subtitles).
  4. The system transcodes to HLS ladder renditions, thumbnails and preview.
  5. Admin sets access: free count, per-episode override, coin price.
  6. Admin attaches the rights record (source, license, territories).
  7. The episode is saved as `DRAFT` or `READY_FOR_REVIEW`.
- S: episode playable in the admin preview player.
- F1: invalid aspect or corrupt file. Rejected with a reason. F2: transcode failure. Retry 2 times, then flag.

**J-41 Admin approves publication; viewer watches (CJ-20, CJ-21)**
- Steps:
  1. The review screen shows the player, QC report, rights checklist, cost summary, and language versions with their states.
  2. Approve now or schedule `publish_at` (UTC instant, shown in the admin's timezone).
  3. At `publish_at` the scheduler sets state `PUBLISHED`, invalidates the catalog cache, adds the episode to recommendation candidates, and notifies followers if they opted in.
  4. The viewer's resolver now allows access per BR-201.
- S: within 60 s of `publish_at` the episode appears in the feed or series page and plays.
- F1: gate incomplete (missing rights or failed QC). The publish button is disabled with a reason list (BR-1001).

**J-42 Configure monetization of a series**
- Set `free_episode_count`, per-episode overrides, `coin_price`, `coin_unlock_enabled`, `ad_unlock_enabled`, `ad_unlock_scope` (episode or season; a film is always whole), `premium_eligible`, `access_tier`, early-release window. Owner only.
- Changes are versioned and audited, and take effect immediately for new resolutions. Grandfathering applies per BR-106.

**J-43 Configure an AI provider and model**
- Steps:
  1. Add provider (type, base URL).
  2. Add API key (write-only, encrypted; only the last 4 characters are shown).
  3. Test connectivity: a cheap health call, not a paid generation.
  4. Add model with capabilities, pricing, limits and regions (brief section 11.5).
  5. Enable it; set as default or fallback for a task type.
  6. Set quality, economy or speed priority.
- S: the routing engine uses the new config on the next job. No code change.
- F1: invalid key. Test fails and the model cannot be enabled.

**J-44 Moderation**
- Report, then the queue (priority by category, BR-1310), then the moderator reviews evidence, then an action (none, age-restrict, geo-restrict, unpublish, remove, warn, suspend). The affected party gets a statement of reasons. They may appeal within 6 months, and a different moderator reviews the appeal (BR-1312).

**J-45 Copyright notice (DMCA, EU notice)**
- Notice received through the web form or the designated agent email. Completeness check of the 512(c)(3) elements [S14]. If complete: disable access expeditiously and notify the uploader. Counter-notice: forward it to the claimant; restore after 10-14 business days unless a court action is notified [S14]. Repeat-infringer policy (BR-1322).

**J-46 User management**
- Search by email, user ID or store transaction ID, then the profile view (masked PII). Actions: suspend (reason, duration), restore, view wallet ledger, view subscriptions, grant compensation (four-eyes above limit). All actions are audited.

**J-47 Finance manager: settle the month**
- Steps:
  1. Import the payout report of each provider (file or API) and the bank statement (CSV with a saved column mapping).
  2. The system matches lines to payments, refunds, payouts and expenses, and lists the rest: missing payment, other amount or fee, unknown line, payout overdue.
  3. The manager explains or corrects each item. Corrections of money go to the owner for approval.
  4. Record expenses with a document. Export the operational lists as CSV or XLSX.
- S: every payment is settled, waiting within the agreed days, or in the list of differences with a reason.
- F1: the same file twice. Refused. F2: a file that does not add up. Nothing is imported; the row is named.

**J-49 Owner: money and limits**
- Steps:
  1. Sign in again (30 min). The overview shows, side by side and never added: confirmed net revenue, money the banks still owe, estimated ad earnings not yet confirmed, refunds and chargebacks, expenses, cash on the account from the bank statement.
  2. Open a title: valid views by access method (free, ad, coins, plan, granted), where viewers stop, ad and coin unlocks, revenue, suspicious views.
  3. Change the daily limit of rewarded unlocks, its duration, reset time zone or a rule for one country. The change asks for a reason and a fresh re-authentication, and shows old and new value.
  4. Connect a payment or ad provider: keys (write-only), test connection, countries, platforms, order. Without keys it says "Awaiting configuration".
  5. Schedule a report to a staff member who holds its permission. Export as PDF, XLSX or CSV.
- S: each figure says if it is confirmed or estimated, from which source and at what time.
- F1: no settlement or bank data yet. The field says "not connected", never 0.

**J-48 Unpublish or remove content**
- Unpublish: playback is blocked for viewers within 60 s (cache purge and token refusal). Unlocks are retained. Remove permanently (legal): unlocks funded by coins within the configured window are refunded per BR-260.

### 3.4 System D - AI engine journeys

**J-50 Job lifecycle**
- Steps:
  1. A caller (Studio) submits `{task_type, inputs, quality_pref, project_id, idempotency_key}`.
  2. Router filters models by capability, region, language and enabled flag, then scores them (quality, cost, latency, availability) by the admin priority.
  3. Cost estimate, then budget reservation.
  4. Enqueue (pg-boss, priority).
  5. Worker submits to the provider adapter.
  6. Poll or webhook.
  7. Store outputs in object storage with checksum.
  8. Record actual cost, latency and quality metadata.
  9. Release or settle the reservation.
  10. Emit events.
- S: the job is `SUCCEEDED` with its assets and cost line.
- F: see J-34. An unknown provider state is reconciled; there is no blind resubmission.

**J-51 Provider outage**
- Error rate above the threshold opens the circuit breaker (BR-1230). The router skips that provider. Queued jobs are re-routed to fallback only if their policy allows. The admin is alerted. A half-open probe after the cool-down.

### 3.5 Critical journey traceability (brief section 19)

| CJ | Brief scenario | Journey | Key rules | Priority |
|---|---|---|---|---|
| CJ-01 | Guest opens DASTOVIA | J-01 | BR-750, NFR-PERF-01 | P0 |
| CJ-02 | Guest watches episode 1 | J-02 | BR-101, BR-201 | P0 |
| CJ-03 | Guest watches episode 10 | J-02 | BR-101 | P0 |
| CJ-04 | Guest tries to open episode 11 | J-03 | BR-102, BR-203 | P0 |
| CJ-05 | Episode unlocked using coins | J-07 | BR-205, BR-310, BR-350..359 | P0 |
| CJ-06 | One verified rewarded ad opens one episode or film | J-09 | BR-214..219, BR-501..509 | P0 (mobile), P1 (web, when a provider allows it) |
| CJ-07 | It counts exactly once, and never more than 15 a day | J-09 | BR-216, BR-505, BR-506 | P0 |
| CJ-08 | User buys a plan | J-12 | BR-600..626 | P0 |
| CJ-09 | Login on another device | J-05 | BR-1420 | P0 |
| CJ-10 | Watch history synchronizes | J-05 | BR-761, BR-762 | P0 |
| CJ-11 | Switch audio language | J-15 | BR-1101 | P1 |
| CJ-12 | Select subtitles | J-15 | NFR-A11Y-03 | P0 |
| CJ-13 | Admin uploads an episode | J-40 | BR-1001 | P1 |
| CJ-14 | Claude generates a screenplay | J-31 | BR-1002 | P1 |
| CJ-15 | AI creates a character | J-32 | BR-1335 | P1 |
| CJ-16 | AI generates a scene | J-33 | BR-1201..1206 | P1 |
| CJ-17 | Generation fails and is retried | J-34 | BR-1220..1230 | P1 |
| CJ-18 | Language version generated | J-36 | BR-1100..1110 | P1 |
| CJ-19 | Audio is synchronized | J-35, J-36 | BR-1106, BR-1014 | P1 |
| CJ-20 | Admin approves publication | J-41 | BR-1001, BR-1008 | P1 |
| CJ-21 | Viewer watches the published episode | J-41 | BR-201 | P0 |
| CJ-22 | Viewer opens and watches a film | J-09 | BR-113, BR-214 | P0 |
| CJ-23 | Buyer pays with a Kyrgyz card on the web | J-08 | BR-416, BR-417 | P1, waits for a contract |
| CJ-24 | Owner sees confirmed and estimated money apart | J-49 | BR-890..893 | P1 |

---

## 4. Functional requirements - System A (Viewer Platform)

Each row: ID | Priority | Requirement. Acceptance criteria are inline after the colon. A requirement is met only when its acceptance criterion is covered by an automated test.

### 4.1 AUTH - Identity and sessions
| ID | Pri | Requirement |
|---|---|---|
| AUTH-001 | P0 | Email + password registration with email verification: verification link single-use, TTL 24 h; unverified accounts flagged. |
| AUTH-002 | P0 | Login with rate limiting: 5 failures per 15 min per account+IP triggers a progressive delay. Messages are generic. |
| AUTH-003 | P0 | Sign in with Apple on iOS, and also on web/Android if any social login is offered (Apple 4.8 [S1]). Google sign-in on all platforms. |
| AUTH-004 | P0 | Session model: access token 15 min plus refresh token rotation with reuse detection (reuse revokes the token family). Web uses httpOnly Secure SameSite cookies plus CSRF token. Mobile stores tokens in Keychain/Keystore. |
| AUTH-005 | P0 | Password reset (J-06); all other sessions revoked on reset. |
| AUTH-006 | P0 | Logout from the current device; "log out all devices" in settings. |
| AUTH-007 | P1 | Device/session list showing device name, platform, last active; revoke individual sessions. |
| AUTH-008 | P0 | Server-side account states: `active`, `suspended`, `pending_deletion`, `deleted`. A suspended account can log in only to see the suspension notice, appeal and export data. |
| AUTH-009 | P2 | Phone OTP login; passkeys. |
| AUTH-010 | P0 | MFA (TOTP) mandatory for staff roles (ROLE-003); optional for viewers is P2. |

### 4.2 GUEST - Guest sessions (brief section 9.3)
| ID | Pri | Requirement |
|---|---|---|
| GUEST-001 | P0 | Guest can browse, search, watch free episodes, explore series and watch trailers without registration. |
| GUEST-002 | P0 | Server-side guest session (opaque ID plus device binding). Stores progress, history, likes, favorites and language prefs. TTL 90 days sliding (BR-751). |
| GUEST-003 | P0 | Merge offered on registration and login; nothing is silently lost (BR-750..756). |
| GUEST-004 | P0 | Guests cannot buy, earn or spend coins, buy premium, or claim rewards (BR-757). They are prompted to register on locked content. |
| GUEST-005 | P1 | Guest data deletable from settings ("Clear data on this device"). |
| GUEST-006 | P2 | Feature flag `guest.wallet_enabled` (default false): guest IAP wallet bound to the guest session, merged on registration. Kept only as a fallback if App Review objects to requiring an account for purchases (see MR-20). |
| GUEST-007 | P2 | Owner switch `guest.rewarded_unlocks_enabled` (default false, D-035): a guest opens a locked episode or film with one verified rewarded ad, limits per guest session and per device; the account keeps live guest unlocks after the merge. Founder decision needed before production. |

### 4.3 FEED - Vertical feed (brief section 9.1)
| ID | Pri | Requirement |
|---|---|---|
| FEED-001 | P0 | Full-screen 9:16 vertical feed with swipe up/down navigation. Single-pointer alternatives: on-screen next/previous buttons, keyboard arrows on web, screen-reader actions (WCAG 2.5.1 [S13]). |
| FEED-002 | P0 | Autoplay of the item at 50% or more visibility. Exactly one player plays audio or video at any time. Off-screen players are paused and released beyond the window [-1, +1] (max 3 decoder instances). |
| FEED-003 | P0 | Preloading of the next item under the data budget (NFR-PERF-07). No preload when Data Saver is on or on metered web connections (Network Information API where available). |
| FEED-004 | P0 | Adaptive bitrate HLS. Start on a conservative rung; caps per network mode (NFR-PERF-08). |
| FEED-005 | P0 | Poster/thumbnail shown instantly while video loads (blurhash or low-res placeholder). |
| FEED-006 | P0 | Overlay: series title, episode number, like, favorite, share, follow, report, episodes sheet, "Next episode" button, sound toggle. |
| FEED-007 | P1 | Feed modes: For You (ranked, BR-900), Following, Trending. Continue-watching cards are injected per BR-905. |
| FEED-008 | P0 | Locked items in the feed show a locked card (never a playable stream); limited per BR-912. |
| FEED-009 | P1 | "Not interested" and "Hide series" actions take effect on the next page fetch (BR-910). |
| FEED-010 | P0 | Feed pagination via cursor, page size 10. Graceful empty and error states. |
| FEED-011 | P1 | Interstitial ads only between episodes, never mid-episode, never for premium users (BR-530..533). |

### 4.4 PLAY - Player (brief section 9.1)
| ID | Pri | Requirement |
|---|---|---|
| PLAY-001 | P0 | Playback only with a server-issued signed token after an entitlement check. Token TTL 10 min, refreshed silently, bound to user/guest + episode. |
| PLAY-002 | P0 | Controls: play/pause, seek with thumbnail scrubbing (P1), mute/volume, playback speed (P2), subtitles, audio track, quality (auto default), full-screen on web. |
| PLAY-003 | P0 | Progress reporting every 10 s and on pause, background, swipe away or close. Resume position per episode (BR-761). |
| PLAY-004 | P0 | Auto-advance to the next episode with a 3 s countdown and cancel. If the next episode is locked, show the locked screen instead. |
| PLAY-005 | P0 | Subtitles: WebVTT, selectable, styled per accessibility settings (size, background). RTL rendering for Arabic. |
| PLAY-006 | P1 | Multiple audio tracks (separate HLS audio renditions per language) with seamless switch. |
| PLAY-007 | P0 | Errors classified (network, DRM/token, decode, not found) with user-readable messages and retry. All errors are logged as events. |
| PLAY-008 | P1 | Max quality per tier: non-premium up to 720p, premium up to 1080p "where available" (brief section 10.3); configurable. |
| PLAY-009 | P0 | iOS/Android lifecycle: pause on background, audio focus handling, resume position on foreground. No background playback (P2 decision). |
| PLAY-010 | P1 | Concurrent stream limit per account (BR-1421). |
| PLAY-011 | P3 | Offline downloads with DRM. |

### 4.5 SER - Catalog, series and episodes
| ID | Pri | Requirement |
|---|---|---|
| SER-001 | P0 | Series page: poster, trailer, synopsis (localized), genres, rating badge, language availability, episode grid with lock state per user. |
| SER-002 | P0 | Episode list shows each episode's state: free / unlocked / premium / locked with price / early access with release date. |
| SER-003 | P1 | Home: continue watching, trending, new, by genre, editor picks (admin-curated rows). |
| SER-004 | P1 | Explore by genre/category (admin-managed categories). |
| SER-005 | P0 | Content outside the user's allowed rating, or geo-restricted, is not listed (BR-1402, BR-1340). |
| SER-006 | P1 | Web series and episode pages are server-rendered with SEO metadata, Open Graph and hreflang (MR-39). |
| SER-007 | P0 | Films beside series: own rail and filter, film page without episode grid, one play button, same player and languages (BR-113). |

### 4.6 SRCH - Search
| ID | Pri | Requirement |
|---|---|---|
| SRCH-001 | P0 | Search series by title (all localized titles) with prefix + fuzzy match. Results respect rating and geo filters. |
| SRCH-002 | P1 | Filters: genre, language (audio/subtitle), status (completed/ongoing). |
| SRCH-003 | P1 | Recent searches (local, clearable) and trending searches. |
| SRCH-004 | P2 | Search by character or actor and by tags; semantic search. |

### 4.7 ACC - Episode access control (brief section 10)
| ID | Pri | Requirement |
|---|---|---|
| ACC-001 | P0 | Single server-side access resolver used by every client and the playback token issuer (BR-201). No client-side access decisions. |
| ACC-002 | P0 | Default: the first episodes are free, at most 10 and at most 60 % of the season, the rest is locked; configurable per series and per episode (BR-100..112). |
| ACC-003 | P0 | Unlock methods: coins, one verified rewarded ad, plans, promotional access, admin grant, with the precedence in BR-202. The viewer sees cost and conditions of each before choosing. |
| ACC-004 | P0 | An unlock by coins, promotion or staff is permanent per user and episode, across languages and devices (BR-250). An unlock by an ad lasts as long as the rule says, 72 h by default, and the end is shown (BR-218). |
| ACC-005 | P0 | Concurrency-safe unlock (unique user+episode; one debit) (BR-357). |
| ACC-006 | P1 | Auto-unlock next episode with coins (opt-in, default off) (BR-215). |
| ACC-007 | P2 | Bulk unlock (next N episodes or whole series) with a configurable discount. |
| ACC-008 | P0 | One verified rewarded ad opens one episode, film, season or bundle, at most 15 per account and day by default, counted on the server over all devices and platforms (BR-214..219). |
| ACC-009 | P0 | Content that is open is never offered for an ad or coins again (BR-205, BR-219). |

### 4.8 WAL - Coin wallet (brief section 10.1)
| ID | Pri | Requirement |
|---|---|---|
| WAL-001 | P0 | Wallet screen: spendable balance, split purchased vs bonus, next bonus expiry (amount + date), coin debt if any. |
| WAL-002 | P0 | Transaction history: paginated ledger view (type, amount, balance after, date, source description). Bonus lots show their expiry. |
| WAL-003 | P0 | All balance changes are server-side, transactional and idempotent (BR-350..359). The client only displays server balances. |
| WAL-004 | P0 | Coin store per platform: IAP on iOS, Play Billing on Android, PSP on web (P1). Product catalog served by the backend per platform/region. |
| WAL-005 | P1 | Approximate real-money equivalent of coin prices for EU users (BR-412). |
| WAL-006 | P1 | Expiry reminder 72 h before bonus coins expire (if notifications are allowed). |

### 4.9 RWD - Rewards: daily bonus, tasks, referrals
| ID | Pri | Requirement |
|---|---|---|
| RWD-001 | P1 | Daily check-in with 7-day streak schedule (BR-450..458). |
| RWD-002 | P1 | Task catalog (once, daily, weekly) with server-verified completion and explicit claim (BR-460..465). |
| RWD-003 | P2 | Referral program with qualification, caps and fraud hold (BR-470..479). |
| RWD-004 | P1 | Rewards screen with progress, claimable state and expiries. |
| RWD-005 | P0 | No rewards for rating/reviewing the app or installing other apps (Apple 3.2.2(x) [S1]). |

### 4.10 ADS - Advertising (brief section 10.2)
| ID | Pri | Requirement |
|---|---|---|
| ADS-001 | P0 | Rewarded video on Android/iOS via Google AdMob with SSV (P0); other networks or mediation only with a server-side proof and a dated policy check (BR-520). |
| ADS-002 | P1 | Web rewarded ads through a provider with a signed callback. Off until one is connected; each platform has its own provider list. |
| ADS-003 | P0 | Rewarded ads are voluntary and opt-in; the reward is disclosed before the ad; skipping has no penalty [S8]. |
| ADS-004 | P0 | Event tracking: `ad_requested`, `ad_impression`, `ad_start`, `ad_complete`, `reward_verified`, `reward_credited` with provider, amount and timestamps (brief section 10.2). |
| ADS-005 | P0 | Limits: 15 unlocks per account and day, plus optional weekly, per-title, cooldown, country and eligibility rules (BR-216, BR-217). Caps of BR-510..516 for coin ads and per device. |
| ADS-006 | P1 | Interstitial / native / banner placements only at allowed slots (BR-530..535) and only on plans with ads. None during playback. |
| ADS-007 | P0 | CMP consent before personalized ads in EEA/UK/CH [S10]. Non-personalized ads if consent is denied. No personalized ads to minors (BR-1404). |
| ADS-008 | P1 | Ad kill switch per platform/region/placement, and one for rewarded unlocks. |
| ADS-009 | P0 | No text or design asks to click an ad or to support the app with ads. |

### 4.11 PREM - Premium and billing (brief section 10.3)
| ID | Pri | Requirement |
|---|---|---|
| PREM-001 | P0 | Plans Free, Basic, Standard, Premium and own plans; weekly, monthly, annual or custom period (BR-600). Plan catalog per platform, managed by the owner. |
| PREM-002 | P0 | Per plan: included titles (free only, selected, standard, all), ad experience, maximum quality, simultaneous streams, devices, early releases, downloads (right only until the feature exists), trial, grace days, bonus coins, own benefit texts (BR-601). |
| PREM-003 | P0 | Provider-independent entitlement engine with states active, grace, on_hold, paused, expired, revoked, refunded, pending (BR-610..625). |
| PREM-004 | P0 | Verified server notifications: Apple App Store Server Notifications v2 [S2], Google RTDN + `purchases.subscriptionsv2.get` as source of truth [S3], PSP webhooks (signed). |
| PREM-005 | P0 | Restore purchases (iOS/Android), plus "Manage subscription" deep link to the store. |
| PREM-006 | P0 | Paywall discloses price, period, auto-renewal, trial terms and cancellation path before purchase (Apple 3.1.2(c) [S1]). |
| PREM-007 | P0 | Native billing used in apps for digital goods (Apple 3.1.1 [S1], Google Payments policy [S5]). No in-app links to web checkout on non-US iOS storefronts (Apple 3.1.1(a)/3.1.3 [S1]). US-storefront external links are P2 and need founder decision. |
| PREM-008 | P1 | Web subscriptions via the payment provider with grace and retries (BR-623), or on a bank gateway by charging a saved card with explicit consent (BR-626). |
| PREM-009 | P1 | Cross-platform entitlement: a plan bought on any platform works on all platforms. Allowed by Apple only if the same items are also available as IAP in the app (3.1.3(b) [S1]). |
| PREM-010 | P1 | Payment providers are interchangeable: hosted checkout of Kyrgyz banks (Visa, Mastercard, Elcard, QR, 3-D Secure), Stripe and the stores behind one interface, chosen by country, platform and product (BR-417). |
| PREM-011 | P1 | Refunds in full or in part where the provider supports them; otherwise a tracked manual request to the bank. |

### 4.12 LANG - Language and localization (viewer side)
| ID | Pri | Requirement |
|---|---|---|
| LANG-001 | P0 | UI available in the 16 initial locales (section 6.4). UI language is independent of content audio/subtitle language. |
| LANG-002 | P0 | RTL layout for Arabic (mirroring, bidi isolation) (NFR-I18N-03). |
| LANG-003 | P1 | Content language preference list (ordered) drives audio/subtitle default and feed language matching (BR-903). |
| LANG-004 | P1 | Language-availability badges on series pages: audio languages and subtitle languages. |
| LANG-005 | P1 | AI-translated or AI-dubbed versions are labelled as such (BR-1107, MR-24). |

### 4.13 SOC - Engagement
| ID | Pri | Requirement |
|---|---|---|
| SOC-001 | P0 | Like and favorite (idempotent toggles). Counts eventually consistent (≤ 60 s). |
| SOC-002 | P1 | Follow series; new-episode notifications for followers who opted in. |
| SOC-003 | P1 | Share via native share sheet with deep links (universal links / Android App Links) and web fallback. |
| SOC-004 | P0 | Report content (categories per BR-1310), rate-limited 10/day per actor. |
| SOC-005 | P3 | Comments, profiles, community. Requires UGC controls: filter, report, block, published contact (Apple 1.2 [S1]). |

### 4.14 PROF - Profile and settings
| ID | Pri | Requirement |
|---|---|---|
| PROF-001 | P0 | Profile: display name, avatar (from preset set in P0; upload is P2 with moderation), email, linked logins. |
| PROF-002 | P0 | Settings: UI language, content languages, subtitles default, autoplay, data saver, notification preferences, privacy/consent, delete account. |
| PROF-003 | P0 | Watch history (clearable per item / all) and favorites lists. |
| PROF-004 | P1 | Data export request (J-20). |
| PROF-005 | P1 | Support/help center and contact form with ticket reference; payment issue category with store transaction ID field. |
| PROF-006 | P0 | Legal: Terms, Privacy, Community Guidelines, Licenses (open-source notices), versioned (BR-1410). |

### 4.15 NOTIF - Notifications
| ID | Pri | Requirement |
|---|---|---|
| NOTIF-001 | P1 | Push (FCM/APNs) and in-app inbox. Categories and quiet hours per BR-1501..1506. |
| NOTIF-002 | P1 | OS push-permission prompt only after a user action that benefits from it (for example following a series), never at first launch. |
| NOTIF-003 | P0 | Transactional emails: verification, reset, purchase receipt (web), deletion confirmation, security alerts. |

---

## 5. Functional requirements - Systems B, C, D

### 5.1 STU - Creator Studio (brief sections 7.3, 12, 13, 14)
| ID | Pri | Requirement |
|---|---|---|
| STU-001 | P1 | Production overview: projects with stage, progress, budget used vs limit, blockers, next approvals. |
| STU-002 | P1 | New-series wizard (J-30) creating ProductionProject + Series (draft) + Story Bible v1. |
| STU-003 | P1 | AI screenwriter: concept, outline, screenplay per episode via the AI gateway (`script.*` tasks; default model Claude, configurable). |
| STU-004 | P1 | Story editor with version history, diff and comments; approval gate G1. |
| STU-005 | P1 | Story Bible: synopsis, characters, locations, timeline, visual style, events, episode summaries, unresolved threads, continuity rules. Versioned. Auto-updated after G1 approval with an editable summary. |
| STU-006 | P1 | Context builder: assembles a compact structured context (Bible summary + relevant characters + last 2 episode summaries + open threads) under a token budget (default 8k tokens) for each script call (brief section 12.2). |
| STU-007 | P1 | Character library: unique ID, references, face refs, appearance, clothing presets, voice profile, personality, history; approval gate G2. |
| STU-008 | P1 | Location library with reference images and descriptions. |
| STU-009 | P1 | Scene editor with all brief section 12.5 fields; scene-level regenerate; approval gate G4. |
| STU-010 | P1 | Storyboard and shot list; prompt editor with template variables and prompt history. |
| STU-011 | P1 | Video generation panel: model choice (router default), estimate, submit, status, outputs, compare versions. |
| STU-012 | P1 | Voice casting (licensed voices; clone only with consent record) and audio studio (stems, levels, loudness report). |
| STU-013 | P1 | Dubbing: language versions per episode with state machine (BR-1100). |
| STU-014 | P2 | Lip sync per scene/language when a capable model exists (J-37). |
| STU-015 | P1 | Subtitle editor (timing, text, speaker, RTL preview). |
| STU-016 | P2 | Editing timeline (trim, reorder scenes, transitions). P1 has a fixed-order assembly. |
| STU-017 | P1 | Rendering queue (FFmpeg jobs) with progress and logs; QC report (brief section 14 checks). |
| STU-018 | P1 | Production costs: per job, scene, episode, language and project; estimate vs actual; cost per finished minute. |
| STU-019 | P1 | Publishing: submit for review with checklist (G5-G8). |
| STU-020 | P1 | Generation history: every job with inputs (prompt, model, version, seed if any), outputs, cost, duration and status. Exportable. |
| STU-021 | P1 | Every pipeline stage is independently resumable: state persisted per stage; resume does not redo completed paid work (brief section 12.3). |

### 5.2 ADM - Super Admin (brief sections 7.4, 15)
| ID | Pri | Requirement |
|---|---|---|
| ADM-001 | P1 | Executive dashboard: DAU/MAU, revenue today/7d/30d, unlock conversion, AI spend vs budget, alerts. |
| ADM-002 | P1 | Series/episode CRUD, bulk upload, metadata, categories, posters, trailers, language versions, scheduling, unpublish, bulk operations (publish, unpublish, price change, category assign) with preview of affected count. |
| ADM-003 | P0 | Access configuration per series/episode (free count, overrides, price, flags) with audit (J-42). |
| ADM-004 | P1 | Users: search, profile, roles, subscriptions, wallet ledger, unlocks, sessions, reports, moderation history, suspend/restore. |
| ADM-005 | P1 | Guests: counts, conversion, session lookup by ID (no PII). |
| ADM-006 | P0 | Roles & permissions management (owner only, MFA). |
| ADM-007 | P1 | AI providers, models, API keys (write-only, encrypted at rest, rotation, last-used), generation settings, prompt templates (versioned), queue management, cost limits, fallback rules, performance monitoring (latency, failure rate, cost per output-second). |
| ADM-008 | P1 | Moderation queue, case management, actions, appeals, statements of reasons. |
| ADM-009 | P1 | Copyright management: rights records per asset, notices, counter-notices, strikes, license expiry alerts. |
| ADM-010 | P0 | Coin economy config: packs, prices per platform/region, episode price defaults, bonus expiry, caps. Owner only; every change versioned and audited. |
| ADM-011 | P1 | Rewards and tasks config; referral config (P2). |
| ADM-012 | P1 | Advertising config: providers per platform with state, proof method and policy check, ad unit IDs, placements, regions, kill switches. Owner only. |
| ADM-013 | P1 | Plans: tiers, benefits, content lists, store product IDs, prices, subscriber list with states. |
| ADM-014 | P1 | Payments & refunds: transaction search, web refunds, chargeback records, store refund notifications log. |
| ADM-015 | P1 | Owner reports: revenue, ad revenue, cash flow, production and marketing expenses, profitability; daily/weekly/monthly/custom periods; exports in CSV, XLSX and PDF; schedules. Confirmed and estimated separate (BR-890). |
| ADM-016 | P1 | Notifications console: campaigns with audience, locale variants, schedule, quiet-hour compliance, opt-in filtering. |
| ADM-017 | P0 | Audit log viewer: filter by actor, action, entity, date; immutable; export. |
| ADM-018 | P0 | Platform settings and feature flags / kill switches (payments, ads, rewarded unlocks, AI providers, registrations, regions). |
| ADM-019 | P0 | Test accounts and tester allowlist management (BR-800..808). |
| ADM-020 | P1 | Promotions: promo codes, free windows, campaigns (BR-220..226). |
| ADM-021 | P0 | Rules of rewarded unlocks: limit, optional limits, duration, scope, countries, platforms, reset time zone, history of versions. Owner only (BR-217). |
| ADM-022 | P1 | Rewarded unlock log: attempts by state, reason of refusal, counter before and after, device and country; reversal for fraud. |
| ADM-023 | P1 | Payment providers: contract data, methods, fees, settlement days, routes by country and platform, connection test, last error. Owner only. |
| ADM-024 | P1 | Settlements, imports, bank lines, tax rates, reconciliation queue (BR-891..894). |
| ADM-025 | P2 | Bundles of titles that one rewarded ad can open. |

### 5.3 BI - Analytics (brief section 16)
| ID | Pri | Requirement |
|---|---|---|
| BI-001 | P1 | Versioned event schema (`event_name`, `event_version`, `actor_id`, `actor_type`, `session_id`, `platform`, `app_version`, `country`, `locale`, `ts_client`, `ts_server`, `is_test`, properties). Server-authoritative events for money and access. |
| BI-002 | P1 | Viewer analytics: DAU, MAU, guests, registered, watch time, retention, completion, returning users, language and geo distribution. |
| BI-003 | P1 | Content analytics: most watched, popular episodes, valid views by access method, drop-off curve per episode (5 % steps) with the steepest points, unlock conversion, average watch duration, revenue per series, film and episode (from consumed purchased-coin lots + plan allocation rule, BR-315), performance per language. |
| BI-004 | P1 | Financial analytics: coin, plan and ad revenue, refunds, chargebacks, fees, tax estimate, AI costs, infra and marketing costs, operating profit. Confirmed and estimated in separate fields (BR-890). |
| BI-005 | P1 | Production analytics: cost per scene/episode/language, failed generations, average generation time, provider performance, model quality (human rating 1-5 per output), cost per finished minute. |
| BI-006 | P1 | Filters (date, platform, country, language, series) and interactive charts. Every number is drillable to the event or ledger source. |
| BI-007 | P0 | Test data excluded from all reports by default. A "show test data" toggle is available only to the owner and visually marked. |
| BI-008 | P2 | Experimentation (A/B) framework with exposure logging. |
| BI-009 | P0 | Valid watch sessions by a fixed rule (BR-765); suspicious activity is counted and shown apart. |
| BI-010 | P1 | Rewarded unlocks: per day, title, country and platform; share of viewers at the limit; revenue per unlock once confirmed. |

### 5.4 AIE - AI Orchestration Engine (brief section 11)
| ID | Pri | Requirement |
|---|---|---|
| AIE-001 | P1 | Unified gateway interface per task type: `script.*`, `image.*`, `character.*`, `video.*`, `tts`, `voice_clone`, `stt`, `translate`, `lip_sync`, `upscale`, `audio.enhance`, `sfx`, `music`. Business logic never calls a provider SDK directly. |
| AIE-002 | P1 | Provider adapters isolated per provider (Seedance, Kling, Runway, Veo, Luma, ComfyUI, self-hosted, TTS/STT vendors). Adding one needs no business-logic change. Specific vendors and APIs are covered in the AI-provider research doc. |
| AIE-003 | P1 | Model registry with fields from brief section 11.5 plus `status` (active, deprecated, disabled), `commercial_use_allowed`, `terms_url`, `terms_checked_at`, `data_retention_by_provider`. |
| AIE-004 | P1 | Admin model selection per task type: default, fallback list, quality/economy/speed priority, limits (brief section 11.6). |
| AIE-005 | P1 | Routing engine: hard filters (capability, input/output support, aspect, duration, language, region, enabled, budget), then a weighted score (BR-1240). |
| AIE-006 | P1 | Job system on pg-boss (PostgreSQL, D-004): priorities, concurrency per provider (rate limits), pause/resume/cancel, dead-letter queue, idempotency keys, persistent job records in PostgreSQL (the queue is not the source of truth). |
| AIE-007 | P1 | Cost control: estimate, reserve, settle; budgets at platform/project/episode/job levels (BR-1200..1210). |
| AIE-008 | P1 | Retry/fallback/circuit-breaker policy per BR-1220..1232. No infinite retries. |
| AIE-009 | P1 | Output storage: R2/S3 with checksum, content-type validation, malware scan for uploads, lineage (job → asset). |
| AIE-010 | P0 | Credentials: provider keys encrypted at rest (KMS or envelope encryption), never sent to clients, never logged; access only by worker role (brief section 17). |
| AIE-011 | P1 | Observability: per-provider latency, error rate, cost, queue depth, success ratio; alerts. |
| AIE-012 | P1 | Prompt safety filter before submission: real-person names, protected franchises, sexual content with minors (hard block), and other disallowed content (BR-1330..1334). |
| AIE-013 | P1 | Test connectivity endpoint per provider using a zero- or minimal-cost call. |

---

## 6. Non-functional requirements

### 6.1 Performance budgets (NFR-PERF)

These are DASTOVIA's own targets. "4G profile" means an emulated 10 Mbps down, 70 ms RTT. "Mid-tier Android" is defined by the mobile lead (reference device list in the test plan). All are measured in RUM at p75 unless stated.

| ID | Pri | Metric | Budget |
|---|---|---|---|
| NFR-PERF-01 | P0 | Feed cold start: app launch to first video frame | ≤ 2.5 s p75 on mid-tier Android over 4G profile; ≤ 4.0 s p90 |
| NFR-PERF-02 | P0 | Swipe to first frame (next item preloaded / not preloaded) | ≤ 300 ms / ≤ 1.2 s p75 |
| NFR-PERF-03 | P0 | Rebuffering ratio (stall time / watch time) | ≤ 1.0 % p75 of sessions; playback start failure ≤ 0.5 % of starts |
| NFR-PERF-04 | P0 | API server-side latency p95 (origin, excluding client network) | Reads (feed, catalog, resolver) ≤ 150 ms; progress writes ≤ 200 ms; wallet/unlock/purchase verification ≤ 300 ms (excluding store round-trips); p99 ≤ 3× p95 |
| NFR-PERF-05 | P0 | Playback token issuance | ≤ 100 ms p95 |
| NFR-PERF-06 | P1 | Web Core Web Vitals on landing, series, search (mobile) | LCP ≤ 2.5 s, INP ≤ 200 ms, CLS ≤ 0.1 at p75, the "good" thresholds [S23] |
| NFR-PERF-07 | P0 | Mobile data: preload | On cellular: max 1 item ahead, ≤ first 3 s of video or ≤ 1.5 MB, whichever is smaller. Zero preload in Data Saver. Thumbnails ≤ 60 KB (WebP/AVIF). Feed page JSON ≤ 50 KB gzip per 10 items |
| NFR-PERF-08 | P0 | Mobile data: bitrate caps | Data Saver ≤ 0.8 Mbps video (about 6 MB/min). Cellular default ≤ 1.6 Mbps (about 12 MB/min). Wi-Fi: full ladder |
| NFR-PERF-09 | P1 | App download size | Android ≤ 35 MB per ABI split; iOS ≤ 60 MB |
| NFR-PERF-10 | P0 | Player memory | ≤ 3 player instances alive; one active decoder playing |
| NFR-PERF-11 | P1 | Catalog changes visible after publish/unpublish | ≤ 60 s |
| NFR-PERF-12 | P1 | Audio track switch gap | ≤ 1 s |
| NFR-PERF-13 | P1 | Launch capacity (to validate by load test at 3×) | 100k DAU, 5k concurrent streams, 300 req/s sustained API, 50 unlocks/s burst. These are planning assumptions, not forecasts |

### 6.2 Availability and resilience (NFR-AVAIL)
| ID | Pri | Requirement |
|---|---|---|
| NFR-AVAIL-01 | P0 | Monthly availability: playback + resolver + auth + wallet APIs 99.9 % (≈ 43.8 min/month error budget); Studio/Admin 99.5 %; AI jobs are async (no SLA, no job loss). |
| NFR-AVAIL-02 | P0 | Financial data RPO ≤ 5 min (PostgreSQL PITR); RTO ≤ 4 h. Other data RPO ≤ 24 h. Media originals in object storage with versioning. Quarterly restore drill. |
| NFR-AVAIL-03 | P0 | Degraded modes: recommendation failure falls back to popularity feed. Search failure falls back to DB title search. Wallet DB unavailable: unlock fails closed, free content keeps playing. Ads SDK failure: hide ad CTAs. AI provider failure: circuit breaker (BR-1230). |
| NFR-AVAIL-04 | P0 | Webhook ingestion durable: store raw payload first, then process async with retries; idempotent by provider event ID. |
| NFR-AVAIL-05 | P1 | Environments dev / staging / prod fully separated (separate DBs, keys, buckets, store sandbox vs production) (brief section 18; BR-806). |

### 6.3 Security (NFR-SEC)

Details are owned by the security agent. These are the product-level must-haves:
- NFR-SEC-01 P0: RBAC enforced server-side for every route. Deny by default.
- NFR-SEC-02 P0: Input validation on all endpoints with shared schemas. Parameterized queries only. Output encoding and CSP on web.
- NFR-SEC-03 P0: Signed, short-lived media URLs/tokens. Premium content never reachable without an entitlement check (brief section 17).
- NFR-SEC-04 P0: Secrets and provider keys encrypted, never in clients or logs.
- NFR-SEC-05 P0: Webhooks verified (signatures/JWS) and replay-protected (event ID + timestamp window).
- NFR-SEC-06 P0: Audit log for sensitive actions (BR-850..858), append-only.
- NFR-SEC-07 P1: App integrity signals (Play Integrity API / Apple App Attest, UNVERIFIED (model knowledge) as to current API names and terms) feed reward risk scoring.
- NFR-SEC-08 P0: Rate limits per IP, actor and route class; abuse detection for rewards (BR-540..546).

### 6.4 Internationalization (NFR-I18N)
| ID | Pri | Requirement |
|---|---|---|
| NFR-I18N-01 | P0 | 16 initial locales (brief section 13). Decisions: `en-GB`, `en-US`, `ru`, `uz-Latn` (Cyrillic P2), `hi`, `zh-Hans` (Mandarin, Simplified script; `zh-Hant` P2), `it`, `de`, `es` (Spain; `es-419` P2), `fr`, `ar`, `tr`, `kk` (Cyrillic), `ky`, `ja`, `ko`. Architecture accepts new locales via config + translation files only. |
| NFR-I18N-02 | P0 | All strings externalized. ICU MessageFormat for plurals and gender (Russian, Arabic and others have several plural categories). CLDR-based date, number and currency formatting. No string concatenation. |
| NFR-I18N-03 | P0 | RTL (Arabic): mirrored layouts on web (`dir="rtl"`, CSS logical properties) and Flutter (`Directionality`). Bidi isolation for user-generated and mixed strings. Icons with direction semantics mirrored. Video progress bars and media transport controls are not mirrored (common platform guidance, UNVERIFIED (model knowledge); confirm in design review). |
| NFR-I18N-04 | P0 | Layout tolerates +40 % text expansion and CJK line breaking. Font stack covers Latin, Cyrillic (incl. Kazakh/Kyrgyz letters), Arabic, Devanagari, CJK and Hangul. |
| NFR-I18N-05 | P1 | Content metadata (titles, synopses, episode titles) localized per language with fallback chain user-preferred, then series original, then en-US. |
| NFR-I18N-06 | P0 | Times stored in UTC. Displayed in device TZ. Reward-day rule per BR-452. Publication scheduling as UTC instants. |
| NFR-I18N-07 | P1 | Pseudo-localization and RTL screenshot tests in CI for every viewer screen. |

### 6.5 Accessibility (NFR-A11Y) - target WCAG 2.2 AA [S13]
| ID | Pri | Requirement |
|---|---|---|
| NFR-A11Y-01 | P0 | Web conforms to WCAG 2.2 Level AA. Mobile apps follow the equivalent criteria plus platform guidelines (VoiceOver, TalkBack, Dynamic Type / font scale). |
| NFR-A11Y-02 | P0 | Path-based gestures (swipe feed, scrubbing) have single-pointer and keyboard alternatives (2.5.1, and 2.5.7 Dragging Movements, new in 2.2 [S13]). |
| NFR-A11Y-03 | P0 | Captions available for every published episode in at least its original language (WCAG 1.2.2 Captions (Prerecorded), Level A, UNVERIFIED (model knowledge) for the criterion number; the requirement stands regardless). |
| NFR-A11Y-04 | P2 | Audio description track. **Known conformance gap**: WCAG 2.2 AA includes 1.2.5 Audio Description (Prerecorded) (UNVERIFIED (model knowledge)). Until AI-generated AD exists, the conformance statement excludes media content for 1.2.5. Founder visibility required. |
| NFR-A11Y-05 | P0 | Target size ≥ 24×24 CSS px on web (2.5.8 [S13]). DASTOVIA standard for mobile is 44×44 pt (iOS) / 48×48 dp (Android). |
| NFR-A11Y-06 | P0 | Focus visible and not obscured by sticky player overlays (2.4.11, new AA [S13]). |
| NFR-A11Y-07 | P0 | Accessible authentication: no cognitive-function tests; paste and password managers allowed; OAuth/passkeys offered (3.3.8 [S13]). |
| NFR-A11Y-08 | P0 | Contrast ≥ 4.5:1 for text over video (scrim behind overlays); all controls labelled; autoplaying media can be paused and muted with visible controls. |
| NFR-A11Y-09 | P1 | Respect reduce-motion: disable autoplay-on-scroll animations, keep content playable by explicit tap. |
| NFR-A11Y-10 | P1 | Consistent Help (3.2.6, new A [S13]): help/support entry in the same place on all screens. |

### 6.6 Privacy and data protection (NFR-PRIV)
| ID | Pri | Requirement |
|---|---|---|
| NFR-PRIV-01 | P0 | Lawful basis registry per processing purpose (contract: account/playback/purchases; legitimate interest: security/fraud; consent: personalized ads, marketing push/email, non-essential analytics in EEA/UK). |
| NFR-PRIV-02 | P0 | CMP (Google-certified, IAB TCF) for ads in EEA, UK, CH [S10]. Consent state stored server-side with version and timestamp; withdrawable at any time from settings. |
| NFR-PRIV-03 | P0 | Age gating. Not directed to children under 13 (COPPA applies to child-directed services and to actual knowledge of under-13 users [S12]; amended rule compliance date 22 April 2026 [S12]). EU digital-consent age 16 by default, Member States may set 13-16 [S11]. Consent-based processing for users under the local digital-consent age requires parental consent, or is disabled (BR-1401..1405). |
| NFR-PRIV-04 | P0 | Account deletion in-app and via web page [S1][S6]. Data export (P1). Correction via settings/support. |
| NFR-PRIV-05 | P0 | Data minimization: no DOB stored for refused under-age attempts; no ID documents stored (verification via store/age-signal providers only); IPs hashed in analytics. |
| NFR-PRIV-06 | P1 | Data subject requests answered within 30 days (GDPR one-month rule, UNVERIFIED (model knowledge)), tracked in admin. |
| NFR-PRIV-07 | P1 | Processor register (CDN, AI providers, ads, PSP, email/push). AI providers checked for training-on-customer-data terms in the model registry (AIE-003). |
| NFR-PRIV-08 | P1 | iOS App Tracking Transparency prompt before any cross-app tracking/IDFA use (UNVERIFIED (model knowledge)). Default: no IDFA use in P0. |
| NFR-PRIV-09 | P1 | US state privacy: "Do Not Sell or Share" handling for targeted ads (CCPA/CPRA, UNVERIFIED (model knowledge)); honor Global Privacy Control on web. |

### 6.7 Data retention (NFR-RET)

Legal periods are marked "confirm" where they depend on jurisdiction.

| Data | Retention | Then |
|---|---|---|
| Guest session data | 90 days after last activity | Hard delete |
| Unmerged guest data after user declined merge | 30 days | Hard delete |
| Account profile, history, favorites | Account lifetime | Deleted 30 days after deletion request (soft-delete window), purge complete ≤ 60 days |
| Unlocks, rewarded unlocks and counters | Account lifetime | Kept without personal data under a tombstone ID: ledger rows point to them (legal confirmation open, DATABASE.md section 8) |
| Wallet ledger, payments, refunds, invoices | 7 years after transaction (confirm per jurisdiction, UNVERIFIED) | Pseudonymized after account deletion (user_id replaced by tombstone ID) |
| Audit logs | 7 years | Delete |
| Raw analytics events | 13 months | Aggregated, anonymized aggregates kept |
| Security logs with IP | 90 days | Delete |
| Application logs (no PII by design) | 30 days | Delete |
| Ad events | 13 months | Aggregate |
| Consent and ToS-acceptance records | Account lifetime + 3 years (proof of consent, confirm) | Delete |
| Moderation cases and copyright notices | 3 years after closure (confirm) | Delete or anonymize |
| AI generation jobs and assets | Project lifetime; failed or unused intermediates 30 days | Delete |
| Voice consent, likeness releases, licenses | Term of use + 7 years (confirm) | Archive |
| Support tickets | 2 years after closure | Delete |
| Backups | 35 days rolling | Expire (deleted data ages out of backups) |

### 6.8 Other NFRs
- NFR-OBS-01 P0: Structured logs with request IDs; metrics for API, queues, DB, playback failures, AI provider failures, payment errors (brief section 18); alerting on-call.
- NFR-COMPAT-01 P0: Browsers: last 2 major versions of Chrome, Safari, Firefox and Edge; iOS Safari. Mobile OS minimums set by the mobile lead per Flutter stable support (documented in the architecture doc).
- NFR-MAINT-01 P0: Shared contracts (OpenAPI + shared types) generated for web and mobile. Business rules implemented once in backend services.
- NFR-COST-01 P1: Infra cost visible per month in Admin. No paid service enabled without founder approval (brief section 2.5).

---

## 7. Content and entity model summary (product view)

Series (access_tier, free_episode_count, premium_eligible, rating, regions) contain Seasons, which contain Episodes (sequence_index, access_override, coin_price, early_access_until, publish_at, status). Episodes have Language Versions (audio, subtitles, state). A film is a Series of type FILM with one season and one episode. Bundles group titles for one ad. Entitlement inputs: EpisodeUnlocks (permanent), RewardedUnlocks (by ad, usually temporary), Entitlements (plans, comp), PromoGrants, AdminGrants. Wallet has Lots and an append-only Ledger. All are owned by the backend DB design; this list fixes the product semantics only.

Episode status machine: `DRAFT → READY_FOR_REVIEW → APPROVED → SCHEDULED → PUBLISHED ⇄ UNPUBLISHED → REMOVED`. `REMOVED` is terminal and triggers BR-260.

---

## 8. Release scope by priority

**Build order since founder brief 6:** P0 stability → P1 viewer journey → P2 monetization (rewarded unlock, coins, plans, payments) → P3 owner dashboard → P4 AI studio → P5 brand and marketing → P6 production readiness. The table below keeps the older P0 to P3 labels of each requirement; where the two differ, the order of brief 6 wins.

| Release | Scope |
|---|---|
| P0 foundation | AUTH, GUEST, FEED, PLAY (core), SER (core), SRCH-001, SER-007, ACC-001..005, ACC-008/009, WAL-001..004 (mobile IAP), ADS-001/003/004/005/007/009 (mobile rewarded with SSV), PREM-001..007 (mobile), LANG-001/002, PROF core, ADM-003/006/010/017/018/019/021, NFR P0 set, MR P0 set |
| P1 essential | Web payments, web rewarded, Studio core pipeline, AI gateway, localization pipeline + review, Admin suite, BI, notifications, rewards (daily/tasks), moderation and copyright tooling |
| P2 growth | Referral, advanced recommendations, lip sync breadth, more providers and languages, bulk unlock, experiments, phone login, guest wallet flag |
| P3 future | Social/comments, creator revenue share, live events, advanced AI editing, offline downloads |

---

## 9. MISSING REQUIREMENTS THE BRIEF DID NOT STATE

Each item is now a requirement of this PRD. "Decision" is the default adopted. Items needing founder or legal sign-off are repeated in section 10.

| ID | Gap | Why it matters (source) | Decision / requirement | Pri |
|---|---|---|---|---|
| MR-01 | Account deletion | Apple: apps that support account creation must offer deletion in-app, 5.1.1(v) [S1]. Google Play: in-app path plus web deletion resource; retention allowed for security/fraud/regulatory with disclosure [S6] | J-20; in-app and web deletion page; 30-day soft delete; financial records pseudonymized and retained (NFR-RET) | P0 |
| MR-02 | Data export / portability | GDPR access and portability rights (UNVERIFIED (model knowledge)) | J-20 export ZIP (JSON+CSV) ≤ 30 days | P1 |
| MR-03 | Age verification / assurance | COPPA under-13 [S12]; GDPR Art. 8 digital consent age 16 (13-16 by Member State) [S11]. Texas SB2420 enforceable after the Supreme Court declined to block it on 6 Jul 2026, litigation ongoing [S19]. Apple Declared Age Range [S17] and Google Play Age Signals (age bands 0-12, 13-15, 16-17, 18+) [S18] | Neutral DOB age gate (P0). Consume store age signals where available (P1). Under-13 blocked. 18+ content needs age ≥ 18 (verified where law requires). Legal review per US state | P0/P1 |
| MR-04 | Parental controls / minor protections | Store age ratings feed OS parental controls; Apple rating tiers now 4+, 9+, 13+, 16+, 18+ with questionnaire due 31 Jan 2026 [S16]. No profiling-based ads to known minors under DSA Art. 28 (UNVERIFIED (model knowledge)) | Minor profile (13-17): rating cap, no personalized ads, no web purchases, marketing push off by default (BR-1403..1405). Store parental controls govern IAP | P1 |
| MR-05 | Refund policy for coins | Apple/Google decide store refunds and notify us (Apple `REFUND`, `CONSUMPTION_REQUEST` [S2]; Google voided purchases [S4]). EU 14-day withdrawal right is lost for digital content once supply starts with the consumer's express agreement [S22] | Published coin refund policy. Store refunds: clawback rules BR-700..715. Web: refund on request within 14 days if no coins of that purchase were spent; otherwise discretionary. Withdrawal waiver captured at web checkout | P0 |
| MR-06 | Coin expiry rules | Apple: credits/currencies purchased via IAP "may not expire" (3.1.1 [S1]) | Purchased coins never expire on any platform (one wallet). Earned/bonus coins expire (default 30 days, BR-320) with clear display and reminder | P0 |
| MR-07 | Tax / VAT | Apple administers tax for IAP in many regions, with exceptions [S21]. Web B2C digital sales into the EU owe VAT in the customer's Member State, declarable via OSS quarterly [S20] | Store sales: tax by store (verify per storefront). Web sales: either register for OSS and use a tax engine, or use a merchant-of-record PSP. **Founder decision** before web payments launch. Prices shown tax-inclusive where required (UNVERIFIED (model knowledge)) | P1 |
| MR-08 | Regional pricing and multi-currency | Store price per storefront in local currency (store-managed). Web needs its own price lists | Coin amounts per pack are identical globally; fiat price varies by region. Finance reports in base currency USD with FX rate captured at transaction time (FX source to be chosen) | P1 |
| MR-09 | Real-money transparency for coin prices | EU CPC key principles on in-game virtual currencies (Mar 2025): show real-money price, avoid forcing purchase of unwanted currency (secondary sources [S15]) | Show approximate real-money price next to coin prices in the EU (BR-412). Smallest pack ≥ one default episode price. Pack sizes avoid forced leftovers. Never sell randomized items | P1 |
| MR-10 | Content rating per country and geo restrictions | Apple age ratings per region [S16]; Google uses IARC (UNVERIFIED (model knowledge)); rights are territorial | Internal rating (ALL, 13+, 16+, 18+) per series with per-country override and per-country availability; store ratings set from the strictest content offered | P0 (field), P1 (per-country) |
| MR-11 | DMCA / notice-and-action flow | US 512 safe harbor needs a registered designated agent, notice-and-takedown, counter-notice (restore after 10-14 business days), repeat-infringer policy [S14]. EU DSA notice and action, statement of reasons, internal complaints (UNVERIFIED (model knowledge)) | J-45 flow, rights records, strikes (BR-1320..1326). Register DMCA agent (**founder: legal entity needed**) | P1 (pre-launch) |
| MR-12 | Offline and poor-network behavior | Emerging-market networks (brief section 18) | Offline state screens; progress queued locally and synced (BR-763); ABR conservative start; retries with backoff; offline downloads P3 | P0 |
| MR-13 | Device limits and concurrent streams | Account sharing erodes plan revenue | Max 5 signed-in devices; streams per plan: Free 1, Basic 1, Standard 2, Premium 4 as start values (BR-601, BR-1420..1421) | P1 |
| MR-14 | Reward abuse and fraud | Ads, daily bonus and referral farming with emulators or multi-accounts | Device caps, integrity signals, velocity rules, risk holds (BR-540..546) | P0 (exactly-once), P1 (risk) |
| MR-15 | Timezone of daily bonuses | Ambiguous "day"; TZ hopping exploit | Per-user `reward_timezone`, change max once per 30 days, min 12 h between claims (BR-452..454) | P1 |
| MR-16 | Notification preferences | Store and legal consent expectations; user trust | Per-category toggles, quiet hours, frequency caps, marketing opt-in (BR-1501..1506) | P1 |
| MR-17 | Consent management | Google requires a certified TCF CMP for EEA/UK (since 16 Jan 2024) and CH (since 31 Jul 2024) [S10]; ATT on iOS (UNVERIFIED (model knowledge)) | CMP integrated on all three clients before ads go live in those regions; consent stored server-side | P0 |
| MR-18 | Terms/privacy acceptance versioning | Proof of consent; material changes need re-acceptance | Versioned legal docs; acceptance records; blocking re-accept screen for material changes, notice-only for minor (BR-1410..1412) | P0 |
| MR-19 | Equivalent privacy-preserving login | Apple 4.8: with third-party/social login, offer an equivalent option limiting data to name and email, allowing private email [S1] | Sign in with Apple on iOS (and web/Android for parity) | P0 |
| MR-20 | Use without login; purchases need an account | Apple 5.1.1(v): let people use non-account features without login [S1] | Guest viewing (brief agrees). Purchases need an account because coins and unlocks are cross-device account features. Fallback flag GUEST-006 if App Review objects (risk) | P0 |
| MR-21 | Subscription disclosure and restore | Apple 3.1.2(c) disclosure [S1]; Google: all apps must support subscription restore [S3] | PREM-005/006 | P0 |
| MR-22 | Multiplatform purchase rules | Apple 3.1.3(b): items bought on web usable in app only if also available as IAP [S1]. External purchase links prohibited except US storefront [S1]. Google Play billing required for digital goods except enrolled programs [S5] | Same coin packs and plans offered as IAP/Play products. No external purchase CTA in apps outside the US storefront. US link-out is a founder decision (P2) | P0 |
| MR-23 | Google acknowledgment window | Purchases not acknowledged within 3 days are auto-refunded [S4] | Backend acknowledges/consumes immediately after crediting; alert on any purchase older than 24 h without acknowledgment | P0 |
| MR-24 | AI-generated content labeling | EU AI Act Art. 50 transparency obligations apply from 2 Aug 2026 (deepfake disclosure; creative works may use a lighter disclosure). Transition for 50(2) marking to 2 Dec 2026 for systems already on the market (secondary sources [S24]) | "AI-generated" disclosure on series/episode pages and in player info; machine-readable metadata on assets; dubbed tracks labeled "AI voice" (BR-1336). Legal review of exact wording | P0 (before EU launch) |
| MR-25 | Voice/likeness consent and model-terms registry | Brief requires licensed voices / documented consent (section 13.2) and respect of model terms (section 17), but defines no records | Consent records (person, scope, languages, term, revocation) required before voice cloning; model registry stores commercial-use flag; publication blocked otherwise (BR-1335, BR-1337) | P1 |
| MR-26 | Captions and audio description | WCAG 2.2 AA [S13]: captions (and audio description, UNVERIFIED (model knowledge)) | Captions mandatory per published episode; audio description P2 with documented gap | P1 |
| MR-27 | Data localization and market licensing | Russia (personal data localization law), Kazakhstan, Uzbekistan localization rules; mainland China online video licensing (all UNVERIFIED (model knowledge)) | No launch in RU/KZ/UZ/CN-mainland storefronts until legal review. Mandarin content targets non-mainland markets first. **Founder decision** on markets | P1 (legal) |
| MR-28 | Customer support and dispute channel | Apple 1.2 requires published contact for UGC apps [S1]; payment disputes need a path | Help center + contact form + ticket IDs; payment-issue category; SLA 2 business days | P1 |
| MR-29 | Account security for viewers | Account takeover leads to coin theft | Login alerts on new device; session list; optional MFA P2; refresh-token reuse detection (AUTH-004) | P1 |
| MR-30 | Purchase recovery and orphaned purchases | Store purchase made while logged into another DASTOVIA account | Purchases bound via `appAccountToken` (Apple) / `obfuscatedAccountId` (Google) [S4] to the DASTOVIA user; support tool to re-link with audit | P1 |
| MR-31 | Suspension effects on wallet and subscriptions | Suspended users may still be billed by stores | Suspended: no spend, no earn; store subscription continues (we cannot cancel Apple subs); notice tells the user how to cancel; Terms state this | P1 |
| MR-32 | Web payment fraud and chargebacks | Card testing, friendly fraud | Risk tools of the provider; velocity limits (max 5 web purchases/day/user initially); chargeback handling BR-720..725 | P1 |
| MR-33 | Randomized rewards / loot boxes | Apple 3.1.1 and Google policy require odds disclosure [S1][S5]; AdMob requires odds disclosure for random rewards [S8] | No randomized paid items. Any future random reward must disclose odds and show all outcomes | P0 (rule) |
| MR-34 | Sanctions / restricted regions | Payments and services into sanctioned regions (UNVERIFIED (model knowledge)) | Country blocklist config for payments and registration; legal to define | P1 |
| MR-35 | Accessibility statement | Users need a known conformance level and feedback route | Publish statement with known gaps (NFR-A11Y-04) | P2 |
| MR-36 | Analytics governance | Reports must match events (brief section 16) | Versioned event schema, server-side money/access events, data dictionary (BI-001) | P1 |
| MR-37 | AI model lifecycle | Provider models are deprecated and change price | Registry `deprecated` state; router stops new jobs on deprecated models; price changes versioned (estimates reference price version) | P1 |
| MR-38 | Scheduling timezone | "Publish at 9 pm" is ambiguous | `publish_at` stored as UTC instant; admin UI shows the admin TZ and the UTC preview | P1 |
| MR-39 | SEO and shareable web pages | Discovery via web | SSR series pages, hreflang, sitemaps, OG tags (SER-006) | P1 |
| MR-40 | Deep links and attribution | Share/referral flows | Universal/App Links; deferred deep link for referral (P2) | P1 |
| MR-41 | Kill switches and feature flags | Incidents in payments, ads or AI spend | Flags per platform/region (ADM-018), checked server-side | P0 |
| MR-42 | Store review and sandbox in production | App reviewers test IAP against the production backend in sandbox (UNVERIFIED (model knowledge)) | Production accepts sandbox purchases into the TEST bucket only (BR-801); demo account for review | P0 |
| MR-43 | Subscription price changes | Apple sends `PRICE_INCREASE` with consent status [S2] | Price-change flow; entitlement unaffected until store state changes | P1 |
| MR-44 | Family Sharing | Apple `REVOKE` when a family member loses access [S2] | Family Sharing **off** for DASTOVIA subscriptions initially (founder may enable); if on, handle REVOKE | P1 |
| MR-45 | Pending purchases | Google purchases can be PENDING [S4] | No credit/entitlement until completed; UI shows pending | P0 |
| MR-46 | Web rewarded-ad verification gap | GPT web rewarded sample shows client events only [S9]; the format of its server callback is not public | A browser event never opens content. The web option stays off until a provider with a signed callback is connected (BR-503, BR-520) | P1 |
| MR-47 | Ad placements for minors and ad-free plans | Trust and policy risk | Minors: non-personalized ads only, interstitials capped at half the adult frequency. Ad-free plans: no ads at all (BR-530..535, BR-1404) | P1 |
| MR-48 | Legal entity, merchant of record, trademark | Needed for stores, PSP, DMCA agent, VAT | **Founder** | P0 (blocking for launch) |
| MR-49 | External creators: contracts, IP assignment, payouts | Creator ecosystem is P2, revenue share P3 (brief section 22) | Creator ToS + IP warranty before external creators onboard | P2 |
| MR-50 | Comments / UGC | DB list includes Comments; Apple 1.2 requires filtering, reporting, blocking, contact info for UGC [S1] | Comments deferred to P3; launch only with 1.2 controls | P3 |
| MR-51 | Price changes for episodes | Users unlocking during a price change | Price snapshot at unlock; `expected_price` check (BR-211) | P0 |
| MR-52 | Content removal after purchase | Paid unlock of later-removed content | Coin refund rule (BR-260) | P1 |
| MR-53 | Coin debt after refunds | Refunded coins already spent | Non-negative balances plus `coin_debt` repaid from future credits (BR-710). **Legal confirmation** of repaying debt from new purchases | P0 |
| MR-54 | Bank gateways stop repeating callbacks | A paid order could stay unpaid for us ([research](research/payments-kyrgyzstan-2026-12.md)) | Order stored first, polling job until expiry, state read from the API of the gateway (BR-416) | P1 |
| MR-55 | Money is "paid" days before it is on the account | The owner could plan with money that is still with the bank or is charged back | Settlement states, expected payout date, alert when late, cash only from the bank statement (BR-891..893) | P1 |
| MR-56 | Policy of ad networks on "watch to unlock" | Networks differ and change their rules ([research](research/ads-providers-2026-12.md)) | A provider is usable only with a dated policy check recorded by the owner (BR-520) | P0 |
| MR-57 | Renewals without a subscription at the bank | Most local banks only charge a saved card | Own renewal job with consent, receipt, retries and one-tap cancel (BR-626) | P1 |
| MR-58 | One owner, no second person for approvals | Four-eyes would block the only owner | Owner decision, flagged and reported (BR-859) | P0 |

---

## 10. Open questions requiring founder input

Only money, legal, brand or irreversible items. Engineering defaults are already decided in this document.

1. **Prices**: price points of Basic, Standard and Premium with trial policy, per country (KGS for Kyrgyzstan); coin pack ladder (default proposal in BUSINESS_RULES.md BR-405); default episode price (40 coins, D-024) and film price.
2. **Legal entity and web merchant model**: contract with a Kyrgyz payment provider (recommended order in [research/payments-kyrgyzstan-2026-12.md](research/payments-kyrgyzstan-2026-12.md)); tax status and rates from an accountant; EU OSS VAT registration or merchant of record before selling to the EU (MR-07, MR-48). DMCA agent registration needs the entity.
3. **Launch markets**: legal review for RU, KZ, UZ data localization and mainland China (MR-27). The US needs a state-by-state age-assurance review, given Texas SB2420 is enforceable as of Jul 2026 [S19].
4. **Minimum age**: proposal 13+ platform with 16+/18+ content gating. Alternative: 16+ or 18+ platform (simpler compliance, smaller audience).
5. **Coin debt repayment** from future purchases after a refund/chargeback (MR-53): needs legal confirmation per market.
6. **Bonus coin expiry** default 30 days (business trade-off: breakage vs goodwill).
7. **Revenue recognition** of coins (spend order affects timing): accountant to confirm (BUSINESS_RULES.md BR-311).
8. **Family Sharing** for subscriptions (default off) and **US storefront web-checkout link-outs** (default off).
9. **AI budget**: platform monthly AI budget. Default is 0, which blocks all paid generation until set (BR-1201).
10. **Brand**: DASTOVIA remains provisional until trademark and domain checks.
11. **Rewarded unlocks**: confirm 72 hours of access and the reset time zone (Asia/Bishkek is prepared; UTC applies until it is set).
12. **Plans**: confirm what Free, Basic, Standard and Premium include (start values in BR-601).
13. **Store seller accounts**: Google Play does not list Kyrgyzstan for merchant accounts in the source we read, and Apple is unclear. A seller entity in a supported country may be needed for sales in the apps.
14. **Ad accounts**: AdMob for the apps; Google Ad Manager or AppLixir for the web.

---

## 11. Sources

Opened during research on 2026-12-16 unless marked.

| ID | Source | URL | Status |
|---|---|---|---|
| S1 | Apple App Review Guidelines (1.2, 3.1.1, 3.1.1(a), 3.1.2(a), 3.1.2(c), 3.1.3, 3.1.3(b), 3.2.2(x), 4.8, 5.1.1(v), 5.1.4) | https://developer.apple.com/app-store/review/guidelines/ | Verified |
| S2 | Apple App Store Server Notifications v2 - notificationType | https://developer.apple.com/documentation/appstoreservernotifications/notificationtype | Verified (via Apple docs JSON endpoint) |
| S3 | Google Play Billing - subscription lifecycle | https://developer.android.com/google/play/billing/lifecycle/subscriptions | Verified |
| S4 | Google Play Billing - integrate (acknowledge within 3 days, pending, voided purchases, obfuscatedAccountId) | https://developer.android.com/google/play/billing/integrate | Verified |
| S5 | Google Play Payments policy | https://support.google.com/googleplay/android-developer/answer/9858738 | Verified |
| S6 | Google Play account deletion requirements | https://support.google.com/googleplay/android-developer/answer/13327111 | Verified |
| S7 | AdMob rewarded ads server-side verification | https://developers.google.com/admob/android/ssv | Verified |
| S8 | AdMob policies for ad units that offer rewards | https://support.google.com/admob/answer/7313578 | Verified |
| S9 | Google Publisher Tag - display a rewarded ad (web) | https://developers.google.com/publisher-tag/samples/display-rewarded-ad | Verified |
| S10 | Google - certified CMP requirement (EEA/UK/CH) | https://support.google.com/admanager/answer/13554116 | Verified |
| S11 | GDPR Article 8 | https://gdpr-info.eu/art-8-gdpr/ | Verified |
| S12 | FTC COPPA Rule page; amended rule (FR 2025-05904): effective 23 Jun 2025, compliance 22 Apr 2026 | https://www.ftc.gov/legal-library/browse/rules/childrens-online-privacy-protection-rule-coppa ; https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule | FTC page verified; dates from search results citing the Federal Register (FR page not opened) |
| S13 | WCAG 2.2 (W3C Rec. 12 Dec 2024); Understanding 2.5.8 | https://www.w3.org/TR/WCAG22/ ; https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html | Verified |
| S14 | US Copyright Office - Section 512 | https://www.copyright.gov/512/ | Verified |
| S15 | EU CPC Network key principles on in-game virtual currencies (Mar 2025) | https://commission.europa.eu/document/8af13e88-6540-436c-b137-9853e7fe866a_en ; summary: https://techinsights.linklaters.com/post/102k6t4/game-changer-eu-introduces-consumer-protection-guidance-for-in-game-virtual-curr | Secondary (search results); primary not opened |
| S16 | Apple age rating updates (13+, 16+, 18+; questionnaire by 31 Jan 2026) | https://developer.apple.com/news/?id=ks775ehf ; https://developer.apple.com/support/upcoming-requirements/requirement-20260131a | Search results quoting Apple pages; not opened directly |
| S17 | Apple Declared Age Range framework | https://developer.apple.com/documentation/declaredagerange | Verified (via Apple docs JSON endpoint) |
| S18 | Google Play Age Signals API | https://developer.android.com/google/play/age-signals/overview | Search results quoting Google pages; not opened directly |
| S19 | SCOTUSblog, 6 Jul 2026: Supreme Court allows Texas to enforce SB2420 | https://www.scotusblog.com/2026/07/supreme-court-allows-texas-to-enforce-law-requiring-age-verification-and-parental-consent-on-app/ | Verified |
| S20 | EU VAT One Stop Shop | https://vat-one-stop-shop.ec.europa.eu/one-stop-shop/declare-and-pay-oss_en | Verified |
| S21 | Apple tax administration for IAP | https://developer.apple.com/help/app-store-connect/making-payments-to-apple/understanding-taxes/ ; https://developer.apple.com/in-app-purchase/ | Search results quoting Apple pages; not opened directly |
| S22 | Your Europe - returns / right of withdrawal (digital content exception) | https://europa.eu/youreurope/citizens/consumers/shopping/returns/index_en.htm | Verified |
| S23 | web.dev - Web Vitals thresholds | https://web.dev/articles/vitals | Verified |
| S24 | EU AI Act Art. 50 applicability (law-firm and explainer sources) | https://www.goodwinlaw.com/en/insights/publications/2026/08/alerts-technology-dpc-eu-ai-act-transparency-obligations-now-in-force ; https://artificialintelligenceact.eu/transparency-rules-article-50/ | Secondary (search results); Official Journal not opened |

Claims labelled **UNVERIFIED (model knowledge)** in this document: browser autoplay policies; Material/platform RTL media-control guidance; WCAG 1.2.2/1.2.5 criterion numbers; GDPR portability and one-month response; DSA Arts. 16, 17, 20, 28; CCPA/CPRA; iOS ATT; Play Integrity/App Attest names; IARC; data-localization laws (RU/KZ/UZ) and China licensing; sanctions; tax-inclusive price display; ledger retention periods; App Review sandbox testing behavior.
