# VYORA - Monetization API & Policy Research

Status: research complete, 2026-12-16. Scope: FOUNDER_BRIEF sections 5.3 (Google Ad Manager, Google Play Billing, Apple IAP, RevenueCat) and 10 (coins, rewarded ads, premium, provider-independent entitlements).
Citation keys like `[A1]` resolve to URLs in section 11. Every external claim carries a key. Labels:
- `UNVERIFIED (model knowledge)` - not confirmed from an opened official page in this session.
- `UNVERIFIED (search snippet)` - seen only in a search result summary, page not opened.
- `INFERENCE` - our reading of an official text, not stated verbatim.

---

## 0. Executive summary and decisions

| # | Decision | Why (short) |
|---|---|---|
| D1 | Coins, episode unlocks, premium are server-authoritative. Clients never grant; they only display state pushed/polled from the backend. | Brief 10.1; AdMob SSV guidance favours waiting for the verified callback when reward validity is critical (search-summary quote, see note in section 11) [A1]. |
| D2 | Mobile rewarded ads: AdMob/Ad Manager Mobile Ads SDK via `google_mobile_ads` + **SSV mandatory**. Coins/unlock granted only on a verified SSV callback that matches a server-issued reward session (`custom_data`). | SSV callback is ECDSA-signed with public keys from a Google key server [A1][A16]. |
| D3 | Web rewarded ads: GPT `OutOfPageFormat.REWARDED`. Enable Ad Manager **web SSV** if the network has it [A9]; until its callback format is confirmed, web ad rewards are low-value (single episode unlock, no coins), strictly rate-limited, nonce-bound. | GPT client events are spoofable; web SSV exists per Ad Manager Help [A9] but its parameter/signature spec was not found publicly (UNVERIFIED). |
| D4 | Android billing: Flutter `in_app_purchase` (Play Billing Library 9.1.0 via `in_app_purchase_android` 0.5.5) [G13][G14]. Coins = consumable one-time products; Premium = one subscription product with weekly/monthly/annual base plans + offers. | PBL 7 deadlines passed (2026-08-31 / ext. 2026-11-01); PBL 8 deadline 2027-08-31 [G1]. |
| D5 | iOS billing: same Flutter plugin, StoreKit 2 default [G13]. Every purchase carries `appAccountToken` (per-user UUID) [AP16]; server verifies JWS with Apple's official **App Store Server Library (Node, MIT)** [AP9]. | Avoid hand-rolled x5c chain validation. |
| D6 | Server notifications: Apple ASSN **V2 only** (V1 deprecated [AP21]); Google RTDN via Pub/Sub **push** with OIDC JWT verification [G11][G12], "all notifications incl. one-time products" enabled [G11]; Stripe snapshot webhooks with `Stripe-Signature` v1 HMAC [S1]. | All three are "signal only, re-fetch truth" designs: Google explicitly requires calling the Developer API after RTDN [G4]. |
| D7 | Web payments: **Stripe Checkout (Checkout Sessions API, hosted/embedded)**, Stripe Billing for subscriptions. Payment Element only if custom UX is later required. | Checkout is compatible with Stripe Managed Payments (merchant of record) and Stripe Tax; Elements-with-Checkout-Sessions is not supported by Managed Payments [S9]. |
| D8 | **Do not adopt RevenueCat at launch.** Build direct adapters (Apple, Google, Stripe, AdMob SSV) behind one `BillingProvider` interface; RevenueCat can be added later as just another provider adapter. | We must own the coin ledger, ad rewards and web billing anyway; RC costs 1% of MTR above $2.5K [R1] and puts a vendor in the entitlement critical path. |
| D9 | Native billing is always offered in-app for coins and premium (iOS 3.1.1, Play Payments policy). Web purchases unlock content on mobile only under Apple 3.1.3(b) conditions (item also sold as IAP in the app) [P1]. No in-app steering to web outside explicitly permitted storefronts/programs, controlled by per-storefront feature flags. | Brief: "Do not assume a web checkout can replace mandatory native billing." |
| D10 | Coin wallet = immutable ledger + **coin lots** (origin platform, paid/earned, expiry). IAP-purchased coins never expire [P1]; only promotional/earned lots may expire (INFERENCE). | Needed for refunds/clawback, Apple non-expiry rule, Play "use only within the app" rule [P7], accounting. |
| D11 | Unified webhook inbox: verify -> persist raw (dedupe on provider event id) -> 2xx fast -> async worker re-fetches authoritative state -> normalized internal event -> state machine -> entitlement recompute. | Providers retry and may duplicate/reorder [S1][R3][AP5][G4]. |
| D12 | Nightly reconciliation: Google `voidedpurchases` (30-day window) [G7], Apple Get Notification History (180 days prod) [AP14], Stripe event list/re-fetch. | Catches missed webhooks, refunds outside our flow. |

---

## 1. Rewarded advertising (Google Ad Manager / AdMob)

### 1.1 Web: GPT rewarded (Ad Manager)

| Item | Fact | Src |
|---|---|---|
| Slot definition | `googletag.defineOutOfPageSlot(adUnitPath, googletag.enums.OutOfPageFormat.REWARDED)`; may return `null` when rewarded is not supported -> hide the "Watch ad" CTA. Slot creates its own container (no div). | [A2][A3][A9] |
| Events | `rewardedSlotReady` (call `event.makeRewardedVisible()`), `rewardedSlotGranted` (payload `RewardedPayload {amount, type}` or null), `rewardedSlotClosed` (may fire before or after grant), `rewardedSlotVideoCompleted` (video finished). `slotRenderEnded` signals ad start. | [A3][A9] |
| `makeRewardedVisible()` | Returns boolean; "should not be called until the user has consented to view the ad". | [A3] |
| Grant signal | Use `rewardedSlotGranted`, not video completion: "some demand grants the reward before the ad finishes". | [A9] |
| Constraints | One rewarded request at a time; display ad must stay visible >= 7 s to grant; call `destroySlots()` on close; "Block non-instream video ads" protection must be off; refresh untested. | [A9] |
| Inventory | Ad Manager Help: desktop, mobile and tablet web inventory supported [A9]; GPT sample says "mobile optimized pages where zoom is neutral" with viewport meta [A2]. Treat desktop fill as unconfirmed until tested. | [A2][A9] |
| Reward config | Default 1 reward per completed ad; amount/type overridable per ad unit. | [A9] |
| **Web SSV** | Exists: "Server-side verification (SSV) adds an extra layer of validation for rewarded web traffic... Google's web servers send GET callbacks to your endpoint after visitors complete rewarded interactions." Callback parameters, signature scheme, and how to pass a user id/custom data from GPT are **not documented on the pages found** -> UNVERIFIED; assume AdMob-like format only after a test callback is captured. | [A9] |

### 1.2 Mobile: `google_mobile_ads` (Flutter)

| Item | Fact | Src |
|---|---|---|
| Package | `google_mobile_ads` 9.3.0, verified publisher google.dev, Apache-2.0; README covers AdMob and Ad Manager. | [A14] |
| Rewarded | `RewardedAd.load(adUnitId, request: AdRequest()/AdManagerAdRequest(), rewardedAdLoadCallback)`; `FullScreenContentCallback` (`onAdShowedFullScreenContent`, `onAdImpression`, `onAdClicked`, `onAdDismissedFullScreenContent`, `onAdFailedToShowFullScreenContent`); `show(onUserEarnedReward: (ad, RewardItem) {...})`; show once only. | [A4][A8] |
| Rewarded interstitial | `RewardedInterstitialAd.load(...)`, same callbacks; **must show an intro screen explaining the reward with a skip option**. | [A5] |
| SSV options | `ServerSideVerificationOptions({String? userId, String? customData})` set via `ad.setServerSideOptions(...)` after load, before show. | [A6][A15][A8] |
| Ad Manager (Flutter) | `RewardedAd.load(..., request: AdManagerAdRequest())`; SSV via `customData` supported; test unit `/21775744923/example/rewarded`. | [A8] |
| Test IDs (AdMob) | Rewarded Android `ca-app-pub-3940256099942544/5224354917`, iOS `.../1712485313`; rewarded interstitial Android `.../5354046379`, iOS `.../6978759866`. Live ads in dev risk suspension. | [A4][A5] |

