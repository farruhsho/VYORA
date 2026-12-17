# DASTOVIA user flows

**Status:** v0.1 draft, 2026-12-16. Owner: UX architect.
**Read with:** `SCREENS.md` (screen IDs, capability IDs `C-…`), `NAVIGATION.md` (routes, guards `G-…`), PRD section 3 (journeys `J-…`, critical journeys `CJ-…`), `BUSINESS_RULES.md` (`BR-…`). This document joins them: who does what, on which screen, with which call, and how each step recovers.
**Authority:** business rules win over this document; `packages/contracts/src/routes.ts` wins over the endpoint names.

## Contents
0. How to read · 1. Flow index · 2. Viewer flows F01-F14 · 3. Studio flows F20-F27 · 4. Admin and growth flows F30-F33 · 5. Brief step lists → flow steps · 6. Proposed rules UR-01..UR-15 · 7. Open points · 8. Sources

---

## 0. How to read

Each flow has a small diagram (shape of the flow, main branches) and a step table (what to build and test). Actors: **G** guest, **V** registered viewer, **P** producer (creator role), **LR** localization reviewer, **MM** marketing manager, **SA** owner (or the holder of the named permission), **F** finance, **S** server or worker, **X** external provider. The API column says the call in words with the capability ID.

**Standard recoveries.** Every table assumes these; a row only names a failure when it needs something else.

| Code | Failure | Recovery |
|---|---|---|
| R-NET | Offline, timeout, 5xx | Reads show cached data + Retry. Unlock, purchase, reward and paid-generation actions fail closed. A retry sends the **same** idempotency key (BR-354), so a lost response never causes a second debit |
| R-AUTH | Access token expired / session revoked | Silent refresh; if refused, sign-in modal with `next` = this URL and sheet (NAVIGATION 8.4) |
| R-PERM | 403 | `permission` EmptyState naming the missing permission |
| R-GATE | 409 `GATE_NOT_PASSED {gate}` | Action disabled, gate named, link to the screen that clears it |
| R-BUDGET | `BUDGET_NOT_SET`, `BUDGET_EXCEEDED {scope}`, or estimate above the approval threshold (BR-1201..1205) | Nothing is submitted. "Request approval" or "Ask an owner to set a budget" |
| R-JOB | AI or render job failed | Flow F24 |
| R-CONF | Integration has no credentials | "Awaiting configuration" + manual path where one exists (upload, download package). Never simulated |
| R-STALE | Artifact changed since it was opened or approved | DiffView of both versions; the user keeps, merges or discards. Approval must be repeated (BR-1003) |

---

## 1. Flow index

| Flow | Title | CJ / journey | Screens |
|---|---|---|---|
| F01 | Guest opens DASTOVIA | CJ-01 · J-01 | V01, V02 |
| F02 | Guest watches episodes 1 to 10 | CJ-02, CJ-03 · J-02 | V08, V30, V10, V31 |
| F03 | Guest tries to open episode 11 | CJ-04 · J-03 | V10, V11 |
| F04 | Registration and guest-to-account merge | J-04 | V26, V25, merge prompt |
| F05 | Login on another device, history sync | CJ-09, CJ-10 · J-05 | V25, V21, V29 |
| F06 | Unlock with coins | CJ-05 · J-07 | V11, V10 |
| F07 | Coin purchase: web, iOS, Android | J-08 | V17, V12 |
| F08 | Rewarded ad for coins | CJ-06, CJ-07 · J-09 | V13, V15 |
| F09 | Rewarded ads to unlock an episode | J-09, BR-214 | V11, V15 |
| F10 | Buy Premium | CJ-08 · J-12, J-21 | V16, V11 |
| F11 | Subscription lifecycle | J-13, J-14 | V16, V18, A21 |
| F12 | Refund and chargeback | J-14 | V12, V28, A23 |
| F13 | Audio language and subtitles | CJ-11, CJ-12 · J-15 | V10, V23 |
| F14 | Two-step sign-in and device control | brief 3.1 | V29, V25, A45 |
| F20 | Studio pipeline and approval gates | J-30..J-38 | S01-S28, A34 |
| F21 | Claude writes a screenplay | CJ-14 · J-31 | S03, S04, S05 |
| F22 | Character creation and identity lock | CJ-15 · J-32, brief 4 | S06, S25, S07, S14 |
| F23 | AI generates a scene | CJ-16 · J-33 | S09, S12, S13, S26 |
| F24 | Generation fails and is retried | CJ-17 · J-34 | S09, S13, S26, A14 |
| F25 | Quality pipeline, draft to master | brief 5 | S26, S20, S21 |
| F26 | Voices, synchronized audio, mix | CJ-19 · J-35 | S14, S15, S20 |
| F27 | Language version with review | CJ-18, CJ-19 · J-36, J-37 | S16, S17, S18, A34 |
| F30 | Admin uploads an episode | CJ-13 · J-40 | A06, A05 |
| F31 | Publication and first view | CJ-20, CJ-21 · J-41 | S23, A34, V02, V08 |
| F32 | Marketing campaign pipeline | brief 5 | S27, S28, A36-A41 |
| F33 | Model benchmark to routing | brief 5 | A43, A10 |

---

## 2. Viewer flows

### F01 Guest opens DASTOVIA (CJ-01)

```mermaid
flowchart LR
  A["Open app or web feed"] --> B{"Region served?"}
  B -- no --> X["/unavailable"]
  B -- yes --> C["Create guest session"]
  C -- "failed 3 times" --> E["Error state, Retry"]
  C -- ok --> D{"Consent needed here?"}
  D -- yes --> F["Consent dialog, no ads or extra SDKs before a choice"]
  D -- no --> H["V02: first item plays"]
  F --> H
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | G | V01 (web) or V02 (app) | Opens DASTOVIA; on web taps "Start watching" | Landing content (C-LANDING) | Landing readable without a session | R-NET: landing is cached HTML |
| 2 | S | shell | Creates the guest session, 90 days sliding | Create guest session (C-GUEST) | Token stored; locale and content language set from the device | 3 retries with backoff → error state; landing still works (J-01 F2) |
| 3 | G | consent dialog (EEA, UK, CH) | Accepts, rejects or customizes | Consent stored by the CMP and on the server | Choice kept; rejecting costs nothing | Dialog fails to load → no ads, no non-essential SDKs; feed works |
| 4 | G | V02 | Sees the first video | Feed page (C-FEED), playback token (C-PLAY) | First frame ≤ 2.5 s p75 (NFR-PERF-01); muted on web with "Tap for sound" | Feed ranking down → popularity feed, silent |

### F02 Guest watches episodes 1 to 10 (CJ-02, CJ-03)

```mermaid
sequenceDiagram
  actor G as Guest
  participant C as Client V10
  participant S as Server
  participant M as CDN
  G->>C: tap Episode 1
  C->>S: ask access, then playback token
  S-->>C: ALLOW FREE, token 10 min
  C->>M: load signed manifest
  loop every 10 s, pause, swipe, close
    C->>S: report progress
  end
  C->>G: end of episode, 3 s countdown
  C->>S: token for next episode
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | G | V08, V30 or V31 | Opens a series or lands on an episode from search | Series and episode list (C-SERIES, C-EPISODES) | Episodes 1-10 show "Free" | Unpublished, geo or rating → "isn't available" page |
| 2 | G | V10 | Plays Ep 1 | Access check, playback token (C-ACCESS, C-PLAY) | Video starts | Rendition fails → other rendition or host → Retry, `playback_error` |
| 3 | S | V10 | Saves position | Report progress (C-PROGRESS) | Position on the guest session | Offline: up to 500 events queued (BR-763) |
| 4 | G | V10 | Lets the countdown run or taps Cancel | Token for the next episode | Ep 2 to 10 play the same way | Token expired mid-episode → silent refresh |
| 5 | G | V21 | Returns later | Continue list (C-CONTINUE) | Series resumes at the position | Free count lowered meanwhile: an episode already started stays open (BR-106) |

