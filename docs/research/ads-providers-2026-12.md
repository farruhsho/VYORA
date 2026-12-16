# Rewarded ads: which providers allow "one ad unlocks one episode"

Research date: 2026-12-17. Every page linked here was read on 2026-12-17, unless the line says otherwise.
Scope: brief 6 (one verified rewarded ad unlocks one episode or film, 15 per user per day by default, owner-configurable), decision D-017.

How to read this file:

- A statement with a link comes from that page. Pages marked "search extract" were seen only in a search result, not opened.
- **UNVERIFIED** means no official source was found. Do not build a promise on it.
- Policy wording is paraphrased, except for one short quotation from Google. The exact text is at the link.
- A verdict here is our reading of public policy. It is not a clearance from the network, and it is not legal advice.
- AdMob and Ad Manager technical details (SSV parameter table, key server, test ad unit ids, a Node verification sketch) are already in [monetization.md](monetization.md) section 1 and are not repeated.

## 1. Answer

**Google allows it.** Rewarded ads may unlock an episode, if the reward stays inside our platform, cannot be transferred and is not money. The viewer must choose to watch, must be told the reward first, and must be able to refuse.

| Platform | Provider | Verdict on "watch an ad, unlock an episode" | Server-side verification (SSV) | What to do |
|---|---|---|---|---|
| Android | **AdMob** | **Allowed** | Yes, ECDSA-signed | First provider |
| iOS | **AdMob** | **Allowed** (Apple also allows it) | Yes, ECDSA-signed | First provider |
| Web | **Google Ad Manager** (rewarded for web, or Offerwall) | **Allowed** | The help page says it exists, but the format is not public | First choice for web, after Google approves the account |
| Web | **Yandex Advertising Network** | **Allowed**, and recommended by Yandex for paid sections | **No**, browser event only | Viewers in Russia, and a fallback elsewhere |
| Web | **AppLixir** | **Allowed**, and marketed for premium content | Yes, MD5-signed | Later: needs about 100,000 ad impressions a month |
| Android, iOS | **AppLovin MAX** | **Unclear**: no rule against it found | Yes, SHA-256 hash | Later, as mediation. Ask in writing first |
| Android, iOS | **Unity LevelPlay / Unity Ads** | **Unclear**: the policy speaks of in-app virtual rewards | Yes, MD5 hash | Later, as mediation. Ask in writing first |
| Android, iOS | **Yandex Mobile Ads SDK** | **Unclear**: the content-access advice was found only for web | **No** documented SSV | Russia only, with the weaker-proof limits in section 7 |
| Web, Android, iOS | **Google IMA SDK** | **Not the tool** for rewarded unlocks | No | Only for pre-roll or mid-roll in free episodes, later |
| Android, iOS | **Pangle** | **Unclear**: policy not read | Optional (search extract) | Only as a mediation source |

**15 a day:** none of the pages read sets a daily limit on rewarded ads, so 15 is not forbidden. It is also not promised: the network decides whether an ad is available ("no fill"). Many viewers will not reach 15.

**What blocks launch is accounts, not policy.** Every adapter stays "awaiting configuration" until the founder has an approved account and a real test callback has passed.

## 2. Google: the rule and the evidence