### 1.3 SSV callback spec (AdMob; Ad Manager app inventory uses the same mechanism)

- Setup (AdMob): Ad unit -> Advanced settings -> Server-side verification -> "Set up and verify callback URL" (URL must be verified) -> optionally "Apply to all networks in Mediation groups" [A11]. Ad Manager app ad units: reward amount/type + postback URL in ad unit settings; SSV available with Ad Manager mediation [A10].
- Request: HTTP GET from Google to our URL, query params in alphabetical order [A1]:

| Param | Meaning | Src |
|---|---|---|
| `ad_network` | Ad source ID that filled | [A1] |
| `ad_unit` | Ad unit ID | [A1] |
| `custom_data` | App-set string (absent if unset); percent-encoded | [A1] |
| `key_id` | Public key id for verification | [A1] |
| `reward_amount`, `reward_item` | From ad unit settings | [A1] |
| `signature` | ECDSA signature (SHA-256, DER; URL-safe base64 - encoding detail UNVERIFIED (model knowledge)) | [A1] |
| `timestamp` | Epoch ms | [A1] |
| `transaction_id` | Unique hex id per reward grant -> our idempotency key | [A1] |
| `user_id` | App-set user id (absent if unset) | [A1] |

- `signature` and `key_id` are always the **last two** params, in that order; signed content = raw query string before `&signature=`, unmodified [A1].
- Keys: `https://gstatic.com/admob/reward/verifier-keys.json` -> `{"keys":[{"keyId":<number>,"pem":"...","base64":"..."}]}`, EC P-256 [A16]. Cache <= 24 h (rotation) [A1].
- Retries: if unreachable / non-expected response, Google retries up to 5 times at 1 s intervals; expected response 200 [A1]. Timeout: not specified [A1].
- Origin: optional reverse-DNS check that caller is Google [A1]. Tink `RewardedAdsVerifier` is optional (Java) [A1].
- Ad Manager SSV docs pages (`/ad-manager/mobile-ads-sdk/unity/ssv`) reuse AdMob text and key server [A7].

Node verification sketch (our code, no third-party lib):
```ts
// rawQuery = request URL query string exactly as received (do NOT re-encode)
const sigIdx = rawQuery.indexOf('&signature=');
const message = rawQuery.slice(0, sigIdx);
const params = new URLSearchParams(rawQuery);
const key = await keyCache.get(params.get('key_id'));          // refresh if older than 24h or unknown id
const sig = Buffer.from(params.get('signature')!, 'base64url'); // DER
const ok = crypto.verify('sha256', Buffer.from(message), key.pem, sig);
// then: unique(transaction_id) insert; match custom_data -> reward_session; user_id == session.user; ad_unit in allowlist; |now - timestamp| < 1h
```

### 1.4 Policy, caps, tracking

| Rule | Src |
|---|---|
| Rewarded ads (non-interstitial) only after user "affirmatively and unambiguously opts in"; must be skippable/dismissable; declining must not degrade normal use. | [A12] |
| "Clear, accurate and conspicuous disclosure of the action(s) required and reward(s) offered" before each ad; disclose count for multi-ad bundles; random rewards need odds disclosure. | [A12] |
| No direct monetary rewards; non-monetary items OK only if redeemable within the publisher's app/site and **non-transferable**. -> ad-earned coins must never be giftable, transferable or cashable. | [A12] |
| Publisher must deliver promised rewards; must not imply Google verifies them. | [A12] |
| Rewarded interstitial: clear opt-out on intro screen. Max reward length 30 s; VPAID not supported (Ad Manager apps). | [A5][A10] |
| AdMob frequency caps: app-level (interstitial, rewarded, app open) or ad-unit-level; N impressions per minutes/hours/days; changes take up to 24 h; can be slightly exceeded. -> **our server caps are authoritative**, provider caps are a backstop. | [A13] |
| Ad Manager web: line-item frequency caps exist (help links a general article); specifics UNVERIFIED. | [A9] |

Tracking map (brief 10.2): impression = `onAdImpression` / GPT `impressionViewable` (GPT event name UNVERIFIED (model knowledge)); start = `onAdShowedFullScreenContent` / `slotRenderEnded`; completion = `onUserEarnedReward` / `rewardedSlotGranted`; verification = SSV callback; amount/provider/timestamp from SSV params [A1][A4][A9].

### 1.5 VYORA reward flow (decision)

1. Client asks `POST /ads/reward-sessions {placement, seriesId, episodeId}` -> server checks eligibility (episode locked, caps per user/device/IP/region, consent state) -> returns `rewardSessionId` (UUID, TTL 30 min), state `ISSUED`.
2. Client loads ad, sets `ServerSideVerificationOptions(userId: <opaque user UUID>, customData: rewardSessionId)`, shows opt-in screen with explicit reward text, then shows ad.
3. `onUserEarnedReward` -> client reports `CLIENT_REPORTED` (telemetry only) and shows "Verifying..." while polling/WS.
4. SSV callback -> verify -> `VERIFIED` -> in one DB transaction grant (unlock or coin credit with idempotency key `admob:<transaction_id>`) -> `GRANTED`. Unknown/expired session or mismatch -> `REJECTED` (still return 200 so Google stops retrying; log for fraud).
5. Sessions never verified -> `EXPIRED` by sweeper. Web flow identical, but step 4 = web SSV (when confirmed) or, temporarily, `rewardedSlotGranted` + server nonce + elapsed-time >= 7 s + strict caps (D3).

---

## 2. Google Play Billing

### 2.1 Library versions

| PBL | New apps/updates deadline | Extension | Src |
|---|---|---|---|
| 7 | 2026-08-31 | 2026-11-01 (passed) | [G1] |
| 8 | 2027-08-31 | 2027-11-01 | [G1] |
| 9 | 2028-08-31 | 2028-11-01 | [G1] |

- Latest: PBL 9.2.1 (2026-12-08); 9.0.0 released 2026-05-19 (blocked Play Store -> `BILLING_UNAVAILABLE`; `getLinkUri()` nullable; targetSdk 35) [G2].
- PBL 8.0.0 (2025-06-30): "in-app items" renamed one-time products; multiple purchase options/offers for one-time products; `enableAutoServiceReconnection()`; launchBillingFlow sub-response codes; removed `queryPurchaseHistory()`, `querySkuDetailsAsync()`, no-arg `enablePendingPurchases()` [G2].
- Flutter: `in_app_purchase` 3.3.2 (flutter.dev, BSD-3) supports consumables, subscriptions, base plans/offers [G13]; `in_app_purchase_android` 0.5.5 uses PBL 9.1.0 and supports obfuscated profile id (0.5.2) [G14].

### 2.2 Product model

| VYORA item | Play type | Notes | Src |
|---|---|---|---|
| Coin packs | One-time product, consumable | Consume after server credit (`purchases.products:consume` from backend recommended; consume also satisfies acknowledgement). Must consume before re-buy. | [G3] |
| Premium | Subscription product `premium` with base plans `weekly`, `monthly`, `annual` (auto-renewing); offers (free trial 3 days-3 years; intro single/recurring 1-52 periods); offer tags (<=20 chars, <=20 per plan); eligibility: new-customer acquisition, upgrade, developer-determined. Prepaid and installment plans exist (installments only BR/FR/IT/ES). | Weekly billing period availability itself: UNVERIFIED (not listed on fetched page). | [G9][G10] |
| Episode pass (optional later) | One-time non-consumable | Not recommended: unlocks should be coin-based to keep one ledger. | - |

### 2.3 Purchase lifecycle rules

- Flow: show -> launch -> **verify on server** -> grant -> acknowledge/consume [G3].
- Attach `obfuscatedAccountId` (and optionally `obfuscatedProfileId`) at launch: helps fraud detection and attribution; returned in `externalAccountIdentifiers.obfuscatedExternalAccountId` [G3][G5]. Use our per-user billing UUID, never email (INFERENCE from "obfuscated version of the user's login" [G3]).
- **Acknowledge within 3 days** or the user is auto-refunded and entitlement revoked (one-time and initial subscription purchases; renewals need no ack); prepaid plans < 1 week have a shorter window [G3][G8][G9].
- Pending purchases: grant only on PENDING -> PURCHASED [G3].
- Subscription states: Active, Cancelled (access until expiry), In grace period (access), On hold (no access), Paused (no access), Expired [G3].
- Purchase token valid until 60 days after expiration [G8].