### F03 Guest tries to open episode 11 (CJ-04)

```mermaid
flowchart LR
  A["Ep 10 ends or Ep 11 tapped"] --> B["Resolver: LOCKED, account required"]
  B --> C["V11: price, account and Premium options"]
  C -- "Create a free account" --> D["F04"]
  D --> E["Same URL, sheet reopens with real offers"]
  C -- "Not now" --> F["Feed, card suppressed 24 h"]
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | G | V10 | Swipes to or taps Ep 11 | Access check (C-ACCESS) | `LOCKED, requires_account`; **no token is issued** | Direct manifest request → CDN refuses, API 403 `ENTITLEMENT_REQUIRED` |
| 2 | G | V11 | Reads the lock: price in coins, approx. money in the EU | none | Calm explanation, no timer | Equivalent unavailable → hidden, not guessed (BR-412) |
| 3a | G | V11 | "Create a free account" | F04 with `next=…?sheet=unlock` | Returns here as V with coin, ad and Premium offers | R-AUTH |
| 3b | G | V11 | "Not now" | Dismissal recorded (C-FEED-FEEDBACK) | Next feed item; this series' locked card hidden 24 h (BR-912) | R-NET: hidden for this session |

### F04 Registration and guest-to-account merge (J-04)

```mermaid
flowchart TD
  A["V26: Apple, Google or email"] --> B["Age: month and year"]
  B -- "below minimum age" --> X["Neutral refusal, device gate 24 h"]
  B --> C["Terms, Privacy, optional marketing"]
  C --> D["Account created, session issued"]
  D --> E{"Guest session active and not empty?"}
  E -- no --> H["Return to next"]
  E -- yes --> F["Keep your progress from this device?"]
  F -- Keep --> G["Atomic merge, guest session MERGED"]
  F -- "Start fresh" --> K["Guest data kept 30 days, asked once more at next login"]
  G --> H
  K --> H
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | G | V26 | Picks a method, enters email and password or uses OAuth | Register or social sign-in (C-REG, C-OAUTH) | Continues to age | OAuth cancelled → method choice. Email in use → same "Check your email" screen, the mail explains (no enumeration) |
| 2 | G | V26 | Gives month and year of birth | Sent with registration | Adult or minor profile | Under age → neutral page, nothing stored (BR-1401) |
| 3 | G | V26 | Accepts Terms and Privacy; marketing is separate and unticked | Acceptance recorded (C-CONSENT) | Account `active`, verification mail queued | Mail not received → resend; viewing works meanwhile |
| 4 | S | none | Attributes the registration to a campaign click if there is one | Attribution (UR-08) | Source stored once | No click → "Direct or unknown" |
| 5 | V | merge prompt | Keep / Start fresh | Preview, then merge (C-MERGE-PREVIEW, C-MERGE) | "Merged 12 episodes of progress"; progress, history, likes, favorites united (BR-752). Nothing financial exists to merge (BR-756) | 409 `MERGE_NOT_AVAILABLE` → Toast, account stays usable. Timeout → retry with key `merge:{guest_session_id}` gives the same result |
| 6 | V | origin screen | Lands back where they were | Access re-checked (C-ACCESS) | Ep 11 sheet shows real offers | Pending major legal version → `/legal/accept` first |

### F05 Login on another device, history sync (CJ-09, CJ-10)

```mermaid
sequenceDiagram
  actor V as Viewer
  participant B as Device B
  participant S as Server
  V->>B: email and password, or Apple, Google
  B->>S: sign in
  alt two-step sign-in is on
    S-->>B: code required
    B->>S: 6-digit or recovery code
  end
  alt sixth device
    S-->>B: device limit, list of sessions
    B->>S: sign out chosen device, retry
  end
  S-->>B: session
  B->>S: continue, history, unlocks, entitlements, wallet
  S-->>B: same state as device A
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | V | V25 | Signs in | Sign in (C-LOGIN, C-OAUTH) | Session, or code step | Wrong credentials → one generic message. 5 failures in 15 min → growing delay (AUTH-002) |
| 2 | V | V25 | Enters the code (staff always) | MFA challenge (C-MFA-SELF) | Session marked MFA-verified | Lost phone → recovery code → else support, identity check, MFA reset (F14) |
| 3 | V | V25 sheet | Chooses a device to sign out | Revoke session (C-DEVICES) | Login continues | Nothing is revoked until the user confirms (BR-1420) |
| 4 | V | merge prompt | If device B has guest data: F04 step 5 | C-MERGE | Union of both | As F04 |
| 5 | S | V21, V12, V18 | Loads account state | Continue, history, unlocks, entitlements, wallet (C-CONTINUE, C-HISTORY, C-UNLOCKS, C-ENTITLEMENTS, C-WALLET) | Same row, balance and Premium as device A within 5 s | One list fails → that list retries, others show |
| 6 | V | V10 | Resumes | Access, token; position by the later `client_ts` (BR-762) | Starts at the server position | Both devices offline earlier → queued events flushed in order; `completed` never reverts |
| 7 | S | V25 | Detects a reused refresh token | The session of this token ends, with all its tokens (AUTH-004). Other devices stay signed in | "Signed out for your security" + email + security event in V24 | User signs in again. Who does not recognise the event signs out everywhere and changes the password |

### F06 Unlock an episode with coins (CJ-05)

```mermaid
sequenceDiagram
  actor V as Viewer
  participant C as V11
  participant S as Server
  V->>C: Unlock for 40 coins
  C->>S: unlock, expected price 50, key K
  Note over S: one transaction, wallet row locked
  S->>S: resolver again, price check, debit bonus then purchased, insert unlock, ledger rows
  alt success
    S-->>C: balance and playback token
    C-->>V: episode plays
  else 402 insufficient
    C-->>V: Get coins, smallest covering pack
  else 409 price changed
    C-->>V: new price, nothing debited
  else already entitled
    C-->>V: plays, debited 0
  end
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | V | V11 | Sees "Unlock for 40 coins" and the balance | Access and offers (C-ACCESS), wallet (C-WALLET) | Price on the button (P8) | Wallet under review (423) → coin option hidden, reason shown |
| 2 | V | V11 | Taps once | Unlock (C-UNLOCK) with key K created when the sheet opened | Exactly one debit, one unlock, permanent for all languages and devices (BR-250) | Double tap or second device → second response `ALREADY_ENTITLED` (BR-357) |
| 3 | V | V17 | Not enough coins → buys | F07 with `return` to this sheet | Sheet reopens with the new balance | User closes the store → sheet unchanged |
| 4 | V | V11 | Loses the network after the server committed; the client retries | Same request with K | Original result returned (BR-354) | Still offline → "We'll check when you're back online"; state re-read from C-ACCESS |
| 5 | V | V12 | Checks history | Ledger (C-LEDGER) | "Unlock Ep 12, −50" with the bonus/purchased split | Problem → "Report a problem" (V28) |

### F07 Coin purchase: web, iOS, Android (J-08)

