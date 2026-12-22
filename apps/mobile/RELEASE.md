# Store release of the app (Android and iOS)

What the app needs before Google Play and the App Store, what is built, and what only the owner can do. Nothing here
creates accounts, pays, accepts agreements or enters keys: everything that needs a credential stays hidden or answers
"awaiting configuration" until the owner sets the value.

## Toolchain

- Flutter **3.38.7** (Dart 3.10.7), kept as it is. The store plugins are pinned to versions that support it:
  `in_app_purchase 3.3.1` (Android: `in_app_purchase_android 0.5.0`, Play Billing 8.0.0, accepted by Google until
  31 Aug 2027; iOS: `in_app_purchase_storekit 0.4.13`, StoreKit 2), `google_sign_in 7.2.0`, `sign_in_with_apple 7.0.1`,
  `app_tracking_transparency 2.0.7`.
- Before 31 Aug 2027: upgrade Flutter (3.44+), then `in_app_purchase_android` 0.5.5+ (Billing 9). Do it in its own step
  with a full test run.

## Android

| Item | State |
|---|---|
| applicationId | `com.dastovia.app` (dev flavour adds `.dev`). **It can never change after the first upload to Google Play.** |
| Version | From `pubspec.yaml` `version: <name>+<code>`. Set `1.0.0+1` for the first upload; the code (after `+`) must grow with every upload and can never go back. |
| targetSdk / compileSdk | At least 36 (`playTargetSdk` in `android/app/build.gradle.kts`): required for new apps and updates since 31 Aug 2026. |
| Signing | `android/key.properties` (git-ignored), made once by the owner with `tools/create-upload-key.ps1`. Fields: `android/key.properties.example`. Without it a prod release is signed with this computer's debug key, marked debuggable and versioned `-not-for-upload`, and Gradle prints `NOT SIGNED FOR UPLOAD`; Play refuses debuggable bundles. |
| R8 | `isMinifyEnabled` and `isShrinkResources` in release; extra keep rules in `android/app/proguard-rules.pro`. |
| Permissions | Own manifest: `INTERNET`, `ACCESS_NETWORK_STATE` (connectivity). Libraries add `com.android.vending.BILLING` (in-app purchase) and, with the ads merge, `AD_ID` (declare it in Play Console: Advertising ID). |
| Icon and start screen | Adaptive icon from `brand/final/app-icon` (`tool/copy_icons.mjs`); start screen: Android 12+ shows the brand icon on its colour (`values-v31/styles.xml`), older versions `drawable/launch_splash.xml`. |
| AdMob app id | From the Gradle property / environment `ADMOB_APP_ID` (branch `wave2-extras`, W2-6, not merged here yet). Debug and profile builds use Google's sample id; a release never does. |
| In-app sales | Off. A Kyrgyz company cannot open a Google Play merchant profile, so the server answers AWAITING_CONFIGURATION and the wallet stays read-only, without any link to the web checkout. |

Build:

```powershell
cd apps/mobile
flutter build appbundle --release --flavor prod --dart-define=API_BASE_URL=https://api.<domain> --dart-define=WEB_BASE_URL=https://<domain>
```

## iOS (no Mac here: built in CI)