### 2.4 RTDN (Pub/Sub) message format

Envelope (push): `{"message":{"attributes":{},"data":"<base64 DeveloperNotification>","messageId":"..."},"subscription":"projects/.../subscriptions/..."}`; dedupe on `messageId` [G4]. Push auth: Pub/Sub sends OIDC JWT in `Authorization: Bearer`; verify signature vs Google certs, `aud`, `email` (push SA), `email_verified`, `iss` [G12]. 2xx = ack [G11]. Topic publisher: `google-play-developer-notifications@system.gserviceaccount.com` [G11].

`DeveloperNotification`: `version`, `packageName`, `eventTimeMillis`, exactly one of `subscriptionNotification | oneTimeProductNotification | voidedPurchaseNotification | pendingRefundReviewNotification | testNotification` [G4].

| Kind | Fields / types | Src |
|---|---|---|
| SubscriptionNotification `{version, notificationType, purchaseToken}` | 1 RECOVERED, 2 RENEWED, 3 CANCELED, 4 PURCHASED, 5 ON_HOLD, 6 IN_GRACE_PERIOD, 7 RESTARTED, 8 PRICE_CHANGE_CONFIRMED (deprecated), 9 DEFERRED, 10 PAUSED, 11 PAUSE_SCHEDULE_CHANGED, 12 REVOKED, 13 EXPIRED, 17 ITEMS_CHANGED, 18 CANCELLATION_SCHEDULED (installments), 19 PRICE_CHANGE_UPDATED, 20 PENDING_PURCHASE_CANCELED, 21 PLAN_TRANSITION_UPDATED, 22 PRICE_STEP_UP_CONSENT_UPDATED (all prefixed `SUBSCRIPTION_`) | [G4] |
| OneTimeProductNotification `{version, notificationType, purchaseToken, sku}` | 1 PURCHASED, 2 CANCELED (purchase or reward canceled/revoked), 3 REWARDED (Play Games Rewards). Sent only if "Get all notifications for subscriptions and one-time products" selected. | [G4][G11] |
| VoidedPurchaseNotification `{purchaseToken, orderId, productType, refundType}` | productType 1 SUBSCRIPTION / 2 ONE_TIME; refundType 1 FULL / 2 QUANTITY_BASED_PARTIAL (multi-quantity; may repeat). Subscription orderId differs per renewal. | [G4] |
| PendingRefundReviewNotification `{pendingRefundToken, orderId, refundReason, obfuscatedAccountId, obfuscatedProfileId}` | Chargeback (reason 7) needing developer suggestion + usage evidence **within 24 h** via `orders.reviewrefund`. | [G4] |

### 2.5 Play Developer API (server)

| Endpoint | Use | Src |
|---|---|---|
| `purchases.subscriptionsv2.get` | Source of truth after every subscription RTDN: `subscriptionState` (PENDING, ACTIVE, IN_GRACE_PERIOD, ON_HOLD, PAUSED, CANCELED, EXPIRED, PENDING_PURCHASE_CANCELED), `lineItems[].expiryTime`, `autoRenewingPlan.autoRenewEnabled`, `offerDetails.basePlanId/offerId/offerTags`, `latestSuccessfulOrderId`, `linkedPurchaseToken`, `acknowledgementState`, `canceledStateContext` (user/system/developer/replacement), `externalAccountIdentifiers`, `testPurchase`. Methods also: `cancel`, `revoke`, `defer`. | [G5][G8] |
| `purchases.subscriptions.acknowledge` | Ack initial subscription purchase from backend. (`purchases.subscriptions.get` is deprecated; other methods still used.) | [G3][G8] |
| `purchases.productsv2.getproductpurchasev2` | One-time purchase: `purchaseStateContext.purchaseState` (PURCHASED/CANCELLED/PENDING), `acknowledgementState`, `productLineItem[].productOfferDetails{quantity, refundableQuantity, consumptionState, offerId, purchaseOptionId}`, `orderId`, `obfuscatedExternalAccountId`, `testPurchaseContext`. | [G6] |
| `purchases.products:acknowledge` / `:consume` | Ack / consume one-time purchases from backend (check `acknowledgementState` / `consumptionState` first). | [G3] |
| `purchases.voidedpurchases.list` | `GET .../applications/{pkg}/purchases/voidedpurchases?startTime&endTime&type=1&includeQuantityBasedPartialRefund=true&maxResults<=1000&token`; **last 30 days only**; quota 6,000/day, 30 per 30 s; fields `purchaseToken, orderId, voidedTimeMillis, voidedSource, voidedReason, voidedQuantity` (enum meanings not on page). Use `type=1` to include subscriptions (keyed by orderId). | [G7] |
| `orders.reviewrefund` | Answer PendingRefundReview within 24 h. | [G4] |
| `orders.refund` | Developer-issued refunds. UNVERIFIED (model knowledge) - not opened. | - |
| Access | Service account linked in Play Console with "View financial data" permission. | [G11] |

### 2.6 Grace, hold, pause, revoke

- Grace period enabled by default on auto-renewing base plans; configurable; user keeps access; recovery during grace does not reset renewal date; "silent grace" minimum 1 day even if set to 0 (state stays ACTIVE) [G8].
- Account hold enabled by default; length = 60 days minus grace; **no access**; up to 48 h extra retries before hold; recovery from hold resets billing date; RTDN `SUBSCRIPTION_ON_HOLD` [G8].
- Revocation (developer revoke or chargeback): revoke entitlement **immediately**; RTDN `SUBSCRIPTION_REVOKED`; resource then shows `SUBSCRIPTION_STATE_EXPIRED` [G8].
- Policy warning: do not remove access while the user is still entitled [G8].

---

## 3. Apple (StoreKit 2, App Store Server API, ASSN V2)

### 3.1 Client

| Item | Fact | Src |
|---|---|---|
| Flutter plugin | `in_app_purchase` uses StoreKit 2 by default on iOS/macOS; `Sk2PurchaseParam`, `SK2Transaction` wrappers; iOS 13+. Whether `PurchaseParam.applicationUserName` maps to SK2 `appAccountToken`: UNVERIFIED -> spike before implementation. | [G13] |
| `appAccountToken` | `Product.PurchaseOption.appAccountToken(UUID)`; echoed as `Transaction.appAccountToken`. Server can set/replace it later with **Set App Account Token** (`PUT /inApps/v1/transactions/{originalTransactionId}/appAccountToken`, API v1.16; applies to current and future renewals; not for Family Sharing). | [AP16][AP15] |
| `finish()` | Call only after content delivered/service enabled. Unfinished transactions re-surface via `Transaction.unfinished`. | [AP18] |
| Consumable history | Finished consumables are not returned by `Transaction.all` unless refunded/revoked, unless Info.plist `SKIncludeConsumableInAppPurchaseHistory=true` (iOS 18+); Apple advises server-side reconciliation by `Transaction.id`. | [AP17] |
| Product types | Consumable (coins), non-consumable, non-renewing, auto-renewable (premium; group with weekly/monthly/annual). Subscriptions >= 7 days and must work on all the user's devices. | [AP11][P1] |

### 3.2 App Store Server API (backend)

Base: prod `https://api.storekit.apple.com`, sandbox `https://api.storekit-sandbox.apple.com`; `Authorization: Bearer <JWT>` signed with an App Store Connect in-app purchase key [AP11][AP10]. JWT claims (ES256, `iss`, `iat`, `exp`, `aud=appstoreconnect-v1`, `bid`): UNVERIFIED (model knowledge). Call in the environment that created the transaction; on 4040010 retry sandbox [AP10].