```mermaid
flowchart TD
  A["V17: pack chosen"] --> P{"Platform"}
  P -- iOS --> I["StoreKit purchase"] --> V1["Server verifies signed transaction"]
  P -- Android --> G["Play Billing purchase"] --> PE{"State"}
  PE -- PENDING --> W["Shown as pending, no coins"]
  W --> PE
  PE -- PURCHASED --> V2["Server verifies with Google"]
  P -- web --> K["Checkout session, EU acknowledgement"] --> H["Provider page"] --> N["Signed webhook"]
  V1 --> L["Credit PURCHASED lot once"]
  V2 --> L
  N --> L
  L --> Z["Finish or consume at store, balance updated, return"]
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | V | V17 | Opens the store; the covering pack is marked | Packs for platform and region (C-PACKS) | Localized prices from the store or web list (BR-411) | Region without packs → says so |
| 2 iOS | V | StoreKit sheet | Confirms | Send signed transaction (C-IAP-VERIFY) | Verified, credited once, transaction finished after the credit | Verification fails → no credit, reference ID + support. App killed → store re-delivers, same transaction ID credits once (BR-403) |
| 2 Android | V | Play sheet | Confirms | Send purchase token (C-IAP-VERIFY) | Credited, then consumed, always within 3 days (BR-406) | PENDING → "Coins arrive when it completes" (BR-407). Not consumed in 24 h → alert in A22 |
| 2 web | V | V17 | Adult account; in the EU ticks the delivery acknowledgement; pays on the provider page | Create checkout (C-CHECKOUT-WEB), then read status (C-PAYMENT-STATUS) | "Payment processing…", then coins, **only after the signed webhook** | Cancelled → back to V17, nothing charged. Webhook late → status keeps polling, inbox notice when credited. Minor → no web checkout. Daily limit → message (BR-409) |
| 3 | S | none | Repays coin debt first, if any | Credit and repayment in one transaction (BR-710) | Wallet shows both rows | Mismatch found later → wallet frozen, finance case (BR-358) |
| 4 | V | origin | Returns to the locked sheet | C-ACCESS | "Unlock for 40 coins" is now primary | Purchase bound to another DASTOVIA user → coins go to that user, support log (BR-404) |

### F08 Rewarded ad for coins (CJ-06, CJ-07)

```mermaid
sequenceDiagram
  actor V as Viewer
  participant C as V15
  participant S as Server
  participant X as Ad network
  V->>C: Watch ad, +10 coins
  C->>S: create ad session
  S-->>C: session id, reward 10, 60 min
  C->>X: load ad with user and session id
  X-->>V: ad plays to the end
  X->>S: signed callback
  S->>S: verify signature, session, unused transaction id
  S->>S: credit BONUS once
  C->>S: poll session status
  S-->>C: CREDITED
  C-->>V: +10 coins
  X->>S: same callback again
  S-->>X: 200, no second credit
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | V | V13 or V12 | Sees "Watch an ad · +10 coins" | Eligibility (C-AD-ELIG) | Button enabled with remaining count | Cap, cooldown, region or Premium → disabled with "Come back in 12 min" (BR-510) |
| 2 | V | V15 | Taps "Watch ad" (never automatic, BR-500) | Create ad session (C-AD-SESSION) | Nonce bound to user and device | Consent unresolved → consent dialog first |
| 3 | X | provider UI | Plays the ad | none | Completed | No fill → "No ads available right now", session expires unused. Closed early → no reward, no penalty |
| 4 | X, S | none | Server-side verification | Signed provider callback | Session CREDITED, ledger row `VERIFIED` | Bad signature or unknown session → rejected and logged, 200 returned. Duplicate → ignored (BR-505) |
| 5 | V | V15 | Waits at most 30 s | Session status (C-AD-STATUS) | Toast "+10 coins" only now | Callback late → "Reward pending", inbox notice later. After 60 min → EXPIRED, support may compensate |
| 6 | S | V13 | Risk score ≥ 70: reward HELD (BR-541) | none | "Your reward is being checked" | Decided in A19 or A45 within 7 days |
| web | V | V15 | Only when a web network with a signed callback is approved (BR-520) | As above | As above, after the signed callback | Default: the option isn't shown on the web. An event in the browser never credits anything |

### F09 One rewarded ad opens one title (BR-214 to BR-219)

```mermaid
stateDiagram-v2
  [*] --> Starting: tap on the offer
  Starting --> Shown: the SDK shows the ad
  Starting --> Superseded: a newer tap, also on another device
  Shown --> Confirming: the ad ended
  Confirming --> Unlocked: signed proof of the network, one slot of the day
  Confirming --> Rejected: limit or offer ended meanwhile
  Shown --> Expired: no proof in time
  Confirming --> Expired: no proof in time
  Expired --> Unlocked: a late proof whose signed time was in time
  Unlocked --> [*]
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | V | V11 | "Watch one ad to unlock", below it "14 of 15 left today" | The offer is part of C-ACCESS | Opens V15 for this title | Ad unlock off, day without ads, no network → the offer is not there. 15 used → button off, with the time of the next day |
| 2 | V | V15 | Starts the ad | Session with purpose CONTENT_UNLOCK (C-AD-SESSION) | The ad plays. No coins are credited | No fill or closed early → says so, the next try is free, nothing is counted |
| 3 | X, S | V15 → V10 | The network sends its signed callback | Unlock with the end of access (72 h) | The episode plays, "14 of 15 left today" | No callback → "We are confirming your ad", then expired and still locked. What the SDK says never opens anything |
| 4 | V | V11 | Pays with coins meanwhile | Unlock (C-UNLOCK) | Unlocked for good, and the ad takes no slot | Both at once → one of them wins, the person loses neither coins nor a slot (BR-213) |

### F10 Buy Premium (CJ-08)

```mermaid
flowchart LR
  A["V11 or V18: Get Premium"] --> B["V16: plans, price, renewal terms"]
  B --> C{"Active auto-renewing Premium elsewhere?"}
  C -- yes --> D["Warning: you would pay twice"]
  D -- "Keep current plan" --> Z["Back"]
  D -- "Buy anyway" --> E
  C -- no --> E["Store sheet or web checkout"]
  E --> F["Server verifies and fetches state"]
  F -- active --> G["Premium is on, return and play"]
  F -- pending --> H["Pending, no access yet"]
  F -- cancelled --> Z
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | V | V16 | Compares plans; terms sit under the price | Plans (C-PLANS), entitlements (C-ENTITLEMENTS) | Button "Subscribe for $4.99/month" | No plans in region → says so |
| 2 | V | dialog | Double-billing check (BR-611) | From C-ENTITLEMENTS | Names the other platform | User decides; nothing is bought by default |
| 3 | V | store sheet or web checkout | Confirms | Verify purchase (C-IAP-VERIFY) or web subscription checkout (C-SUB-WEB) | Entitlement `active` ≤ 5 s; ads off | Cancelled → no change. Unverified → reference ID. Google pending → `pending`, no access (BR-602) |
| 4 | V | V10 | Returns to the locked episode | C-ACCESS | `ALLOW (PREMIUM)`; Premium-only and early episodes play (J-21) | Series not eligible → V11 explains, coins offered (BR-112) |
| 5 | V | V16 | "Restore purchases" on a new phone | Restore (C-RESTORE) | State re-read from the store | Bound to another account → moved once per 90 days, else support (BR-624) |

### F11 Subscription lifecycle (J-13, J-14)

```mermaid
stateDiagram-v2
  [*] --> pending: store payment pending
  [*] --> active: purchased
  pending --> active: paid
  pending --> [*]: cancelled
  active --> active: renewed, or auto-renew switched
  active --> grace: renewal failed, grace
  active --> on_hold: renewal failed, no grace
  active --> paused: Google pause
  grace --> active: recovered
  grace --> on_hold: grace over
  on_hold --> active: recovered
  paused --> active: resumed
  paused --> on_hold: resume failed
  active --> expired: period over, auto-renew off
  on_hold --> expired: not recovered
  active --> refunded: refund
  active --> revoked: revoked by store or admin
  refunded --> active: refund reversed in period
  note right of grace: access kept
  note right of on_hold: no access
```

The diagram shows the common paths; BUSINESS_RULES 7.1 is the complete table.