The rewarded policy is the same for AdMob and Ad Manager: [AdMob](https://support.google.com/admob/answer/7313578), [Ad Manager](https://support.google.com/admanager/answer/7496282).

The decisive rule is that the reward must be "only redeemable and usable for an item or service within the publisher's platform". An episode unlocked in our own app or site fits that wording.

What the same policy requires from our unlock screen:

| Rule (paraphrased) | What we build |
|---|---|
| Say what the viewer must do and what they get, before every ad | The button and the sheet name the episode: "Watch an ad to unlock episode 7" |
| The viewer opts in clearly and unambiguously | No autoplay. The ad starts only after a tap on that button |
| The viewer can skip or close it | Close returns to the episode list without a penalty |
| Refusing must not harm normal use | Free episodes, coins and plans stay available |
| Do not ask people to watch in order to support us | Never use such copy |
| Deliver the promised reward | A verified ad always ends in an unlock or a visible, logged failure with a retry |
| No money or money equivalent | Never give cash, vouchers or withdrawable coins for ads |
| The reward cannot be transferred | The unlock is bound to the account |
| Do not suggest that Google checks or endorses the reward | No "verified by Google" text or logo |
| If several ads are needed, say how many | Not needed at 1 ad per unlock. Required if the owner raises the number |

Evidence that Google accepts this for short dramas. A case study shows that the use is accepted in practice, it does not replace the policy:

- Google's own Ad Manager case study of True Digital (Thailand) describes rewarded ads that unlock further short-drama episodes in its app: [True Digital](https://admanager.google.com/home/success-stories/rewarded-ads-and-full-screen-native-ads-drive-70-percent-plus-match-rates-and-3x-higher-ecpm-for-true-digital-drama-shorts/).
- An AdMob case study presents RapidTV, an ad-funded short-drama app: [RapidTV](https://admob.google.com/home/resources/rapidtv-boosts-user-experience-and-da-seven-ltv-by-twenty-one-percent-with-admob-mediation/).

The content itself must also follow the [Google Publisher Policies](https://support.google.com/publisherpolicies/answer/10502938): among other things no sexually explicit content, nothing that promotes or glorifies violence against people, and no infringing content.

## 3. Provider details

### 3.1 AdMob (Android, iOS): allowed

- **SSV.** Google calls our server with a signed GET request that includes `transaction_id`, `user_id`, `custom_data`, `ad_unit`, `key_id` and `signature`: [Android](https://developers.google.com/admob/android/ssv), [iOS](https://developers.google.com/admob/ios/ssv). Cache the public keys for no more than 24 hours.
- **When to unlock.** Google suggests rewarding in the client at once in ordinary cases, but says that waiting for the verified callback can be the better choice where a valid reward is critical. We wait for the callback, because the client never decides access.
- **iOS.** App Review guideline 3.2.2(x) lets an app offer something for watching an ad. Guideline 2.5.18 covers how ads must look and close: [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/). Coins and plans sold inside the iOS app still fall under the in-app purchase rules (3.1.1).
- **Frequency cap.** AdMob offers optional frequency capping: [help page](https://support.google.com/admob/answer/6244508). Our server enforces the 15.
- **Reporting.** The [AdMob API](https://developers.google.com/admob/api/v1/getting-started) uses OAuth 2.0. It needs the account owner's consent once, then a stored refresh token (encrypted at rest). The exact report fields were not read: UNVERIFIED.

### 3.2 Google Ad Manager for web: allowed, account needed

Two ways to show it:

1. **Rewarded ad through Google Publisher Tag.** Works for desktop, tablet and mobile web inventory: [rewarded for web](https://support.google.com/admanager/answer/9116812). Google's [code sample](https://developers.google.com/publisher-tag/samples/display-rewarded-ad) is stricter: it describes pages optimised for mobile with neutral zoom. Expect weaker or no fill on desktop.
2. **Offerwall.** A Google-made message in which a visitor watches a short ad to get access to content: [Offerwall](https://support.google.com/admanager/answer/13860694). It is a message on a page and gives us less control, so it does not suit a per-episode unlock with a daily counter. It is a fallback, and more proof that content access is an accepted reward.

Open point: the help page says that Google's servers send a GET callback after a rewarded web ad, if a verification URL is set on the ad unit. The [GPT reference](https://developers.google.com/publisher-tag/reference) says nothing about its parameters or signature. **UNVERIFIED.** Until Google documents it, or we capture a real callback from our own account, treat web proof as weaker than mobile proof.

Sign-up: a valid AdSense account is needed, and some applicants must speak to a Google representative: [sign-up](https://support.google.com/admanager/answer/7084151). An approved partner can also invite a publisher: [Multiple Customer Management](https://support.google.com/admanager/answer/9825054). Time zone and currency lock after the first order, so choose them with care.

### 3.3 Yandex Advertising Network: allowed on web, no server proof

- **Web rewarded block:** [Rewarded (RU)](https://yandex.com/support/partner/ru/web/units/types/rewarded). Works on desktop and mobile. It is off by default and is switched on by Yandex support on request. Yandex itself suggests access to a paid section or article as the reward. It says the format does not suit ordinary media sites that have no reward mechanism. Consent must be explicit, the reward must really be given, and the close button must not be hidden.
- **Site rules:** start only from a button or another user action, with clear text: [rules](https://yandex.ru/support/partner/ru/yan-rules/site).
- **Proof:** only a browser event (`onRewarded`). No server callback is documented.
- **Mobile SDK:** rewarded ads exist for Android, iOS and Flutter, also with a client event only: [rewarded, Android](https://boost.yandex.com/doc/en/ad-monetization/dev/android/rewarded).
- **Reporting:** [Partner statistics API](https://yandex.ru/dev/partner-statistics/doc/ru/).
- **Risk:** income from a Russian-linked group can raise questions at a bank or a card partner. Ask the bank and a lawyer before signing.

### 3.4 AppLixir (web only): allowed, later

- Sells exactly this use: [product page](https://www.applixir.com/), [content and media page](https://www.applixir.com/for-content-media-platforms/).
- Server callback with an MD5 signature and a transaction id: [callback setup](https://support.applixir.com/applixir-integration/integration-for-html5-sites-apps/step-4-setting-up-local-callback-360053188774). **Security note:** the signature covers `userId` but not `customData`. Put our ad session id in `userId`, never in `customData`.
- Requirements: at least 100,000 ad impressions a month and a $100 payout minimum: [FAQ](https://www.applixir.com/faq/). An older page gives a different entry limit (5,000 daily users), so ask before applying.

### 3.5 AppLovin MAX (Android, iOS): unclear

- The [publisher content policies](https://legal.applovin.com/introduction-to-applovins-publisher-content-policies/) restrict content, children's apps and running inside another mediation. No rule about what the reward may be was found, neither permission nor prohibition.
- The app must be live in an official store and the account must be approved, so MAX cannot be the launch provider.
- Server callback: [S2S rewarded callback](https://support.axon.ai/en/max/advanced-features/s2s-rewarded-callback-api). It can arrive minutes late and is not sent for test ads. Use `EVENT_TOKEN_ALL`, which hashes all parameters. `EVENT_TOKEN` covers only the event id.
- Reporting: [Revenue Reporting API](https://support.applovin.com/en/max/reporting-apis/revenue-reporting-api).

### 3.6 Unity LevelPlay and Unity Ads (Android, iOS): unclear

- The [Rewarded Ad Inventory Policy](https://unity.com/legal/rewarded-inventory-policy) describes rewards as virtual in-app items and excludes real-world value. An episode unlock is plausibly an in-app item, but the policy does not name content access. Unity may withhold payment for a breach, so get a written answer first.
- Server callback: [server-to-server callback](https://docs.unity.com/en-us/grow/levelplay/platform/settings/server-to-server-callback). Switch the private key on, because the signature is optional.
- Reporting: [Reporting API](https://docs.unity.com/en-us/grow/levelplay/platform/api/reporting), bearer token, 8,000 requests an hour.

### 3.7 IMA SDK: not for unlocks

IMA plays ads inside a video player. No official page describes rewarded ads through IMA for our case. For web, Ad Manager documents Google Publisher Tag. In a [public forum thread](https://groups.google.com/g/ima-sdk/c/dj_eMQNdvDc), the IMA team points mobile developers to the Mobile Ads SDK for rewarded ads. AdSense for Video ended on 2026-05-31 and moved to Ad Manager: [notice](https://support.google.com/adsense/answer/16966307). Use IMA later, only for ordinary video ads in free episodes.

## 4. Countries

Two different questions are often mixed up: where **viewers** can see ads, and where the **company** can be paid.

| Country | Can a company there open AdMob? | Viewers: Google ads | Practical choice |
|---|---|---|---|
| Kyrgyzstan | Yes, listed | No restriction found | AdMob; Ad Manager on web |
| Uzbekistan | Yes, listed | No restriction found | AdMob; Ad Manager or Yandex on web |
| Kazakhstan | Yes, listed | No restriction found | AdMob; Ad Manager or Yandex on web |
| Russia | **No, not listed** | **Paused** | Yandex only, or no ad unlock |
| Turkey | Yes, listed | No restriction found | AdMob; Ad Manager on web |
| India | Yes, listed | No restriction found | AdMob; Ad Manager on web |
| EU | Yes, listed | Consent rules, section 6 | AdMob and Ad Manager with a certified consent tool |
| US | Yes, listed | No restriction found | AdMob and Ad Manager |

- Sign-up list: [AdMob countries](https://support.google.com/admob/answer/16451422). Blocked by US sanctions: [list](https://support.google.com/admob/answer/6163675).
- Russia: Google has paused its ads for users there, and Russia-based publishers cannot earn. Third-party waterfall sources may still serve in AdMob mediation: [Google's notice](https://support.google.com/publisherpolicies/answer/15766875).
- "No restriction found" does not promise fill or price. Fill rate and eCPM for Kyrgyzstan, Uzbekistan and Kazakhstan are **UNVERIFIED** for every network. The financial model must treat them as assumptions until we have our own data.
- Country lists for AppLovin, Unity, AppLixir and Pangle: **UNVERIFIED**.

## 5. Payout to a Kyrgyz company

| Provider | How money arrives | Minimum | Kyrgyzstan |
|---|---|---|---|
| Google (AdSense, AdMob, Ad Manager) | Wire transfer or check; no local bank transfer (EFT) | $100 | **Yes** for AdSense: [payment methods by country](https://support.google.com/adsense/answer/1714397), [thresholds](https://support.google.com/admob/answer/2772208). AdMob follows the same payment pages; confirm in the account |
| Yandex | SWIFT, in USD, EUR, CNY and others, under an Armenian-entity offer | $150 or €100 | Not named, but the page covers "other countries": [foreign companies](https://yandex.com/support/partner/en/payments/with-other-legal-entities), [offer](https://yandex.com/legal/yan_service_offer_arm/) |
| AppLixir | Bank wire, PayPal | $100 | Says it pays worldwide subject to sanctions: [payments](https://support.applixir.com/frequently-asked-questions/payment-questions/applixir-payment-faq-360053980313) |
| AppLovin | ACH, wire, check, PayPal | $100 | UNVERIFIED: [payments](https://support.applovin.com/en/max/faq/faq-applovin-monetization-payment) |
| Unity | Not found | Not found | UNVERIFIED |

Google also checks the postal address with a PIN sent by post, so use an address where letters really arrive. Choose the receiving bank with the sanctions check in [payments-kyrgyzstan-2026-12.md](payments-kyrgyzstan-2026-12.md) section 2.

## 6. Consent duties

- **EEA, UK, Switzerland:** personalised Google ads need a Google-certified consent platform that supports the IAB TCF: [requirement](https://support.google.com/admob/answer/13554116). Without it, only limited or non-personalised ads may be served. Refusing personalised ads must not block the unlock. The viewer simply gets a non-personalised ad, if one is available.
- **iOS:** tracking across apps needs Apple's permission prompt (guideline 5.1.2). Never make that permission a condition of an unlock.
- **AppLixir:** requires a TCF consent signal in the same regions.
- **Children:** no ad unlocks for accounts below the age limit the platform sets. AppLovin bans child-directed apps.
- **Turkey (KVKK), India (DPDP Act), Kazakhstan, Uzbekistan, Kyrgyzstan and US state laws:** not researched in this pass. **UNVERIFIED**, a lawyer must check them before launch in each country.

## 7. What the code must do

### Verification per provider

| Provider | Signature | Retries | Deduplicate on | Trust level |
|---|---|---|---|---|
| AdMob | ECDSA P-256 over the raw query string, Google's public keys | Up to 5, one second apart ([monetization.md](monetization.md) section 1) | `transaction_id` | High |
| AppLixir | `md5(gameApiKey + gameId + userId + tid + secret)` | At least once | `tid` | Medium |
| AppLovin | `EVENT_TOKEN_ALL`: SHA-256 over the sorted parameters plus the event key | Up to 2, 5 s timeout | `EVENT_ID` | Medium to high |
| Unity LevelPlay | `md5(timestamp + eventId + userId + rewards + privateKey)` | 20 in 24 h, then daily for 7 days. The reply must contain `EVENT_ID:OK` | `EVENT_ID` | Medium |
| Ad Manager web | Not documented | Not documented | Our session id | Low until proven |
| Yandex | None | None | Our session id | Low |

### Rules for every provider

1. The server creates an ad session first: user, episode, provider, expiry and a random id. The client passes only that id to the ad SDK.
2. The unlock is written in one database transaction: session row locked, provider transaction id unique, daily counter checked, entitlement and ledger row added.
3. The daily limit counts **verified unlocks**, not started ads, as brief 6 says. Check it when the session is created and again when the reward is written.
4. A repeated callback returns success and changes nothing.
5. While the callback is on its way, the client shows "checking your reward". It never unlocks by itself.

### Providers without server proof (Yandex, and Ad Manager web for now)

This is a real limit, and the admin panel must show it. Such rewards are stored as "client-attested", never as "verified". Protections: single-use server session, minimum elapsed time, account and device caps, risk score, and a separate owner switch that is **off by default**.

**Owner decision needed:** brief 6 asks for a *verified* ad. Strictly read, a client-attested unlock does not meet it. Until the founder accepts the weaker proof, web viewers use free episodes, coins or a plan, and the ad unlock works in the mobile apps.

## 8. Recommended order

1. **Android and iOS: AdMob** with server-side verification. Build and test with Google's test ad units now, then switch to real ids when the account exists.
2. **Web: Google Ad Manager.** Apply for AdSense when the site is live with its own content, then Ad Manager. Capture a real callback before trusting it.
3. **Russia: Yandex**, only if the founder accepts client-attested proof and the bank accepts the income.
4. **Web, second source: AppLixir**, when traffic reaches its minimum.
5. **Mobile mediation (Unity, AppLovin, Pangle):** only after real AdMob data and written answers about episode unlocks.

**Compliant alternatives if a provider refuses the episode reward:**

- ordinary video ads in free episodes, with no reward;
- a small number of in-platform coins as the reward, if that provider's policy allows virtual currency (Unity's does). The coins must be non-transferable and never withdrawable;
- free daily episodes without ads;
- coins or a plan.

Never hide the real purpose from a network: a coin reward must be a real coin reward.

## 9. Changes needed elsewhere (not made here)

| Where | Problem |
|---|---|
| `docs/BUSINESS_RULES.md` BR-510 | 6 sessions per rolling hour sits awkwardly with 15 a day: a viewer who wants 15 episodes needs at least two hours. Decide whether to raise the hourly cap |
| `docs/BUSINESS_RULES.md` BR-520 | Web caps of 2 an hour and 5 a day contradict the 15-a-day default |
| `docs/BUSINESS_RULES.md` BR-214 | Still says 3 ads per unlock and 5 a day. D-017 replaced this |
| `packages/contracts` `AdNetworkSchema`, `WebhookAdNetworkParamSchema`, `AdminIntegrationKeySchema`, and the Prisma enum | No values for Yandex or AppLixir |
| Ad session record | Needs a proof level: server-verified or client-attested |

## 10. Still UNVERIFIED

1. Parameters and signature of the Ad Manager web callback.
2. Whether Ad Manager accepts a Kyrgyz company. No list names the country either way.
3. Fill rate and eCPM in Kyrgyzstan, Uzbekistan and Kazakhstan.
4. Written positions of Unity, AppLovin and Pangle on episode unlocks.
5. Payout of AppLovin and Unity to Kyrgyzstan.
6. AdMob report fields, and the Ad Manager reporting API.
7. Pangle's signature format: seen only as a search extract of its [Android guide](https://www.pangleglobal.com/integration/android-rewarded-video-ads).
8. Privacy laws outside the EEA, UK and Switzerland.
9. AdMob's store-listing and app-ads.txt requirements: not read in this pass.
