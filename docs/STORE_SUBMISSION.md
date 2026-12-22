# Store submission: what the server and the website provide, and what the owner enters

Server and web side of the Google Play and App Store submissions (backend + web track, 2026-12-21). The mobile side and
the store listings are in `docs/store/`. Nothing here creates an account, pays, accepts an agreement or enters a key:
everything that needs a credential is built and answers **"awaiting configuration"** (HTTP 503
`INTEGRATION_AWAITING_CONFIGURATION`, buttons hidden) until the owner enters the value in **Admin → Integrations**
(encrypted vault) or in the server environment.

## 1. Public pages the store forms ask for

| Form field | URL | Notes |
|---|---|---|
| Google Play Data safety: "Delete account URL"; App Store: account-deletion link | `https://<site>/ru/account-deletion` (also `/en/account-deletion`) | Server-rendered, no sign-in, names DASTOVIA and the developer, steps for web and app, 30-day grace, what is deleted and kept, store-subscription note. Set `PUBLIC_DEVELOPER_NAME` (web env) to the developer name **exactly as on the listing**, and `PUBLIC_SUPPORT_EMAIL`. |
| Privacy policy URL | `https://<site>/ru/legal/privacy` | Shows only after the owner publishes the text (see 2). |
| Terms | `https://<site>/ru/legal/terms` | Same. |

## 2. Legal texts (drafts, owner approval required)

`npm run db:seed` creates **unpublished** drafts in ru and en of: privacy policy, terms, community guidelines, coins and
refunds (sources: `apps/backend/prisma/seed/legal/*.md`). Every draft starts with "DRAFT — owner approval required" and
leaves `[brackets]` for the owner (legal name, address, contacts, retention periods, governing law). They are not final
legal text and must be checked by a lawyer. The owner edits and publishes them in **Admin → Legal documents**.

The public offer for web sales (`offer.ru.md`, `offer.en.md`) is written but cannot be loaded yet: it needs a new
document type `OFFER` in the database enum `legal_doc_type` and in the contract (`LegalDocumentParamSchema` 'offer').
That is a migration; it is listed as an open item for the orchestrator.

## 3. Sign in with Google and Apple

| Value | Where | What |
|---|---|---|
| `GOOGLE_OAUTH_CLIENT_IDS` or vault `google-sign-in` field `client_ids` | env / Admin → Integrations | Comma separated. **First = the Web client id**, then the Android and iOS client ids. |
| `APPLE_SIGN_IN_CLIENT_IDS` or vault `apple-sign-in` field `client_ids` | env / Admin → Integrations | **First = the Services ID** (web), then the bundle id `com.dastovia.app`. |

Owner steps (in the consoles; Claude does not do them):
- Google Cloud Console → Credentials → OAuth client "Web application": authorised redirect URI
  `https://<site>/api/oauth/callback`.
- Apple Developer → Identifiers → Services ID: enable Sign in with Apple, return URL `https://<site>/api/oauth/callback`,
  domain `<site>`. **Server-to-Server Notification Endpoint: `https://<api>/api/v1/webhooks/apple-sign-in`.**

What the server does: verifies the ID token (JWKS of the provider, issuer, audience = one of the ids, nonce, max age
1 h, single use); links to an existing account only when the provider verified the e-mail (Apple private-relay
addresses are kept as such); a new person goes through the same age gate and documents as e-mail registration
(`PROFILE_REQUIRED` step); staff still need their second factor; sessions and audit as for a password sign-in. The web
shows "Продолжить с Google / Apple" on the sign-in and registration pages only when the server reports the provider
`AVAILABLE`. Apple's name arrives only on the first sign-in and is offered as the display name.

Apple notifications (`consent-revoked`, `account-delete`) unlink the Apple sign-in and end its sessions; e-mail
forwarding changes are recorded. Not built yet: storing Apple's refresh token and calling `/auth/revoke` at account
deletion (needs `APPLE_SIGN_IN_TEAM_ID`, `APPLE_SIGN_IN_KEY_ID`, `APPLE_SIGN_IN_PRIVATE_KEY_PEM`); see open items.

## 4. In-app purchases (built, off)

Android must sell nothing until a company with a Google Play merchant profile exists (a Kyrgyz company cannot have
one); iOS needs the Paid Apps agreement. So both are **off by default**: the provider rows `google-play` and
`apple-app-store` stay `AWAITING_CONFIGURATION` until the credentials are in the vault, and the owner turns a store on
in **Admin → Payment providers** (ACTIVE only after the connection test passes; DISABLED turns it off again).

| Store | Vault key / env | Fields |
|---|---|---|
| App Store | `apple-app-store` / `APPLE_BUNDLE_ID`, `APPLE_APP_APPLE_ID`, `APPLE_ISSUER_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY_PEM`, `APPLE_ENVIRONMENT` | App Store Connect → Users and Access → Integrations → In-App Purchase key (.p8). |
| Google Play | `google-play` / `GOOGLE_PLAY_PACKAGE_NAME`, `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`, `GOOGLE_PLAY_RTDN_AUDIENCE`, `GOOGLE_PLAY_RTDN_SERVICE_ACCOUNT` | Service account with "View financial data" and "Manage orders" in Play Console; a Pub/Sub push subscription to `https://<api>/api/v1/webhooks/google-play` with authentication on, audience = `GOOGLE_PLAY_RTDN_AUDIENCE`. |

Routes: `POST /payments/apple/transactions` (StoreKit 2 signed transaction; the chain must end in Apple Root CA - G3,
pinned by SHA-256 `63343abf…3653e9179` — compare it once with https://www.apple.com/certificateauthority/),
`POST /payments/google/purchases` (read from the Android Publisher API, then consumed), `POST /webhooks/app-store`
(App Store Server Notifications V2: refunds and revocations), `POST /webhooks/google-play` (RTDN through Pub/Sub, OIDC
token checked: Google signature, audience, service account). Every credit goes through `BillingService.applyPurchase`:
one order per store transaction (`as:<transactionId>`, `gp:<sha256(purchaseToken)>`), one payment, one ledger credit,
refunds through the refund path. Sandbox purchases (App Review, licence testers) credit TEST coins to test accounts only.
Coin packs only: store subscriptions answer "awaiting configuration". Map store product ids in **Admin → Products → Store
mapping** (`PUT /admin/products/:id/store-skus`); Google needs a GOOGLE price point per product (Google does not report the
price of a purchase).

## 5. Files at the site root (web env)

| File | Env | Until set |
|---|---|---|
| `/.well-known/assetlinks.json` | `ANDROID_SHA256_CERT_FINGERPRINTS` (comma separated, from Play Console → App integrity, plus the upload key), `ANDROID_PACKAGE_NAME` (default `com.dastovia.app`) | 404 |
| `/.well-known/apple-app-site-association` | `APPLE_TEAM_ID`, `APPLE_BUNDLE_ID` (default `com.dastovia.app`) | 404 |
| `/app-ads.txt` | `ADMOB_PUBLISHER_ID` (`pub-…`) | 404 |

## 6. Reviewer demo account

Not built in this pass (the file `apps/backend/src/cli/content/demo-accounts.ts` is being changed by another agent). Plan:
a CLI command creates one store-review viewer without MFA, 18+ confirmed, some TEST coins; the generated password goes to
a git-ignored file and is never printed; the owner pastes it into Play Console → App access and App Store Connect → App
Review Information.