| # | Actor | Screen | Action or event | API call | Success: what the viewer sees | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | X | V16 | Renewal | Signed notification; server fetches the authoritative state (BR-605) | Nothing changes; next date in V16 | Out-of-order or duplicate notice → harmless, state is re-fetched |
| 2 | V | V16 | Cancels | Store deep link, or web cancel (C-SUB-WEB) in one confirm step, no obstacles | "Premium stays on until 16 Jan" + Resume | Store page not reachable → path in words |
| 3 | X | V16, V18 | Payment fails, `grace` | Notification | Banner "Update your payment method to keep Premium" + link; **access kept** | Recovered → Banner gone ≤ 60 s (BR-625) |
| 4 | X | V16, V11 | `on_hold` or `paused` | Notification | No Premium access; own unlocks still play; same Banner | Recovered or resumed → `active` |
| 5 | V | V16 | Upgrade or downgrade | Store flow or web change-plan (C-SUB-WEB) | Upgrade now, downgrade at period end (BR-613) | Payment refused → old plan stays |
| 6 | S | V10 | Expires while watching | Token not renewed | Episode continues until the token ends (≤ 10 min), then V11 with all offers | Renewed meanwhile → next token is issued |
| 7 | F | A21 | Unverifiable or unmapped notification | Raw event stored | Entitlement unchanged; staff alert | Reprocess after the fix (idempotent, BR-606) |

### F12 Refund and chargeback (J-14, BR-700..725)

```mermaid
flowchart TD
  A["Refund wanted"] --> B{"Where was it bought?"}
  B -- "App Store or Google Play" --> C["Help links to the store refund page"] --> D["Store decides"] --> E["Refund notification"]
  B -- web --> F["V28 ticket from the ledger row"] --> G{"14 days or less and no coin of the lot used?"}
  G -- yes --> H["Automatic refund"]
  G -- no --> I["Finance decides in A23"]
  I -- "over USD 100" --> J["Second approver"] --> H
  I -- approved --> H
  I -- declined --> K["Reason sent"]
  H --> E
  L["Card dispute opened"] --> E
  E --> M["Clawback: same lot, other bonus, other purchased, then coin debt"]
  M --> N["Wallet rows and notice, unlocks stay"]
  O["Refund reversed or dispute won"] --> P["Debt cancelled, coins returned"]
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | V | V12 | Opens the purchase row → "Report a problem" | Ticket with the payment reference (C-TICKET) | Ticket number; store purchases get the store link, no promise (BR-724) | Offline → draft kept |
| 2 | S | V28 | Web, ≤ 14 days, lot untouched | Automatic refund (BR-723) | Money back, coins of that lot removed | Payment provider refuses → A23 queue |
| 3 | F | A23 | Reviews others; sees a server preview: "Refund $4.99. Claw back 550 coins: 120 from this purchase, 430 become debt" | Refund preview, refund (C-REFUNDS) | Refunded and audited | Own account → forbidden (BR-854). Over USD 100 → A33 |
| 4 | X | none | Store refund, void or dispute | Signed notification | Clawback rows once per refund ID | Duplicate → ignored |
| 5 | V | V12, V22 | Sees what happened | Wallet, ledger (C-WALLET, C-LEDGER) | "Purchase refunded, −550", "Coin debt: 430. New coins repay it first." | Dispute → web purchases blocked until it closes (BR-720) |
| 6 | V | V16 | Premium was refunded | Entitlements (C-ENTITLEMENTS) | Premium ends at once; own unlocks remain | Refund reversed in the period → `active` again |
| 7 | S | V12 | Reversal of a coin refund | Store or dispute notification | Debt removed first, remaining coins returned (BR-712) | Duplicate → ignored |
| 8 | F | A45, A23 | ≥ 2 refunds in 180 days | Risk flag REFUND_ABUSE | Web purchases blocked, review (BR-713) | Cleared flag lifts the block |

### F13 Audio language and subtitles (CJ-11, CJ-12)

```mermaid
flowchart LR
  A["Tap the video"] --> B["Tap languages"]
  B --> C["Sheet: audio and subtitles in their own names"]
  C -- "Audio: Deutsch" --> D["Track switches in 1 s or less"]
  C -- "Subtitles: Arabic" --> E["Right-to-left cues"]
  D --> F["Preference saved to the account"]
  E --> F
  F --> G{"Next episode has the track?"}
  G -- yes --> H["Same languages"]
  G -- no --> I["Fallback along the language list, Toast"]
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | G, V | V10 | Opens the language sheet (2 taps, P5) | Tracks come with the playback response (C-PLAY) | Only PUBLISHED tracks, labels "AI voice", "Auto-translated" | One language only → sheet says so |
| 2 | G, V | V10 | Picks audio | Local track switch; save preference (C-PREFS) | Same position, gap ≤ 1 s | Track fails to load → previous track continues + Toast |
| 3 | G, V | V10 | Picks subtitles or Off | Same | Cues render, Arabic RTL, style from V23 | Cue file missing → "Subtitles aren't available right now" |
| 4 | S | V10 | Next episode lacks the track | Fallback by preference order | Toast "German audio isn't available for this episode" | The fallback never overwrites the preference |

### F14 Two-step sign-in and device control (brief 3.1)

```mermaid
flowchart TD
  A["V29: Turn on"] --> B["Confirm it is you"]
  B --> C["QR or setup key"] --> D["Enter code"]
  D -- wrong --> D
  D -- ok --> E["Recovery codes, shown once"] --> F["On, security email sent"]
  G["New sign-in"] --> H{"Two-step on?"}
  H -- yes --> I["Code or recovery code"] --> J["Session"]
  H -- no --> J
  I -- "phone and codes lost" --> K["Support ticket, identity check"] --> L["A45: reset, all sessions ended"]
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | V or staff | V29 (staff first time: `/admin/mfa`, `/studio/mfa`) | Re-enters password, scans the code | Re-auth, start enrolment (C-REAUTH, C-MFA-SELF) | Secret shown once | Leaves early → nothing is turned on |
| 2 | V | V29 | Types the 6-digit code | Verify enrolment (C-MFA-SELF) | Active | Clock drift → hint to check the phone time; 5 wrong codes → delay (UR-11) |
| 3 | V | V29 | Saves recovery codes | none | Each works once | Lost → create new ones after re-auth |
| 4 | V | V29 | Unknown device in Recent activity → "This wasn't me" | Revoke session, start password reset (C-DEVICES, C-RESET-REQ) | Device signed out; takeover flag in A45 | Offline → clear message, nothing pretended |
| 5 | SA | A45 | Resets MFA after support verified the person | Reset with reason (C-SEC), audited | All sessions revoked, email sent; staff must enrol again at next sign-in | Own account → another admin must do it |

---

## 3. Studio flows

### F20 Studio pipeline and approval gates (J-30..J-38, BR-1000)

```mermaid
flowchart TD
  A["S02 Series wizard, budget"] --> B["S05 Story Bible v1, S03 outline"]
  B --> C["S03, S04 Screenplay"]
  C --> G1{{"G1 Script"}}
  G1 --> D["S25 Characters, S14 voices"] --> G2{{"G2 Character, identity locked"}}
  G1 --> E["Scene breakdown, S10, S11"] --> G3{{"G3 Storyboard, optional"}}
  G2 --> F["S13 Draft shots"]
  G3 --> F
  F --> H["S26 Director review, premium"] --> G4{{"G4 Scenes"}}
  G4 --> I["S15 Audio, S19 timeline, S20 assembly"]
  I --> J["S26 Technical QA, mastering"] --> G5{{"G5 Automated QC"}}
  G5 --> K["S16 Language versions"] --> G7{{"G7 per language"}}
  G5 --> L["S23 Rights checklist"] --> G6{{"G6 Rights"}}
  G6 --> M["A34 Review"]
  G7 --> M
  M --> G8{{"G8 Publish"}}
  G5 -. "film complete" .-> N["S28 Campaign draft"]