| Item | State |
|---|---|
| Bundle id | `com.dastovia.app` (`ios/Flutter/Flavor-prod.xcconfig`); dev: `com.dastovia.app.dev`. |
| Display name | From the brand (`Brand.xcconfig`, generated). |
| Devices | iPhone only (`TARGETED_DEVICE_FAMILY = 1`): no 13-inch iPad screenshots and no iPad review for v1. Say if iPad is wanted. |
| Deployment target | iOS 15.0 (StoreKit 2 for the server's purchase check). App Store uploads need Xcode 26 / iOS 26 SDK: the CI workflow selects it. |
| Export compliance | `ITSAppUsesNonExemptEncryption = false` (only HTTPS/TLS and system crypto). |
| Tracking | `NSUserTrackingUsageDescription` is NOT in Info.plist on this branch: there is no ad SDK here, nothing asks the ATT question, and a purpose string with no request is rejected (5.1.2 / 2.1). It goes in with the ads merge (see Merge notes); the translations are already in `en.lproj` / `ru.lproj/InfoPlist.strings`, and `test/store_config_test.dart` fails if the key and `GADApplicationIdentifier` are not both present or both absent. After the merge the ATT dialog comes after the ad consent form and before the first ad (`lib/core/ads/tracking_consent.dart`); a "no" gives non-personalised ads and the rewarded unlock still works (App Review 5.1.2). |
| Privacy manifest | `ios/Runner/PrivacyInfo.xcprivacy` for our own code (UserDefaults CA92.1, collected data types, no tracking by our code). The SDKs ship their own. Keep it in step with the App Privacy answers in App Store Connect. |
| Sign in with Apple | `ios/Runner/Runner.entitlements` on all Runner configurations. The App IDs need the capability. |
| Google sign-in URL scheme | `$(GOOGLE_REVERSED_CLIENT_ID)` from `ios/Flutter/SignIn.xcconfig`, overridden in `ios/Flutter/Local.xcconfig` (git-ignored). |
| AdMob | `GADApplicationIdentifier`, `SKAdNetworkItems`: from branch `wave2-extras` (W2-6). Google recommends the full list of SKAdNetwork ids from its iOS quick-start page, not only `cstr6suwn9`. |
| Associated domains | Not used in v1. |
| CI | `.github/workflows/ios-build.yml`, manual only (`workflow_dispatch`): unsigned build without secrets, signed `.ipa` and TestFlight upload with the secrets listed at the top of the file. |

## Sign-in with Google and Apple

Buttons show only when `/auth/config` reports the provider `AVAILABLE` with a client id, and only where this build can
show the provider's sheet. On iOS Google is shown only together with Apple (App Review 4.8). The app sends the ID token to
`POST /auth/oauth/:provider`; a first sign-in asks for the birth month and documents (`POST /auth/oauth-registration`).

Owner setup (Google Cloud console and Apple Developer, values into the admin vault or env):

1. Google: a **Web** OAuth client (its id first in `GOOGLE_OAUTH_CLIENT_IDS`: the app asks Google for tokens with that
   audience), an **Android** client for `com.dastovia.app` with the SHA-1 of the **Play app signing key** (Play Console ->
   App integrity) and of the upload key, an **iOS** client for `com.dastovia.app` (build with
   `--dart-define=GOOGLE_IOS_CLIENT_ID=...`). The URL scheme must be that same client reversed: CI derives it from
   `GOOGLE_IOS_CLIENT_ID` and fails on a mismatching `GOOGLE_REVERSED_CLIENT_ID`. A local Mac build must set
   `GOOGLE_REVERSED_CLIENT_ID` in `ios/Flutter/Local.xcconfig` to the reversed id of the client it passes, or Google's SDK
   ends the app when the button is tapped.
2. Apple: enable Sign in with Apple on the App ID; put the bundle id `com.dastovia.app` into `APPLE_SIGN_IN_CLIENT_IDS`
   (native tokens have the bundle id as audience; the web Services ID is listed there too). The iOS app offers Apple for
   NEW sign-ins only when `/auth/config` also reports `tokenRevokedOnDeletion: true` for Apple, which the server must
   only send once it revokes Apple tokens at deletion (App Review 5.1.1(v), not built yet). Until then iOS shows neither
   Apple nor Google (rule 4.8 pairs them); a new sign-in that confirms an existing Apple account before deletion still works.
3. Apple on Android is not offered in v1 (it would need the web flow).

## Account deletion (Apple 5.1.1(v), Google Play)

Settings -> Account -> Delete account. With a password: password (+ code). Without a password: a new sign-in with the
linked Google or Apple account (`POST /auth/reauth` method OAUTH), then `POST /me/deletion`. The page points to the store
subscriptions before deleting. The way to confirm is chosen only after `GET /me/security` answered (a placeholder while it
loads, an error with "Try again" if it fails), and "Delete on the website instead" is always on the page when
`WEB_BASE_URL` is set. Open on the server side: revoking Apple tokens at deletion (exchange the `authorizationCode` the app
sends with `/auth/reauth`, then Apple's `POST https://appleid.apple.com/auth/revoke`, with a client secret signed by the
Sign in with Apple key: credentials awaiting configuration). When it exists, the server sends
`tokenRevokedOnDeletion: true` for Apple in `/auth/config`.

## In-app purchases (built, off)

`lib/core/billing/store_billing.dart` and `lib/features/wallet/store_purchases.dart`. The wallet shows coin packs only when
`GET /store/coin-packs` answers `AVAILABLE` for this platform with the store's account binding and product ids of this
store. Purchase -> `POST /payments/apple/transactions` (StoreKit 2 signed transaction) or `/payments/google/purchases`
(purchase token) -> the store's `completePurchase` only after the server answered COMPLETED. "Restore purchases" asks the
store to deliver again; the server credits each transaction once. Plans stay read-only: the server verifies coin packs
only. Today the server lists no store products for apps (`purchase-rules.service.ts` answers AWAITING_CONFIGURATION for
every non-web platform), so nothing is sold.

## Merge notes (branch `wave2-extras`, W2-6 ads)

- `pubspec.yaml` / `pubspec.lock`: both add dependencies; keep both and run `flutter pub get`.
- `RewardedAds.consent` becomes `consent({required bool consentRequired})` with `AdConsent.notNeeded` there: adapt
  `TrackingAwareRewardedAds.consent` (ask ATT for `personalized` and `notNeeded`; on a "no" return `nonPersonalized`).
- `ios/Runner/Info.plist`, `android/.../build.gradle.kts`: both edited in different places.
- `ios/Runner/Info.plist`: add `NSUserTrackingUsageDescription` back together with `GADApplicationIdentifier` (text:
  "Allow tracking to see ads that suit you better. If you say no, you still get ads and every reward, just less personal
  ones."). Without the key iOS ends the app when ATT is asked; `test/store_config_test.dart` checks the pair.
- App Review notes for the first build with ads: "The App Tracking Transparency request appears before the first rewarded
  ad: open any series, tap a locked episode, choose “Watch an ad to unlock”." (ATT is asked for both `personalized` and `notNeeded`
  consent answers, so a reviewer outside the EEA sees it too.)