| Endpoint | Method/path | Notes | Src |
|---|---|---|---|
| Get Transaction Info | `GET /inApps/v1/transactions/{transactionId}` | All product types incl. finished consumables; 429 rate limit | [AP11] |
| Get Transaction History v2 | `GET /inApps/v2/history/{anyTransactionId}?revision&startDate&endDate&productId&productType&sort&revoked&subscriptionGroupIdentifier&inAppOwnershipType` | Includes consumables, refunded/revoked; pages of 20 via `revision` | [AP12] |
| Get All Subscription Statuses | `GET /inApps/v1/subscriptions/{transactionId}` | Path UNVERIFIED (model knowledge); status 1 Active, 2 Expired, 3 Billing retry, 4 Grace, 5 Revoked | [AP20] |
| Send Consumption Information | `PUT /inApps/v2/transactions/consumption/{transactionId}` | Only after `CONSUMPTION_REQUEST`, **only with valid opt-in customer consent**, within **12 h**; 202 on success | [AP13] |
| Get Notification History | `POST /inApps/v1/notifications/history?paginationToken=` | 180 days prod / 30 days sandbox; 20 per page | [AP14] |
| Set App Account Token | `PUT /inApps/v1/transactions/{originalTransactionId}/appAccountToken` | see 3.1 | [AP15] |
| Others listed | Get Refund History v2, Extend Renewal Date(s), Look Up Order ID, Request Test Notification, Get App Transaction Info, Finish Transaction | paths UNVERIFIED (model knowledge) | [AP10] |

### 3.3 App Store Server Notifications V2

- Transport: HTTP POST `{"signedPayload":"<JWS>"}`; V1 deprecated [AP21].
- Response: 200-206 = success; 40x/50x -> retry **5 times at 1, 12, 24, 48, 72 h** (V2, production only; sandbox single attempt). Missed -> Get Notification History / Get Transaction History / Get All Subscription Statuses [AP5].
- `responseBodyV2DecodedPayload`: `notificationType`, `subtype`, `notificationUUID` (dedupe key), `version "2.0"`, `signedDate`, one of `data | summary | externalPurchaseToken | appData | unclaimInfo` [AP3].
- `data`: `appAppleId` (absent in sandbox), `bundleId`, `bundleVersion`, `environment`, `signedTransactionInfo` (JWS), `signedRenewalInfo` (JWS, subs only), `status` (subs only), `consumptionRequestReason` (CONSUMPTION_REQUEST only) [AP4].
- Signature verification: JWS (RFC 7515), 3 base64url parts [AP6]. Header `x5c` = [leaf, Apple intermediate with WWDR extension OID `1.2.840.113635.100.6.2.1`, Apple root] [AP7]. Root download: Apple Root CA - G3 at `https://www.apple.com/certificateauthority/AppleRootCA-G3.cer` [AP8]. `alg=ES256`, G3 being the anchor, and leaf OID `1.2.840.113635.100.6.11.1`: UNVERIFIED (model knowledge). **Use `SignedDataVerifier(appleRootCAs, enableOnlineChecks, environment, bundleId, appAppleId).verifyAndDecodeNotification()`** from `@apple/app-store-server-library` (Node 22+, MIT, Apple Inc.) and verify nested `signedTransactionInfo`/`signedRenewalInfo` with the same verifier [AP9].

| notificationType | Subtypes | Meaning | Src |
|---|---|---|---|
| SUBSCRIBED | INITIAL_BUY, RESUBSCRIBE | New / resubscribe | [AP1][AP2] |
| DID_RENEW | (none), BILLING_RECOVERY | Renewed / recovered from billing retry | [AP1][AP2] |
| DID_CHANGE_RENEWAL_STATUS | AUTO_RENEW_ENABLED, AUTO_RENEW_DISABLED | Cancel / uncancel (also disabled after refund request) | [AP1][AP2] |
| DID_CHANGE_RENEWAL_PREF | UPGRADE (immediate), DOWNGRADE (next renewal), INCREASE/DECREASE_QUANTITY | Plan change | [AP1][AP2] |
| DID_FAIL_TO_RENEW | GRACE_PERIOD, (none) | Billing retry; with grace keep access | [AP1][AP2] |
| GRACE_PERIOD_EXPIRED | - | Grace ended; revoke while Apple keeps retrying | [AP1] |
| EXPIRED | VOLUNTARY, BILLING_RETRY, PRICE_INCREASE, PRODUCT_NOT_FOR_SALE | Expired | [AP1][AP2] |
| OFFER_REDEEMED | UPGRADE, DOWNGRADE | Offer redeemed by active subscriber | [AP1][AP2] |
| ONE_TIME_CHARGE | - | Consumable / non-consumable / non-renewing purchase | [AP1] |
| REFUND | SEATS | Refund completed (transaction has `revocationDate`) | [AP1][AP2] |
| REFUND_DECLINED | - | Refund request declined | [AP1] |
| REFUND_REVERSED | - | Refund reversed after dispute -> reinstate | [AP1] |
| CONSUMPTION_REQUEST | - | Refund requested; send consumption data (consent) within 12 h | [AP1][AP13] |
| REVOKE | - | Lost access via Family Sharing/group/refund | [AP1] |
| RENEWAL_EXTENDED / RENEWAL_EXTENSION | SUMMARY, FAILURE | Renewal date extended (single / bulk) | [AP1][AP2] |
| PRICE_INCREASE | PENDING, ACCEPTED | Price increase consent | [AP1][AP2] |
| RESCIND_CONSENT | - | Parent withdrew consent for child | [AP1] |
| TEST | - | Test | [AP1] |
| EXTERNAL_PURCHASE_TOKEN | CREATED, ACTIVE_TOKEN_REMINDER, UNREPORTED | External Purchase/MarketplaceKit only | [AP1][AP2] |
| METADATA_UPDATE, MIGRATION, PRICE_CHANGE | - | Advanced Commerce API only (n/a) | [AP1] |
| UNCLAIM_SEATS | - | Group seats (n/a) | [AP1] |

- Billing Grace Period: 3, 16 or 28 days app-wide (weekly capped at 6 days); "All renewals" vs "Only paid to paid"; edits take up to 24 h [AP19]. Billing retry total length (commonly 60 days): UNVERIFIED (not on page).

---

## 4. RevenueCat

| Aspect | Fact | Src |
|---|---|---|
| Adds | Cross-store receipt validation, normalized subscriber state, webhooks, web billing (RevenueCat Billing on Stripe, Stripe Billing, Paddle), Flutter SDK incl. web, paywalls (iOS/Android only). | [R5][R4 UNVERIFIED (search snippet)] |
| SDK | `purchases_flutter` 12.3.0, MIT, Android/iOS/macOS/web. | [R5] |
| Pricing | $0 below $2.5K monthly tracked revenue; **1% of MTR** above (Pro, all features); Enterprise negotiated. Web billing on Stripe additionally pays Stripe fees (2.9%+30c, Stripe Billing 0.7%) - UNVERIFIED (search snippet). | [R1][R4] |
| Webhook events | INITIAL_PURCHASE, RENEWAL, CANCELLATION (cancel_reason UNSUBSCRIBE, BILLING_ERROR, DEVELOPER_INITIATED, PRICE_INCREASE, CUSTOMER_SUPPORT=refund, UNKNOWN), UNCANCELLATION, NON_RENEWING_PURCHASE, SUBSCRIPTION_PAUSED, EXPIRATION, BILLING_ISSUE, PRODUCT_CHANGE, TRANSFER, SUBSCRIPTION_EXTENDED, TEMPORARY_ENTITLEMENT_GRANT, REFUND_REVERSED, INVOICE_ISSUANCE, VIRTUAL_CURRENCY_TRANSACTION, TEST, others. Refund = CANCELLATION + CUSTOMER_SUPPORT with negative price. | [R2] |
| Webhook auth | Static `Authorization` header (dashboard) + optional HMAC-SHA256 `X-RevenueCat-Webhook-Signature: t=..,v1=..` over `<t>.<raw body>`; 200 required; 60 s timeout; 5 retries (~2.5/5/10/20/40 min); at-least-once, dedupe on event `id`; recommends calling `GET /subscribers` after any webhook; webhooks on Pro plan. | [R3] |

**Recommendation: do not use now** (D8). Reconsider if (a) mobile team capacity is short before launch, or (b) we want hosted paywall experiments. Cost example: $200K MTR -> ~$2K/month (1%) [R1]. Our `BillingProvider` interface makes RC a drop-in adapter (map its events with the matrix in section 8).

---

## 5. Stripe (web)