```

| Gate | Submitted from | Decided by, where | API call | If approved | If not, or if it changes later |
|---|---|---|---|---|---|
| G1 Script | S04 | P (own) or SA, S04 | Gate approval (C-APPROVAL) | Version locked to its hash; Bible gets summary and new facts; breakdown opens | Changes requested → new draft. Later edit → changed scenes STALE |
| G2 Character | S25 | P or SA, S25 | Identity approval + gate (C-IDENTITY, C-APPROVAL) | Canonical version locked; scenes with this character can generate | New identity version → its scenes STALE, cost shown, nothing regenerates alone |
| G3 Storyboard | S10 (if enabled) | P, S10 | C-APPROVAL | Video generation opens | Edit frames, resubmit |
| G4 Scene | S26 or S09 | P, S26 | C-APPROVAL | Scene joins the assembly | Only the failing shot is regenerated; other scenes stay untouched (BR-1007) |
| G5 QC | automatic | System, S21 | QC run (C-QC) on the master (UR-12) | Submission possible | Issue list, each with "Fix" to its screen; re-render, re-run |
| G6 Rights | S23 | SA, A34 | Rights checklist (C-RIGHTS) | Publication possible | Missing evidence named per item (BR-1015) |
| G7 Language | S16 | LR or SA, S16 | C-APPROVAL | Track APPROVED, waits for publication | Changes requested → line edits → new version |
| G8 Publication | S23 | SA or content_manager who isn't the producer, A34 | Approve, schedule (C-PUBLISH) | F31 | Request changes → back to S23 with the comment |

**Resume rule.** Every stage stores its state (PENDING, RUNNING, SUCCEEDED, FAILED, STALE). "Resume" in the stepper (C-PIPELINE) re-runs only what isn't SUCCEEDED or whose input hash changed; completed paid work is never repeated (BR-1006).

### F21 Claude writes a screenplay (CJ-14)

```mermaid
sequenceDiagram
  actor P as Producer
  participant W as S03 and S04
  participant S as AI gateway
  participant L as Language model
  P->>W: episode brief, Generate screenplay
  W->>S: estimate, then script job
  S->>S: build context from Bible, characters, last 2 summaries, open threads
  S->>L: prompt template version and context
  L-->>S: structured screenplay
  S-->>W: draft with automatic checks
  P->>W: edit, submit G1
  P->>W: approve, confirm Bible update
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | P | S03 | Fills goal, beats, cliffhanger; checks the context preview | Save brief (C-SCRIPT) | Token meter within budget | Too large → exclude toggles |
| 2 | P | S03 | Generate | Estimate, job `script.episode` (C-ESTIMATE, C-AI-JOB) | Draft stored with Bible version, template and model version (BR-1002) | No language-model key → R-CONF; R-BUDGET; R-JOB |
| 3 | S | S04 Checks | Runtime ±20%, unknown characters, banned content, continuity | Part of the job | Issues with "Jump" | Dead character speaks → resolve, or override with a reason |
| 4 | P | S04 | Edits, asks for rewrites of a selection | Autosave (C-SCRIPT); job `script.rewrite` | Diff shown before it is accepted | Someone else is editing → "Take over" |
| 5 | P | S04 | Submits and approves G1 | Gate (C-APPROVAL) | Script locked | Blocking check open → Submit disabled |
| 6 | P | S04 dialog | Edits the episode summary and new facts | New Bible version (C-BIBLE) | Next episode's context includes them | Skipped → reminder in S05; the next generation warns |

### F22 Character creation and identity lock (CJ-15, brief 4 workflow)

```mermaid
flowchart TD
  A["1-2 Read approved scripts, find characters"] --> B["3 Age and story role"]
  B -- "minor or unclear age" --> X["Sensual styling blocked, no override"]
  B --> C["4 Character profile"]
  C --> D["5 Several original concepts"]
  D --> E["6 Producer compares and selects"]
  E -- "none fits" --> D
  E --> F["7 Canonical reference images"] --> G["8 Detailed visual description"]
  G --> H{"G2 approve"}
  H -- reject --> F
  H -- approve --> I["9 Lock version, immutable"]
  I --> J["10 Scene prompts use the locked references"]
  J --> K["11 Consistency check per shot"]
  K -- pass --> L["Continue"]
  K -- deviation --> M["12 Flag: regenerate, accept with reason, or false alarm"]
  M --> J
```

| Brief step | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 Analyze the screenplay | P | S06 | "Find characters in scripts" (after G1) | Extract characters (C-CHAR-EXTRACT) | List with scene counts and quotes as evidence | R-JOB; manual "New character" always works |
| 2 Identify all characters | P | S06 review list | New / Matches existing / Ignore | Same result | No duplicates of Bible characters | Merge two entries by hand |
| 3 Age and role | P | S06 | Confirms adult age and Lead / Supporting / Minor / Extra | Save characters (C-CHAR) | Age stored on the identity | Under 18 or ambiguous → never eligible for sensual styling, no override (BR-1332) |
| 4 Profiles | S, P | S07 Identity | Reviews face, eyes, hair, skin, marks, build, personality, voice notes | C-CHAR | Profile draft complete | Names a real person → blocked (BR-1331) |
| 5 Concepts | P | S25 Candidates | Chooses styles, sees the estimate, generates 4-8 | C-ESTIMATE, C-CHAR-CAND | Original concepts with job and model recorded | R-CONF, R-BUDGET, R-JOB |
| 6 Selection | P | S25 Candidates | Compares, shortlists, rejects with a note, selects one | Decide (C-CHAR-CAND) | Draft identity version | Looks like another character of the series → warning; like a protected character → blocked (BR-1330) |
| 7 Canonical images | P | S25 Canonical sheet | Fills front, 3/4, profile, full body, expressions, neutral light, outfits | Image jobs, set slots (C-AI-JOB, C-IDENTITY) | All required slots filled | One slot bad → regenerate that slot only |
| 8 Description | S, P | S25 | Edits the generated description used in every prompt | C-IDENTITY (draft) | Text and images agree | Reviewer sees a mismatch → edit |
| 9 Save and lock | P or SA | S25, S14 | Voice assigned (licence or consent ID) → Approve G2 → Lock | C-VOICES, C-APPROVAL, C-IDENTITY lock | Version N locked; only a new version with a reason can replace it (UR-03) | Voice consent missing → Approve disabled |
| 10 Scene prompts | S | S09, S12 | Adds locked references, description and the scene's continuity state | Build prompt (C-SHOTS, C-CONTINUITY) | Prompt records the identity version | Model accepts fewer references → best subset by kind, shown to P |
| 11 Check | S, P | S25 Consistency, S26 | Compares the face in the shot with canonical references | C-CONSISTENCY | Verdict + score + method, never "identical" | No method configured → "Not measured", human check in S26 |
| 12 Flag | P | S25, S26 | Regenerate / Accept deviation (script reason) / False positive | Resolve (C-CONSISTENCY) | Decision stored for the series history | 2 automatic regenerations without success → human only (UR-01) |

**Changing a look later.** A dress, haircut, wound or prop goes into the scene's continuity state (S09, UR-04) and leaves the identity untouched. Changing the face, eyes, age, build or voice needs a new identity version, G2 again, and marks affected scenes STALE.

### F23 AI generates a scene (CJ-16)

```mermaid
sequenceDiagram
  actor P as Producer
  participant U as S09
  participant S as AI gateway
  participant X as Video provider
  P->>U: Generate scene 4
  U->>S: estimate for 3 shots
  S-->>U: 3.20 USD, reserve 3.84, model and why
  P->>U: confirm
  U->>S: create jobs, key K
  S->>S: gates, safety, budget reserve
  S->>X: submit with references
  X-->>S: result by webhook or poll
  S->>S: store asset, checksum, cost, consistency check
  S-->>U: take ready
  P->>U: review in S26, approve G4
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | P | S09 | Completes scene fields and continuity | C-SCENES, C-CONTINUITY | Scene ready | Character without G2 → R-GATE |
| 2 | P | S10, S11, S12 | Storyboard (optional), shot list, prompts | C-STORYBOARD, C-SHOTS | Every shot has a prompt and a model | Shot longer than the model allows → split, or another model |
| 3 | P | S09 or S13 | Sees cost and recommended model, confirms drafts | C-ESTIMATE, C-SCENES generate | Jobs queued, budget reserved ×1.2 (BR-1203) | Unknown price → manual approval with a cap. R-BUDGET |
| 4 | S, X | JobStatus | Runs asynchronously; the page can be closed | Job status (C-AI-JOB) | Versioned takes, real cost recorded | Content refusal → edit the prompt, no automatic retry (BR-1222). Others → F24 |
| 5 | P | S26 | Reviews, sends single shots back, approves the scene | C-QUALITY, C-APPROVAL (G4) | Scene joins the assembly | F25 |

### F24 Generation fails and is retried (CJ-17)

```mermaid
flowchart TD
  A["Attempt fails"] --> B{"Error class"}
  B -- "timeout, 5xx, 429" --> C{"Attempts left?"}
  C -- yes --> D["Wait with growing delay, same model"] --> A
  C -- no --> E{"Fallback allowed, within 1.5x, budget ok?"}
  E -- yes --> F["One attempt on the fallback model"]
  F -- fails --> H
  E -- no --> H["FAILED_NEEDS_REVIEW, dead-letter list"]
  B -- "content refused, bad input" --> H
  B -- "key or credit problem" --> I["Circuit opens, admin alert"] --> H
  B -- "no reliable status" --> J["Ask provider 3 times in 15 min"]
  J -- known --> B
  J -- "still unknown" --> K["UNKNOWN_NEEDS_RECONCILE, never resubmitted"]
  H --> L["Producer: edit, retry or other model"]
  K --> M["Admin A14: attach output or mark failed"]
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | S | S09 | Shows "Attempt 2 of 2" | Job status (C-AI-JOB) | Take arrives; both attempts have cost lines (BR-1207) | Max 2 attempts for video, 3 for cheap tasks (BR-1221) |
| 2 | S | S09 | Tries the fallback model, named in the UI | none (worker) | Take marked with the model used | Total never above 2× the first estimate (BR-1224) |
| 3 | P | S01, S09 | Is told what failed, why, and what it cost | Job detail, manual retry (C-AI-JOB) | "Retry (costs ~3.20 USD)" or "Edit prompt" | 5 manual retries per scene and day, then SA (BR-1228) |
| 4 | SA | A14 | Reconciles an unknown job after checking the provider console | Reconcile (C-JOBS) | Output attached or marked failed, reservation settled | No automatic replay from the dead-letter list (BR-1231) |
| 5 | S | A09, A46 | Provider down | Circuit breaker (BR-1230) | Other models used; viewers unaffected | Half-open probe after 5 min |

### F25 Quality pipeline, draft to master (brief 5)

```mermaid
flowchart LR
  D["DRAFT: cheapest eligible model"] --> R{"DIRECTOR REVIEW: framing, composition, identity, action"}
  R -- "send back with notes" --> D
  R -- pass --> P["PREMIUM: best eligible model"]
  P --> Q{"TECHNICAL QA: artifacts, anatomy, audio"}
  Q -- "shot fails" --> P
  Q -- "idea fails" --> D
  Q -- pass --> G4{{"G4 scene approved"}}
  G4 --> A["Audio, timeline, assembly"]
  A --> T{"Technical QA on the episode"}
  T -- issue --> F["Back to the owning shot, line or cue"]
  F --> A
  T -- pass --> M["MASTERING: delivery file"] --> G5{{"G5 on the master"}}
  G5 -- fails --> F
```

| Stage | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| Draft | P | S13, S26 | Generates low-cost previews, free with a local model | C-ESTIMATE, C-SCENES `stage=draft` | One take per shot | F24 |
| Director review | S then P | S26 | Automated scorecard, then a human decision; identity check beside the canonical references | Review, decide (C-QUALITY, C-CONSISTENCY) | Pass, or send back with named criteria | Reviewer model not configured → human only. Scores disagree → the human decides |
| Premium | P | S26 | Selects passed shots, sees the total, generates | Premium batch (C-QUALITY) | Final-quality takes; recommended model from A43 with the reason | R-BUDGET. Not configured → "Awaiting configuration"; using a draft as final needs a recorded reason |
| Technical QA (shot) | S, P | S26 | Skin, eyes, hands, flicker, lip sync, noise; defects marked on the timeline | C-QUALITY | All shots pass → G4 | Only the failing shot regenerates, other scenes stay untouched (BR-1007); 2 automatic tries per stage, then a human (UR-01) |
| Technical QA (episode) | S | S21 | BR-1010 checks on the assembly | QC run (C-QC) | No blocking issue | "Fix" opens S09, S15, S18 or S19 |
| Mastering | P | S26, S20 | Color and loudness finish, delivery renditions | Create master (C-MASTER) | Master with checksum | Render error → retry from the logs |
| G5 | S | S21, S23 | Final QC on the mastered file | C-QC | Submission enabled | Anything edited later → QC again |

### F26 Voices, synchronized audio, mix (CJ-19)

```mermaid
flowchart LR
  A["S14 voice per character and language"] --> B["S15 line by line speech, emotion tag"]
  B --> C{"Fits its slot, 115% or less?"}
  C -- no --> D["Auto-retime, or edit the line"] --> B
  C -- yes --> E["Music, effects, ambience with licence"]
  E --> F["Mix to -16 LUFS, peak at most -1 dBTP"]
  F --> G{"Offset 80 ms or less?"}
  G -- no --> D
  G -- yes --> H["Stems stored, assembly"]
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | P | S14 | Casts a distinct voice per main character | Assign voice (C-VOICES) | Licence or consent record attached | Two characters share a voice → warning. Consent revoked → no new lines |
| 2 | P | S15 | Generates dialogue | Job `tts` per line (C-AI-JOB) | Each line aligned to its scene time | Line too long → retime within limits, else shorten the text (J-35 F1) |
| 3 | P | S15 | Adds licensed music and effects, sets levels | Audio settings (C-AUDIO) | Independent stems | A track without a valid licence can't be added |
| 4 | S | S20 | Mixes and normalizes | Mix (C-AUDIO) | Loudness report in range (BR-1014) | Out of range → "Normalize" |
| 5 | S, P | S21 | Sync check | C-QC | Offset ≤ 80 ms, every line present | Issue jumps to the second; fix the line or the clip |

### F27 Language version with review (CJ-18, CJ-19)

```mermaid
stateDiagram-v2
  [*] --> GENERATING: languages chosen, cost confirmed
  GENERATING --> QC_FAILED: blocking issue
  QC_FAILED --> GENERATING: listed lines fixed
  GENERATING --> IN_REVIEW: QC passed
  IN_REVIEW --> CHANGES_REQUESTED: reviewer comments
  CHANGES_REQUESTED --> IN_REVIEW: new version
  IN_REVIEW --> APPROVED: human approval G7
  APPROVED --> PUBLISHED: with or after the original
  PUBLISHED --> UNPUBLISHED
  UNPUBLISHED --> PUBLISHED
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | P | S16 | Adds languages; sees cost per language | C-ESTIMATE, create versions (C-LANGVER) | Audio and subtitle tracks, each with its own state | Language without a castable voice → subtitles only, stated |
| 2 | S | S16 | Extract lines, speakers, translate with glossary lock, speak, time, subtitle, mix | Pipeline job (C-LANGVER) | Same line count, same speakers | Glossary deviation, missing line, drift → QC_FAILED with timestamps (BR-1106) |
| 3 | P | S16, S18 | Fixes only the listed lines or cues | Edit line, cues (C-LANGVER, C-SUBS) | New version, QC again | R-STALE |
| 4 | P | S17 | Optional lip sync per scene | Job `lip_sync` (C-AI-JOB) | Before / after compare | No capable model, or it fails → approve "without lip sync" |
| 5 | LR | S16 review (`/studio/review`) | Watches with both texts; corrects or asks for changes | Decide G7 (C-APPROVAL) | APPROVED by a person, bound to the version | Reviewer is the author → another reviewer, unless self-approval is on |
| 6 | SA | A34 | Publishes the track | C-PUBLISH | Appears in the player ≤ 60 s with its label | Original not published yet → waits (BR-1104) |
| 7 | LR, MM | A42 Translation gate | Approves the localized title and synopsis | Review page text (C-SEO-ADM) | The page in that language becomes indexable | Not reviewed → page works, `noindex` (UR-10) |