| Topic | Fact | Src |
|---|---|---|
| Integration choice | Checkout Sessions API powers Payment Links, full-page Checkout (recommended), embedded form and Elements; lower-level Payment Intents + Elements means you build tax/discount/currency yourself. | [S3] |
| Merchant of record option | **Stripe Managed Payments**: Stripe is MoR; handles sales tax/VAT/GST in 80+ countries, fraud, disputes, transaction support; supports subscriptions via Billing; only Checkout and Payment Links (not Elements with Checkout Sessions, not Payment Intents, no Connect); eligible products include streamed audio-visual works (e.g. `txcd_10402200` subscription, `txcd_10402000` non-subscription limited rights); business must be in supported locations (US, CA, EU/EEA list, GB, CH, NO, AU, HK, JP, SG); buyers in 195+ countries except restricted list. Fee 3.5% per successful transaction (whether on top of card fees: UNVERIFIED). | [S9][S10][S8] |
| Pricing | US cards 2.9% + $0.30; Billing 0.7% of subscription volume; Managed Payments 3.5%. Dispute fee: not on page (UNVERIFIED). | [S8] |
| Stripe Tax | Tax Basic: 0.5%/txn (no-code: Checkout, Billing, Invoicing, Payment Links) or $0.50/txn API (10 calc calls) where registered; registrations/filings not included; Tax Complete from $90/month. | [S4] |
| Webhook verification | `Stripe-Signature: t=..,v1=..[,v0=..,secret=..,destination=..,payload=..]`; HMAC-SHA256 of `"{t}.{raw body}"` with endpoint `whsec_` secret; ignore everything except `t` and `v1`; constant-time compare; library default tolerance 5 min (never 0); raw body required; IP allowlist recommended; up to 16 event destinations. | [S1] |
| Delivery | Live: retries up to 3 days with backoff; sandbox 3 times over hours; manual resend 15 d (Dashboard) / 30 d (CLI); **no ordering guarantee; don't use `created` for ordering; dedupe by event id**; return 2xx before heavy work; process via async queue. | [S1] |
| Subscription events | `customer.subscription.created/updated/deleted/paused/resumed/trial_will_end`, `invoice.created/finalized/finalization_failed/paid/payment_failed/payment_action_required/upcoming/updated`, `entitlements.active_entitlement_summary.updated`. Provision on `invoice.paid` **after re-fetching subscription and confirming `status=active`**. | [S2] |
| Statuses | `trialing`, `active`, `incomplete` (23 h to pay), `incomplete_expired`, `past_due` (retries per Smart Retries settings), `canceled` (terminal), `unpaid` (revoke access), `paused`. | [S2] |
| Refunds | `refund.created` (minimum to listen), `refund.updated`, `refund.failed`, `charge.refunded` (incl. partial); refunds can fail (e.g. `insufficient_funds` after 45 d pending, `expired_or_canceled_card`); processing fees not returned. | [S7] |
| Disputes | `charge.dispute.created` (Dispute has `charge`, nullable `payment_intent`), `charge.dispute.funds_reinstated`, `radar.early_fraud_warning.created`; statuses `warning_needs_response`, `warning_under_review`, `warning_closed`, `needs_response`, won/lost; respond usually 7-21 days; filing window usually 120 days. `charge.dispute.updated`, `charge.dispute.closed`, `charge.dispute.funds_withdrawn` event names: UNVERIFIED (model knowledge). | [S2][S5][S6][S7] |
| Map refund/dispute to subscription | API >= 2025-03-31.basil: PaymentIntent -> list InvoicePayments -> invoice `parent.subscription_details.subscription`. | [S2] |

---

## 6. Platform policy

### 6.1 Apple App Review Guidelines (current page, fetched 2026-12-16)

| Rule | Text / effect | Src |
|---|---|---|
| 3.1.1 | Unlocking features/functionality (subscriptions, in-game currencies, premium content) **must use IAP**; no own unlock mechanisms. | [P1] |
| 3.1.1 coins | "Any credits or in-game currencies purchased via in-app purchase may not expire"; provide restore for restorable IAPs. | [P1] |
| 3.1.1 / 3.1.1(a) steering | Outside the **United States storefront**, apps/metadata may not include buttons, external links or other CTAs to non-IAP purchasing, except with a StoreKit External Purchase Link entitlement in specific regions. In the US storefront the entitlement is not required to include such buttons/links. | [P1] |
| 3.1.2 | Auto-renewable subs: ongoing value; period >= 7 days; available on all the user's devices; may include consumable credits. | [P1] |
| 3.1.3 intro | Apps in 3.1.3 may not encourage non-IAP purchase in-app except US storefront and 3.1.1(a)/3.1.3(a); out-of-app communications to users allowed. | [P1] |
| 3.1.3(a) Reader | Video is a reader category; reader apps may let users access previously purchased content; External Link Account Entitlement (not required in US). VYORA sells IAP coins/unlocks so we treat it as a normal IAP app, not reader-only (INFERENCE). | [P1] |
| **3.1.3(b) Multiplatform** | Apps may let users access content, subscriptions or features acquired on other platforms or the web, "including consumable items in multi-platform games, provided those items are also available as in-app purchases within the app". -> **Web-bought coins and web Premium may unlock content in the iOS app, provided coins and Premium are also sold via IAP in the app.** | [P1] |
| Small Business Program | 15% commission if <= $1M proceeds prior calendar year (or new). Standard 30% and 15% for subscriptions after year one: UNVERIFIED (model knowledge). | [P12] |

US anti-steering litigation (Epic v. Apple):
- Ninth Circuit (2025-12-11) upheld the contempt finding and the bar on Apple's post-injunction link restrictions, but vacated the blanket zero-commission ban; Apple may charge only a commission tied to costs "genuinely and reasonably necessary" for coordinating external links (plus limited IP compensation per secondary sources); may require IAP to be shown as prominently as link-outs. Until the district court approves a rate, no commission on US link-out purchases [P3].
- Rehearing denied 2026-03-30; **cert granted 2026-06-30 (limited to Q1: contempt standard)**; Apple's stay of district-court remand denied 2026-08-13; **oral argument 2027-01-11**; no decision yet [P4][P5].
- Apple reportedly proposed up to 15% (10% for some programs/renewals) on remand: UNVERIFIED (search snippet) [P6].
- Consequence: US web link-out is legal today at 0% Apple commission but the rate can change in 2027. Build it behind a per-storefront flag; do not make unit economics depend on it.

EU (DMA) - unified terms effective **2026-10-01** (DPLA updated 2026-08-18): in-app alternative PSP allowed (Apple commission 20% / 10%), out-of-app offers with actionable link (store services commission 15% / 10% on sales within 7 days of tap), Apple IAP 26% / 15% (Small Business, Video Partner, subs after year one); choice locked 12 months; parental gates for minors (no out-of-app offers under 13 or in Kids category); CTC 5% applies to alternative marketplaces/web distribution. Page also says IAF/SSF "eliminated" yet lists a store services commission - inconsistency to confirm [P2].

### 6.2 Google Play Payments policy

| Rule | Src |
|---|---|
| In-app sale of digital items incl. **virtual currencies**, subscriptions (incl. video), ad-free versions must use Google Play billing (Sec. 2). | [P7][P8] |
| Sec. 4: no leading users to other payment methods (links, buttons, webviews, language) except Sec. 3/8/9 programs. | [P7][P8] |
| Sec. 5: "In-app virtual currencies must only be used within the app or game title for which they were purchased." -> Play-bought coins spendable on VYORA web is a grey zone (same title, other surface); keep coin lots tagged by origin so we can restrict if required. | [P7] |
| Consumption-only apps may let users access content paid elsewhere and may describe (not link) options. Hybrid apps (sell in-app AND honour web purchases): not addressed in fetched text -> UNVERIFIED; common industry practice (model knowledge). | [P8] |
| Points awarded/given free (e.g. ad rewards, bonuses) do not require Play billing. | [P8] |
| US: opt-in **alternative billing** program (in lieu of or alongside Play billing; report transactions within 24 h via APIs; fees reported/paid from 2026-10-01; "new install" cohort = on/after 2026-06-30) and **external content links** program (download fee deadline moved to 2027-02-01 - search snippet). | [P9][P10 UNVERIFIED (search snippet)] |
| EEA/UK: "billing choice program" (alternative billing or links, developer-designed choice screen) available globally for developers serving UK/EEA; more markets later. Legacy "User Choice Billing" pilot status: UNVERIFIED. | [P11] |