Auto-publish exists only as a time-limited, four-eyes policy per series, language and track (BR-1103); it skips step 5 and adds the label "Auto-translated".

---

## 4. Admin and growth flows

### F30 Admin uploads an episode (CJ-13)

```mermaid
flowchart LR
  A["A05 series"] --> B["A06 drop files"] --> C{"9:16, codec, duration ok?"}
  C -- no --> X["Row error with the reason"]
  C -- yes --> D["Malware scan"]
  D -- infected --> Q["Quarantine, A45"]
  D -- clean --> E["Transcode HLS, thumbnails"]
  E -- "fails twice" --> Y["Needs attention, Retry"]
  E --> F["Access, price, rights record"] --> G["DRAFT or READY_FOR_REVIEW"] --> H["F31"]
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | SA | A05 | Creates the series with metadata, poster, rating | Create series (C-ADM-SERIES) | Draft series | Missing required text → field errors |
| 2 | SA | A06 wizard | Drops MP4 or MOV files, optional CSV manifest | Resumable upload (C-ADM-EPISODES) | Progress per file; resumes after a break | Wrong aspect or corrupt → that row rejected, others continue |
| 3 | S | A06 | Scans, transcodes, makes thumbnails | Jobs, shown as JobStatus | "Ready" per file, admin preview plays | Scanner or storage missing → R-CONF |
| 4 | SA | A06 | Sets access override, price and rights | Update episode (C-ADM-EPISODES) | "Locked · 40 coins" preview | No rights record → can be saved as draft only |
| 5 | SA | A06 | Sends to review | Update status | Appears in A34; needs G5, G6, G8 (BR-1001) | R-GATE |

### F31 Publication and first view (CJ-20, CJ-21)

```mermaid
sequenceDiagram
  actor P as Producer
  actor A as Approver
  participant S as Server
  actor V as Viewer
  P->>S: submit for publication, S23
  A->>S: review in A34, player, QC, rights, cost, languages
  alt complete and approver is not the producer
    A->>S: publish now or schedule
    S->>S: at publish time check all gates again
    S->>S: PUBLISHED, clear caches, sitemap, notify followers
    V->>S: open feed or series
    S-->>V: access by the resolver, plays
  else something missing
    S-->>A: button disabled, reasons listed
    A->>P: request changes
  end
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | P | S23 | Submits with the languages to include | Submit (C-SUBMIT) | Status "In review" | Missing gate → listed |
| 2 | SA | A34 | Reviews, verifies the rights checklist, approves or schedules | C-PUBLISH | Local time and UTC shown | Own production → disabled (ROLE-005) |
| 3 | S | A34 | Publishes at the instant, after re-validation | Scheduler | Visible ≤ 60 s | Licence ended or gate broken → `SCHEDULE_FAILED`, both notified, nothing published (BR-1009) |
| 4 | S | V22 | Notifies opted-in followers outside quiet hours | Notification job | Push and inbox with a deep link | Push refused → inbox only |
| 5 | V | V02, V08, V30 | Opens the episode | C-ACCESS, C-PLAY | Free, unlocked or locked state as configured | Not available in region → message without a purchase offer |
| 6 | SA | A06 | Emergency unpublish if needed | Unpublish (C-ADM-EPISODES) | Playback stops ≤ 60 s, unlocks kept (J-48) | Cache purge fails → tokens are refused anyway; alert |

### F32 Marketing campaign pipeline (brief 5, 13 steps)

```mermaid
flowchart TD
  F["Film passes G5"] --> S1["1 Analysis"] --> S2["2 Concept and identity"]
  S2 --> S3["3 Logo and posters, 3 or more concepts"]
  S3 --> S4["4 Trailers"] --> S5["5 Vertical clips"] --> S6["6 Character introductions"]
  S6 --> S7["7 Behind the scenes, only with real material"]
  S7 --> S8["8 Captions"] --> S9["9 Hashtags and SEO"] --> S10["10 Calendar"] --> S11["11 Platform packages"]
  S11 --> QA{"Marketing QA"}
  QA -- issues --> FX["Only the failing item is redone"] --> QA
  QA -- ok --> AP{"A39: approval"}
  AP -- changes --> FX
  AP -- approved --> PB{"Account connected?"}
  PB -- yes --> API["Publish through the official API"]
  PB -- no --> MAN["Download package, post by hand, paste the URL"]
  API --> S12["12 Results"]
  MAN --> S12
  S12 --> S13["13 Learnings for the next campaign"]
```

| Brief step (agent role) | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| Start | S | S28 | Creates the campaign draft when the film passes G5; zero-cost steps run, paid ones wait | Create campaign (C-MKT-CAMPAIGN) | P and MM notified with one total estimate | R-BUDGET: steps stay pending |
| 1 Analyze (Brand strategist) | S, P | S28 | Genre, story, characters, audience; editable | Run step 1 | Brief based on the script and Bible | R-JOB |
| 2 Concept (Creative director) | P, MM | S28, S27 | Chooses a concept and look | Run step 2; brand kit (C-BRANDKIT) | Campaign identity = production kit version | Reject all → new round with notes |
| 3 Logo and posters (Graphic designer) | P, MM | S27 | Compares ≥ 3 concepts; typeset logo; main, alternatives, character posters | C-PROMO | Approved vector logo and posters | Unknown face or text inside the picture → can't be approved (UR-05) |
| 4 Trailers (Trailer editor, Motion designer) | P, MM | S28 | Reviews full trailer, teaser, trailer openings | Run step 4; render `SOCIAL_EXPORT` | Several versions from approved scenes | Music not cleared for ads → swap the track |
| 5 Vertical clips (Trailer editor) | P, MM | S28 | ≥ 3 clips with different hooks, a separate cut per platform | Run step 5 | Cuts differ per platform, text in safe zones | Spoiler guard finds a late scene → replace |
| 6 Character introductions (Motion designer) | P | S28 | One short clip or card per main character | Run step 6 | Locked identities only | Character not locked → R-GATE |
| 7 Behind the scenes | P | S28 | Uses real production assets (concepts, drafts, storyboards) | Run or skip step 7 | Honest "how it was made" | None → skipped with the reason; nothing invented |
| 8 Captions (Copywriter) | MM | S28 | Edits platform texts per language | Run step 8 | Reviewed copy | Claim without evidence → QA blocks |
| 9 Hashtags, metadata (SEO specialist) | MM | S28, A42 | Edits tags, titles, descriptions | Run step 9; C-SEO-ADM | Series page metadata updated after review | Unreviewed language → not indexable |
| 10 Calendar (SMM manager) | MM | S28, A38 | Adjusts the proposed dates | Propose (C-CALENDAR) | Slots respect limits and time zones | No own data yet → "spread evenly" |
| 11 Packages (Marketing QA) | S, MM | S28 | Instagram, YouTube, TikTok packages with cover, caption, tags, tracked link, alt text; Submit | Posts, links (C-POSTS, C-MKT-LINKS), submit (C-MKT-CAMPAIGN) | 17 deliverables checked off | Spelling, aspect, brand or rights issue → back to that item only |
| Approval | SA | A39 | Approves the campaign or single posts | Decisions (C-MKT-CAMPAIGN) | Approved posts scheduled | Changes → comment; any later edit needs approval again (UR-06) |
| Publish | S or MM | A38, A39 | API publish at the slot, or manual package | C-POSTS | Post URL stored | Platform error → Retry with the same post key; unknown result → check the account first. Token expired → A37 |
| Attribution | S | `/go/{code}`, V30, V26 | Click → visit → registration → first episode → payment | C-LINK, attribution (UR-08) | Measured from DASTOVIA events | No consent → click counted without a cookie; share of unknown shown |
| 12 Analyze (Growth analyst, Advertising strategist) | MM, F | A39 Results, A36, A41 | Reads results after 48 h; starts experiments | C-MKT-METRICS, C-EXPERIMENTS | Imported, measured and estimated values kept apart | Account not connected → CSV import, or only measured data |
| 13 Improve (Growth analyst, Community manager) | MM | A39 Learnings | Confirms what the data supports | Save learnings (C-MKT-CAMPAIGN) | Used as input to step 1 next time | Too little data → "No conclusion" is stored |

Paid advertising stays a recommendation with a budget proposal: DASTOVIA has no ad-buying call, and spend is recorded from invoices (UR-13).

**Automation.** An owner can let approved content kinds publish to one account without per-post approval, for ≤ 90 days (A37, UR-07). Marketing QA still runs, and the kill switch stops everything.

### F33 Model benchmark to routing (brief 5)

```mermaid
flowchart LR
  A["A43 suite: same prompts, same references"] --> B["Models with credentials or self-hosted"]
  B --> C["Estimate, confirm"] --> D["Run, all outputs kept"]
  D --> E["Automatic measures and blind human rating"]
  E --> F["Dated report, recommendation per task"]
  F --> G["A10: apply to routing"]
  G --> H["S13 and S26 use it"]
```

| # | Actor | Screen | Action | API call | Success | Failure → recovery |
|---|---|---|---|---|---|---|
| 1 | SA | A43 | Picks suite and models | Estimate, start run (C-ESTIMATE, C-BENCH) | Same inputs for every model | Budget 0 → self-hosted only. No key → listed, not scored |
| 2 | S | A43 | Runs; failures count | Benchmark jobs | Cost, latency, failure rate measured | F24 rules, no endless retries |
| 3 | P, SA | A43 | Rates outputs without seeing model names | Ratings (C-BENCH) | Human scores per criterion | Fewer than 3 raters → "Low confidence" |
| 4 | SA | A43, A10 | Publishes the recommendation, applies it | C-BENCH, C-ROUTING | New jobs use it; old jobs keep their model | Worse in practice → previous routing version restored in A10 |

---

## 5. Brief step lists → flow steps

| Source list | Covered by |
|---|---|
| Brief 1 critical journeys CJ-01..CJ-21 | F01-F08, F10, F13, F21-F24, F26, F27, F30, F31 (index in section 1) |
| Brief 3.1 sessions, MFA, recovery, account takeover | F05, F14 |
| Brief 4 workflow steps 1-12 | F22 rows 1-12 |
| Brief 4 "approve, reject, regenerate and lock", restore | F22 rows 6-9; S25 History |
| Brief 5 quality stages (draft, director review, premium, technical QA, mastering) | F25 |
| Brief 5 campaign steps 1-13 | F32 rows 1-13 |
| Brief 5 agents 1-12 | F32, role named per row; agent 12 is the QA decision |
| Brief 5 model evaluation | F33 |

**Brief 5 acceptance list (17 deliverables) → where each is approved:** film S23 and A34 · film logo, poster, 3 alternative posters, character posters, brand assets S27 · trailer, 3 promotional videos S28 steps 4-5 · Instagram, YouTube and TikTok packages, captions, hashtags S28 steps 8-11 · SEO metadata S28 step 9 and A42 · calendar A38 · strategy A39 Overview · dashboard A36.

---

## 6. Proposed rules

Briefs 3-5 need rules that BUSINESS_RULES.md doesn't contain yet. The flows and screens use these defaults; the product owner moves accepted ones there as BR-xxx, with the configuration keys in its section 19.

| ID | Rule | Default | Suggested key |
|---|---|---|---|
| UR-01 | Automatic regeneration after a quality or consistency failure is limited per shot and stage, inside the caps of BR-1224 and BR-1228. Then a human decides | 2 | `quality.auto_regen_max` |
| UR-02 | Identity similarity thresholds belong to a method and are set only after calibration on the brief 4 acceptance series. Until then scores carry no verdict and a human checks every shot | none | `identity.thresholds.{method}` |
| UR-03 | A locked identity version is immutable. A change creates a new version with a reason, needs G2 again, supersedes the old one and marks its scenes STALE. Restoring copies an old version into a new draft | n/a | n/a |
| UR-04 | Hair styling, wardrobe, make-up, injuries, objects and emotion are scene continuity state, not identity | n/a | n/a |
| UR-05 | A promo asset that shows a person must link to a locked identity version of the same production, otherwise it can't be approved | n/a | n/a |
| UR-06 | Post approval binds to the hash of media, caption, language, link and account. Changing any of them voids it; moving the time doesn't | n/a | n/a |
| UR-07 | Automation switch: per account and content kind, owner with re-authentication, posts-per-day limit, end date | ≤ 90 days | `marketing.automation.max_days` |
| UR-08 | Attribution: last campaign click before registration within the window; stored once; later payments count for that source. No click = "Direct or unknown". Cookies only where consent allows; without it the link ID is kept for the current visit only | 30 days | `marketing.attribution_window_days` |
| UR-09 | An experiment fixes its primary metric, sample size and end date before it starts. No verdict earlier. "No clear difference" is a valid result | n/a | n/a |
| UR-10 | A public page is indexable only if it is published, its text in that locale is human-reviewed, it isn't thin (listings: at least 3 series), and the series isn't 18+. No one can override toward `index` | 3 | `seo.min_items_per_listing` |
| UR-11 | Two-step sign-in: the AUTH-002 delay applies after 5 wrong codes in 15 min; 10 single-use recovery codes | 5 / 10 | `auth.mfa.*` |
| UR-12 | G5 binds to the mastered delivery file, because that is what viewers get | n/a | n/a |
| UR-13 | DASTOVIA never buys advertising. Spend is recorded by finance from invoices or imports; a budget proposal needs founder approval outside the system | n/a | n/a |
| UR-14 | Tracked links redirect only to DASTOVIA paths, checked at creation and at click time | n/a | n/a |
| UR-15 | A scheduled post that couldn't go out within 60 min of its slot waits for a person | 60 min | `marketing.late_post_max_min` |

---

## 7. Open points

| # | Point | Owner | Until then |
|---|---|---|---|
| 1 | Free-episode media URLs are tokenized, so `VideoObject.contentUrl` is missing on V31. A public, crawlable preview rendition would solve it | Architect, SEO | The trailer carries `contentUrl`; episodes don't |
| 2 | Viewer MFA is P2 in the PRD (AUTH-010); brief 3 lists MFA support as mandatory security work | Product owner | The enrolment flow is needed for staff anyway; the viewer entry point sits behind a feature flag |
| 3 | No BR covers AI-content labels on marketing posts, which platforms may require | Legal, marketing | The package lists the label as a step the publisher confirms |
| 4 | Which face-similarity method may be used commercially (InsightFace models are non-commercial, `docs/research/oss-repos-b.md`) | Character engine team | "Not measured" + human check |
| 5 | Refresh-token reuse: J-05 F2 ends all sessions of the account, AUTH-004 says only the token family | Product owner, security | F05 follows J-05 F2, the stricter one |
| 6 | TikTok limits unaudited API clients to private posts; for YouTube this is UNVERIFIED, Google's pages disagree (SCREENS A37) | Founder, marketing | Manual packages |

## 8. Sources

Internal: PRD section 3, BUSINESS_RULES sections 2-17, founder briefs 1, 3, 4 and 5, SCREENS, NAVIGATION. Third-party facts (store, ad, search and platform rules) are cited where they are stated: PRD section 11, SCREENS section 7, NAVIGATION section 14.