### 6.3 Can a web purchase unlock content in the apps?

| Purchase made on | iOS app | Android app | Notes |
|---|---|---|---|
| Web (Stripe) Premium | Yes, if Premium also sold via IAP in app [P1 3.1.3(b)] | Likely yes (UNVERIFIED for hybrid apps) [P8] | No in-app steering except US storefront (Apple) / enrolled programs (Google). |
| Web (Stripe) coins | Yes, if coins also sold via IAP [P1] | Likely yes (UNVERIFIED) | Coins remain one wallet; lots tagged by origin. |
| iOS IAP | - | Yes (our backend grants) | Subscription managed only in App Store; show "Manage in App Store". |
| Play | Yes | - | Play coins: Sec. 5 caution [P7]. |

### 6.4 Fee snapshot (for business model; verify before pricing)

| Channel | Fee | Src |
|---|---|---|
| Apple IAP | 15% Small Business (<= $1M); standard 30% / subs 15% after yr 1 UNVERIFIED | [P12] |
| Apple EU (from 2026-10-01) | IAP 26%/15%; alt PSP 20%/10%; link-out 15%/10% | [P2] |
| Apple US link-out | 0% until district court sets a rate (subject to SCOTUS 2027) | [P3][P4] |
| Google Play (US/UK/EEA from 2026-06-30) | Service fee 10% on first $1M/yr and on all auto-renewing subs; other txns 20% (new installs) / 25% (existing) standard (US alt-billing table); +5% billing fee when Google Play billing is used; other markets "later" | [P11][P9] |
| Stripe | 2.9% + $0.30 (US cards); Billing +0.7%; Tax 0.5%; Managed Payments 3.5% | [S8][S4] |
| RevenueCat (not adopted) | 1% of MTR above $2.5K | [R1] |

---

## 7. Recommended provider-independent entitlement design

### 7.1 Principles
1. **Access checks read only our tables** (`entitlement`, `episode_unlock`, `coin_wallet`), never a provider API at request time.
2. **Webhooks are signals; providers' APIs are truth.** On every subscription event re-fetch (Google `subscriptionsv2.get`, Apple Get All Subscription Statuses / Transaction Info, Stripe retrieve subscription) and converge state (idempotent, order-independent).
3. **Exactly-once effects** via unique keys: `(provider, provider_event_id)` on inbox; `(provider, provider_txn_id)` on purchases; ledger `idempotency_key` unique; `ad_reward.ssv_transaction_id` unique.
4. All balance/entitlement mutations in one SERIALIZABLE (or row-locked `SELECT ... FOR UPDATE` on wallet) DB transaction with optimistic `version` on subscription rows.
5. Environment isolation: sandbox/test events never touch production users (Apple `environment`, Google `testPurchase`/`testPurchaseContext`, Stripe `livemode`).

### 7.2 Core tables (PostgreSQL)

| Table | Key columns |
|---|---|
| `billing_identity` | `user_id`, `billing_uuid` (UUIDv4; = Apple appAccountToken = Google obfuscatedAccountId), `stripe_customer_id` |
| `provider_event_inbox` | `id`, `provider` (apple, google, stripe, admob, gam_web, revenuecat), `provider_event_id` (notificationUUID / Pub/Sub messageId / Stripe evt id / SSV transaction_id), `received_at`, `signature_ok`, `environment`, `payload_encrypted`, `status` (received, processed, ignored, failed), `attempts`, `error` - UNIQUE(provider, provider_event_id) |
| `catalog_product` | internal `product_id`, type (coin_pack, subscription_plan), coins, plan_period, per-provider SKUs (apple productId, google productId/basePlanId/offerId, stripe price id), region availability, active |
| `purchase` | `id`, `user_id`, `provider`, `provider_txn_id` (Apple transactionId / Google orderId / Stripe payment_intent or invoice id), `provider_ref` (Apple originalTransactionId / Google purchaseToken / Stripe subscription id), `product_id`, `quantity`, `amount_minor`, `currency`, `status` (pending, completed, refunded, partially_refunded, chargeback_open, chargeback_lost, reversed, canceled), `environment`, timestamps - UNIQUE(provider, provider_txn_id) |
| `subscription` | `id`, `user_id`, `provider`, `provider_ref`, `superseded_by` (Google linkedPurchaseToken chain), `plan_id`, `status` (see 7.3), `auto_renew`, `current_period_end`, `grace_until`, `cancel_reason`, `last_synced_at`, `version` |
| `entitlement` | `user_id`, `key` (premium, ad_free, premium_series, early_access, hq_playback), `source_type` (subscription, promo, admin, purchase), `source_id`, `starts_at`, `ends_at`, `state` (active, grace, suspended, revoked, expired) |
| `coin_lot` | `id`, `user_id`, `origin` (iap_apple, play, stripe, ad_reward, daily_bonus, task, referral, promo, admin), `is_paid`, `purchase_id`, `amount`, `remaining`, `expires_at` (NULL for paid), `created_at` |
| `coin_ledger` (append-only) | brief 10.1 fields: `txn_id`, `user_id`, `type` (credit, debit, reversal, expiry, clawback), `amount`, `currency`='COIN', `balance_before`, `balance_after`, `source`, `lot_id`, `ref` (purchase/unlock/ad_reward id), `idempotency_key` UNIQUE, `verification_state` (verified, provisional, rejected), `created_at` |
| `episode_unlock` | `user_id`, `episode_id`, `method` (coins, ad, promo, admin), `ref`, `created_at` - UNIQUE(user_id, episode_id). Premium access is computed, not stored. |
| `ad_reward` | `reward_session_id`, `user_id`, `platform`, `provider`, `ad_unit`, `placement`, `target_episode_id`, `state` (issued, client_reported, verified, granted, rejected, expired), `ssv_transaction_id` UNIQUE, `reward_amount`, `reward_item`, `impression_at`, `started_at`, `completed_at`, `verified_at` |
| `coin_debt` | `user_id`, `amount`, `cause_purchase_id` - for refunds of already-spent paid coins (no negative balances) |

### 7.3 Subscription state machine (internal)

`PENDING -> ACTIVE <-> CANCELED_PENDING_EXPIRY`; `ACTIVE -> GRACE -> (ACTIVE | ON_HOLD)`; `ON_HOLD -> (ACTIVE | EXPIRED)`; `ACTIVE -> PAUSED -> ACTIVE`; any -> `REVOKED` (refund/chargeback); `CANCELED_PENDING_EXPIRY -> EXPIRED`; `REVOKED -> ACTIVE` only via REFUND_REVERSED / dispute won.
Entitlement mapping: ACTIVE, CANCELED_PENDING_EXPIRY, GRACE -> `premium` active (ends_at = period end or grace_until); ON_HOLD, PAUSED -> suspended; EXPIRED, REVOKED -> ended. One user may hold subs on several providers; effective premium = union. Purchase UIs hide plans when any provider sub is active ("Manage in <store>") to prevent double billing.

### 7.4 Coin rules
- Spend order: expiring promo/earned lots first, then paid lots FIFO (finance to confirm - affects revenue recognition).
- Unlock = one transaction: lock wallet row -> check balance -> debit lots -> insert `episode_unlock` (unique) -> ledger rows; idempotency key from client (`unlock:<user>:<episode>`), so double-tap and concurrent devices cannot double-spend.
- Refund/void of a coin purchase: debit `remaining` of that lot (clawback); shortfall -> `coin_debt` (blocks future coin spends until repaid by new credits); unlocked episodes kept; abuse threshold -> account review.
- Ad-earned and promo coins: non-transferable, non-cashable (AdMob policy [A12]); paid IAP coins never expire [P1].

### 7.5 Processing pipeline
`HTTP handler (verify signature/JWT/ECDSA) -> insert inbox (dedupe) -> 2xx -> queue (BullMQ/pg-boss) -> worker: re-fetch provider truth -> normalize to InternalBillingEvent -> apply transition (tx) -> recompute entitlements -> outbox domain events (EntitlementChanged, WalletChanged) -> push/WS to clients -> audit log`. Ack/consume/finish happen **after** the grant commits (Google ack/consume within 3 days [G3]; client calls `finish()` once server confirms [AP18]).

---

## 8. Webhook / event matrix (provider event -> internal transition)

Legend: Sub = subscription state (7.3); Ent = premium entitlement; Led = coin ledger.

| Internal event | Apple ASSN V2 | Google RTDN | Stripe | RevenueCat (if ever used) | Internal effect |
|---|---|---|---|---|---|
| COIN_PURCHASE_PENDING | (Ask to Buy; client `pending`) | client PENDING; productsv2 `PENDING` | `checkout.session.completed` with unpaid async method / `payment_intent.processing` (UNVERIFIED (model knowledge)) | - | purchase=pending; no grant |
| COIN_PURCHASE_COMPLETED | ONE_TIME_CHARGE (+ verified client JWS) | ONE_TIME_PRODUCT_PURCHASED (1) -> productsv2 PURCHASED | `checkout.session.completed` (paid) / `payment_intent.succeeded` | NON_RENEWING_PURCHASE | purchase=completed; Led credit paid lot; then Google consume / Apple finish |
| COIN_PURCHASE_CANCELED (pending dropped) | - | ONE_TIME_PRODUCT_CANCELED (2) while pending | `checkout.session.expired` (UNVERIFIED) | - | purchase=canceled |
| SUB_STARTED | SUBSCRIBED/INITIAL_BUY, RESUBSCRIBE | SUBSCRIPTION_PURCHASED (4) -> ack <=3 d | `customer.subscription.created` + `invoice.paid` (status active/trialing) | INITIAL_PURCHASE | Sub=ACTIVE; Ent active to period end |
| SUB_RENEWED | DID_RENEW (no subtype) | SUBSCRIPTION_RENEWED (2) | `invoice.paid` (+`customer.subscription.updated`) | RENEWAL | extend period_end; Ent extended |
| SUB_CANCELED (auto-renew off) | DID_CHANGE_RENEWAL_STATUS/AUTO_RENEW_DISABLED | SUBSCRIPTION_CANCELED (3) (state CANCELED, check canceledStateContext) | `customer.subscription.updated` cancel_at_period_end=true | CANCELLATION (UNSUBSCRIBE) | Sub=CANCELED_PENDING_EXPIRY; access kept to period end |
| SUB_UNCANCELED | AUTO_RENEW_ENABLED | SUBSCRIPTION_RESTARTED (7) | `customer.subscription.updated` cancel_at_period_end=false | UNCANCELLATION | Sub=ACTIVE |
| PAYMENT_FAILED_GRACE | DID_FAIL_TO_RENEW/GRACE_PERIOD | SUBSCRIPTION_IN_GRACE_PERIOD (6) | `invoice.payment_failed` -> `past_due` (internal grace N days) | BILLING_ISSUE (grace_period_expiration_at_ms) | Sub=GRACE; Ent active until grace_until; notify "fix payment" |
| PAYMENT_FAILED_NO_ACCESS | DID_FAIL_TO_RENEW (no subtype) or GRACE_PERIOD_EXPIRED | SUBSCRIPTION_ON_HOLD (5) | internal grace timer elapsed while `past_due`, or `unpaid` | BILLING_ISSUE then EXPIRATION(BILLING_ERROR) | Sub=ON_HOLD; Ent suspended |
| SUB_RECOVERED | DID_RENEW/BILLING_RECOVERY | SUBSCRIPTION_RECOVERED (1) | `invoice.paid` -> active | RENEWAL | Sub=ACTIVE; Ent restored (new period) |
| SUB_PAUSED / RESUMED | n/a | SUBSCRIPTION_PAUSED (10), PAUSE_SCHEDULE_CHANGED (11); resume = RECOVERED (1) | `customer.subscription.paused` / `.resumed` | SUBSCRIPTION_PAUSED (don't revoke on event) | Sub=PAUSED (Ent suspended at pause start) / ACTIVE |
| SUB_PLAN_CHANGED | DID_CHANGE_RENEWAL_PREF (UPGRADE now / DOWNGRADE at renewal), OFFER_REDEEMED | PURCHASED (4) with `linkedPurchaseToken` (mark old token superseded, do NOT revoke user), ITEMS_CHANGED (17), PLAN_TRANSITION_UPDATED (21) | `customer.subscription.updated` (items) | PRODUCT_CHANGE | update plan_id / pending plan |
| SUB_EXTENDED | RENEWAL_EXTENDED | SUBSCRIPTION_DEFERRED (9) | (admin trial/period change) `customer.subscription.updated` | SUBSCRIPTION_EXTENDED | period_end moved |
| PRICE_CHANGE_NOTICE | PRICE_INCREASE (PENDING/ACCEPTED) | PRICE_CHANGE_UPDATED (19), PRICE_STEP_UP_CONSENT_UPDATED (22) | `invoice.upcoming` (notice) | PRICE_INCREASE_CONSENT_* | notify only |
| SUB_EXPIRED | EXPIRED (VOLUNTARY, BILLING_RETRY, PRICE_INCREASE, PRODUCT_NOT_FOR_SALE) | SUBSCRIPTION_EXPIRED (13) | `customer.subscription.deleted` (status canceled) | EXPIRATION | Sub=EXPIRED; Ent ended |
| REFUND_REQUESTED | CONSUMPTION_REQUEST (reply <=12 h only if user consented) | PendingRefundReviewNotification (chargeback; reply <=24 h via ReviewRefund) | `radar.early_fraud_warning.created` | - | flag; send usage evidence (watch logs); no access change |
| REFUND_DECLINED | REFUND_DECLINED | - | - | - | log |
| SUB_REFUNDED / REVOKED | REFUND (signedTransactionInfo.revocationDate) ; REVOKE (family/group) | SUBSCRIPTION_REVOKED (12); voided productType=1 | `charge.refunded` / `refund.created` on sub invoice (we decide: cancel sub immediately) | CANCELLATION (CUSTOMER_SUPPORT) | Sub=REVOKED; Ent revoked immediately [G8] |
| COIN_REFUNDED | REFUND (consumable) | voided productType=2 (refundType 1 full / 2 quantity-partial; check `refundableQuantity`) | `charge.refunded` / `refund.created` | CANCELLATION (CUSTOMER_SUPPORT) on non-renewing | purchase=refunded/partially_refunded; Led clawback of lot remaining; shortfall -> coin_debt |
| REFUND_FAILED | - | - | `refund.failed` | - | purchase back to completed? -> support queue (manual) |
| REFUND_REVERSED | REFUND_REVERSED | (none documented) | `charge.dispute.funds_reinstated` | REFUND_REVERSED | restore Sub/Ent; re-credit lot net of coin_debt |
| CHARGEBACK_OPENED | (Apple handles; surfaces as REFUND) | voided (voidedReason chargeback, enum UNVERIFIED) / PendingRefundReview | `charge.dispute.created` (+`funds_withdrawn` UNVERIFIED) | CANCELLATION | purchase=chargeback_open; Ent suspended; paid-lot spending frozen; evidence workflow |
| CHARGEBACK_WON | - | - | `charge.dispute.closed` status=won (UNVERIFIED name) / `funds_reinstated` | REFUND_REVERSED | restore |
| CHARGEBACK_LOST | - | - | `charge.dispute.closed` status=lost (UNVERIFIED name) | - | purchase=chargeback_lost; Sub=REVOKED; risk flag |
| PAYMENT_ACTION_REQUIRED | - | - | `invoice.payment_action_required` | - | notify user (3DS) |
| TRIAL_ENDING | - | - | `customer.subscription.trial_will_end` (3 d before) | - | notify |
| CONSENT_RESCINDED | RESCIND_CONSENT | - | - | - | restrict child account, compliance review |
| TEST | TEST | testNotification | CLI `stripe trigger` | TEST | log only |
| AD_REWARD_VERIFIED | - | - | - | - | AdMob/Ad Manager SSV callback (verified ECDSA, unique transaction_id, session match) -> ad_reward=granted; Led credit ad lot or episode_unlock(method=ad) |
| AD_REWARD_CLIENT_ONLY | - | - | - | - | `onUserEarnedReward` / GPT `rewardedSlotGranted` -> client_reported only (web: grant per D3 interim rules) |

Sources for matrix rows: Apple [AP1][AP2][AP13]; Google [G4][G5][G8]; Stripe [S1][S2][S5][S7]; RevenueCat [R2]; AdMob [A1][A9].

---

## 9. Operations checklist

- Endpoints: `/webhooks/apple/{prod|sandbox}`, `/webhooks/google/rtdn`, `/webhooks/stripe`, `/ads/ssv/admob`, `/ads/ssv/gam-web` - each with its own verifier, raw-body capture, 2xx within ~1 s.
- Secrets in a vault: Apple IAP key (.p8), Google service account JSON, Stripe `whsec_` per endpoint (roll with 7-day overlap [S1]), Pub/Sub push audience.
- Jobs: grace/on-hold timers (Stripe internal grace), SSV session sweeper, nightly reconciliation (Google voidedpurchases 30 d [G7], Apple notification history [AP14], Stripe re-fetch of `past_due`/`active` subs), key cache refresh (AdMob <= 24 h [A1]).
- Super Admin: view raw provider events, replay a stuck inbox item, manual grant/revoke with reason (ledger `source=admin`), refund lookup.
- Tests: Apple sandbox + Request Test Notification; Play license testers + Play Billing Lab; Stripe test clocks/CLI; AdMob test ad units [A4][A8].

## 10. Open items needing verification (engineering spikes)
1. Ad Manager web SSV callback format/signature and user binding (D3) - capture a real callback.
2. Flutter `in_app_purchase` mapping of `applicationUserName` -> SK2 `appAccountToken` / Play `obfuscatedAccountId`.
3. Google `voidedSource`/`voidedReason` enum meanings.
4. Apple Get All Subscription Statuses path and JWT claim set (model knowledge only).
5. Play weekly base-plan billing period availability.

---

## 11. Sources (opened 2026-12-16 unless labelled)

Ads: [A1] https://developers.google.com/admob/android/ssv · [A2] https://developers.google.com/publisher-tag/samples/display-rewarded-ad · [A3] https://developers.google.com/publisher-tag/reference · [A4] https://developers.google.com/admob/flutter/rewarded · [A5] https://developers.google.com/admob/flutter/rewarded-interstitial · [A6] https://developers.google.com/admob/flutter/ssv · [A7] https://developers.google.com/ad-manager/mobile-ads-sdk/unity/ssv · [A8] https://developers.google.com/ad-manager/mobile-ads-sdk/flutter/rewarded · [A9] https://support.google.com/admanager/answer/9116812 · [A10] https://support.google.com/admanager/answer/7386053 · [A11] https://support.google.com/admob/answer/9603226 · [A12] https://support.google.com/admob/answer/7313578 · [A13] https://support.google.com/admob/answer/6244508 · [A14] https://pub.dev/packages/google_mobile_ads · [A15] https://pub.dev/documentation/google_mobile_ads/latest/google_mobile_ads/ServerSideVerificationOptions-class.html · [A16] https://gstatic.com/admob/reward/verifier-keys.json
("Waiting for the verified server-side callback is better when reward validity is critical" - from search summary of the AdMob SSV pages [A1]; UNVERIFIED (search snippet) as a verbatim quote.)

Google Play: [G1] https://developer.android.com/google/play/billing/deprecation-faq · [G2] https://developer.android.com/google/play/billing/release-notes · [G3] https://developer.android.com/google/play/billing/integrate · [G4] https://developer.android.com/google/play/billing/rtdn-reference · [G5] https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.subscriptionsv2 · [G6] https://developers.google.com/android-publisher/api-ref/rest/v3/purchases.productsv2 · [G7] https://developers.google.com/android-publisher/voided-purchases · [G8] https://developer.android.com/google/play/billing/lifecycle/subscriptions · [G9] https://developer.android.com/google/play/billing/subscriptions · [G10] https://support.google.com/googleplay/android-developer/answer/12154973 · [G11] https://developer.android.com/google/play/billing/getting-ready · [G12] https://docs.cloud.google.com/pubsub/docs/authenticate-push-subscriptions · [G13] https://pub.dev/packages/in_app_purchase · [G14] https://pub.dev/packages/in_app_purchase_android/changelog

Apple: [AP1] https://developer.apple.com/documentation/appstoreservernotifications/notificationtype · [AP2] https://developer.apple.com/documentation/appstoreservernotifications/subtype · [AP3] https://developer.apple.com/documentation/appstoreservernotifications/responsebodyv2decodedpayload · [AP4] https://developer.apple.com/documentation/appstoreservernotifications/data · [AP5] https://developer.apple.com/documentation/appstoreservernotifications/responding-to-app-store-server-notifications · [AP6] https://developer.apple.com/documentation/appstoreservernotifications/signedpayload · [AP7] https://developer.apple.com/documentation/appstoreserverapi/jwsdecodedheader · [AP8] https://www.apple.com/certificateauthority/ · [AP9] https://github.com/apple/app-store-server-library-node (README + LICENSE.txt via raw.githubusercontent.com) · [AP10] https://developer.apple.com/documentation/appstoreserverapi · [AP11] https://developer.apple.com/documentation/appstoreserverapi/get-transaction-info · [AP12] https://developer.apple.com/documentation/appstoreserverapi/get-transaction-history · [AP13] https://developer.apple.com/documentation/appstoreserverapi/send-consumption-information · [AP14] https://developer.apple.com/documentation/appstoreserverapi/get-notification-history · [AP15] https://developer.apple.com/documentation/appstoreserverapi/set-app-account-token · [AP16] https://developer.apple.com/documentation/storekit/product/purchaseoption/appaccounttoken(_:) · [AP17] https://developer.apple.com/documentation/bundleresources/information-property-list/skincludeconsumableinapppurchasehistory · [AP18] https://developer.apple.com/documentation/storekit/transaction/finish() · [AP19] https://developer.apple.com/help/app-store-connect/manage-subscriptions/enable-billing-grace-period-for-auto-renewable-subscriptions/ · [AP20] https://developer.apple.com/documentation/appstoreserverapi/status · [AP21] https://developer.apple.com/documentation/appstoreservernotifications/receiving-app-store-server-notifications

RevenueCat: [R1] https://www.revenuecat.com/pricing/ · [R2] https://www.revenuecat.com/docs/integrations/webhooks/event-types-and-fields · [R3] https://www.revenuecat.com/docs/integrations/webhooks · [R4] https://www.revenuecat.com/docs/web/overview (UNVERIFIED (search snippet)) · [R5] https://pub.dev/packages/purchases_flutter

Stripe: [S1] https://docs.stripe.com/webhooks · [S2] https://docs.stripe.com/billing/subscriptions/webhooks · [S3] https://docs.stripe.com/payments/online-payments · [S4] https://stripe.com/tax/pricing · [S5] https://docs.stripe.com/disputes/how-disputes-work · [S6] https://docs.stripe.com/disputes/api · [S7] https://docs.stripe.com/refunds · [S8] https://stripe.com/pricing · [S9] https://docs.stripe.com/payments/managed-payments · [S10] https://docs.stripe.com/payments/managed-payments/eligibility

Policy: [P1] https://developer.apple.com/app-store/review/guidelines/ · [P2] https://developer.apple.com/support/dma-and-apps-in-the-eu/ · [P3] https://www.ashurstperkinscoie.com/en/insights/epic-v-apple-the-ninth-circuit-weighs-in/ (law-firm analysis, 2025-12-22) · [P4] https://www.supremecourt.gov/docket/docketfiles/html/public/25-1311.html · [P5] https://www.aei.org/domestic-policy/technology-and-innovation/the-apple-epic-feud-goes-to-the-supreme-court-over-a-question-of-judicial-power/ · [P6] https://www.macobserver.com/news/apple-epic-link-out-commission-proposal-15-percent/ (UNVERIFIED (search snippet)) · [P7] https://support.google.com/googleplay/android-developer/answer/9858738 · [P8] https://support.google.com/googleplay/android-developer/answer/10281818 · [P9] https://support.google.com/googleplay/android-developer/answer/16497028 · [P10] https://support.google.com/googleplay/android-developer/answer/16470497 (UNVERIFIED (search snippet)) · [P11] https://android-developers.googleblog.com/2026/06/play-expanded-billing.html · [P12] https://developer.apple.com/app-store/small-business-program/
