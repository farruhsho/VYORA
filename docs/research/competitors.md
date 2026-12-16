# VYORA: Competitive Intelligence (Founder Brief §5.1)

Version 1, 2026-12-16. Owner: Product Research agent. Scope: TikTok, Instagram Reels, YouTube Shorts, Netflix, ReelShort, DramaBox, ShortMax, GoodShort, plus DramaWave/FreeReels, NetShort, FlexTV, MoboReels, Kalos TV, ReelRush, PineDrama, Melolo and My Drama.
Method: desk research only. No apps were installed, no accounts were created, nothing was bought. This document records **product principles**, not designs or assets. Nothing here may be copied as UI, copy, art or IP.

**Evidence legend**
- `[S#]`: a source I opened and read this session (see §10). Store-listing data is from the **US storefront, captured 2026-12-16**, unless stated otherwise. Store prices vary by region and by A/B test, so treat them as observed points, not price lists.
- `[W#]`: **UNVERIFIED (search snippet)**. The URL came up in web search but I could not open or read the page. Treat as indicative only.
- `(MK)`: **UNVERIFIED (model knowledge)**.
- `low-rel`: the source is an affiliate/SEO guide or user reviews. Use it for direction only.

---

## 0. TL;DR

1. **The category is huge but maturing in the US.** Global short-drama downloads were >850M in Q1-2026 (+140% YoY). IAP grew only +20%, to ~$750M [S17]. In the US, 68% of 2026 downloads came from paid ads. MAU is up 93%, yet net IAP fell 7% / 33% / 28% YoY in Q1-Q3 2026, and average churn is ~60% [S18]. Growth is moving to SE Asia (32% of downloads), LatAm (23%) and India (22%) [S17], and to **free, ad-supported apps**: FreeReels is #1 by downloads [S17], PineDrama is TikTok's [S19], Melolo [S20], and Hongguo has 168M DAU in China [S20].
2. **Every leading app has converged on the same hybrid model.** First ~8-10 episodes free, then per-episode coins, rewarded-ad unlocks and weekly VIP. Among short-drama apps, 93% sell IAP, 86% sell subscriptions and 67% run ads. Apps that use all three take ~93% of category store revenue [S13].
3. **Free sample:** a typical drama gives **8-9 free episodes out of ~48-60 (≈16-18%)** [S14]. The founder default of "episodes 1-10 free" is at or slightly above market.
4. **Price per locked episode:** ReelShort charges ~60 coins ≈ **$0.60**. A typical series costs ~$28 to finish, and the longest cost >$120 [S15][S16]. Coins converge on **100 coins ≈ $1** (GoodShort: 500 coins for $4.99, up to 2,500 for $24.99 [S6]).
5. **Subscriptions are mostly weekly, with poor renewal.** Weekly plans are 88.5% of short-drama recurring revenue, and the most common weekly price is $9.99 (twice the Entertainment norm). First-renewal rate is 31.1% vs 44.3% for other Entertainment apps, and 6-month retention is 1.8% vs 8% [S13]. US listings show weekly plans at $5.99-$29.99 and monthly at $36.99-$49.99 [S4]-[S12].
6. **Users complain mostly about opaque monetization.** In 1-3★ reviews: coin paywall 29%, subscription/billing 23%, coins vanished or not restored 18%, machine-translated catalog 17%, ads/upsells after paying 13% [S30] (low-rel sample).
7. **Regulators are targeting these exact mechanics.**
   - EU DSA: preliminary finding against TikTok's infinite scroll, autoplay, push notifications and recommender [S28]. TikTok Lite's watch-for-rewards programme was withdrawn from the EU [W6].
   - EU CPC principles on virtual currency: show the real-money price, never force over-purchase [W11].
   - US auto-renew enforcement: ROSCA and California AB 2863 [W12][W13].
   - UK ASA banned a DramaWave ad for sexual and violent content [S29].
8. **The big platforms set the UX baseline:**
   - a vertical feed with a persistent "go deeper" path to long-form: Netflix Clips [S22], YouTube Shorts related-video link [W4];
   - an editable algorithm: Instagram "Your Algorithm" [S23], TikTok Manage Topics [W5];
   - time-limit tools: the YouTube Shorts timer [W3].
9. **Where VYORA can win:**
   - (a) a **legible, honest economy**: money equivalents, a fixed price per series shown up front, Premium unlocks everything;
   - (b) AI production cost lets us charge **less per episode**;
   - (c) **localization breadth**, including Russian and Central Asian languages. ReelShort and DramaBox list no uz/kk/ky UI languages [S1][S4];
   - (d) **one wallet across web and apps**.
10. **Recommended default economy (§8):**
    - 10 free episodes; 100 coins per $0.99; **40 coins per episode**;
    - coin packs from $0.99 to $99.99 with 0-30% bonus;
    - **Weekly $7.99 / Monthly $19.99 / Annual $99.99**;
    - 1 rewarded ad = 1 episode, max 10 a day; check-in pays 140 coins a week;
    - earned coins expire after 30 days, purchased coins never expire.

---

## 1. Market snapshot (numbers that drive the economy)

| Metric | Value | Source |
|---|---|---|
| Global short-drama (SD) downloads, Q1-2026 | >850M, +140% YoY; 6 SD apps in the worldwide top-40 | [S17] |
| Global SD IAP, Q1-2026 | ~$750M, +20% YoY; DramaBox and ReelShort ~$140M each | [S17][S20] |
| Download geography, Q1-2026 | SEA 32%, LatAm 23%, India 22% (>75% combined) | [S17] |
| Daily time in SD apps | 25 min/day globally (Apr-2026, +85% vs Jan-2025); SEA ~40 min; OTT flat ~35 min | [S17] |
| US, 8 leading apps, 2026 YTD | 68% of downloads paid; MAU +93%; net IAP -7% / -33% / -28% YoY (Q1-Q3); churn ~60% (PineDrama 66%, GoodShort 64%, ReelShort 63%, NetShort 50%); 13 sessions and 71 min per user per week | [S18] |
| US IAP by app (approx.) | ReelShort ~$300M (2025) / ~$100M (2026 YTD); DramaBox ~$164M / ~$104M; GoodShort ~$96M / ~$57M; NetShort ~$61M / ~$52M; DramaWave ~$53M / ~$58M | [S18] |
| Conversion (RevenueCat medians) | 5.5% of installs pay within 35 days (vs 1.6% Entertainment); revenue per install at D14 $0.83 (vs $0.15); first-month revenue per payer $23.85 | [S13] |
| Subscription structure | Weekly = 88.5% of recurring revenue; most common weekly price $9.99; first renewal 31.1%; 6-month retention 1.8% | [S13] |
| Platform split | Android = 76% of SD downloads; iOS = 58% of SD store revenue | [S13] |
| Concentration | Top-10 apps take ~78% of SD store revenue; the long tail (~70% of apps) gets 1.5% | [S13] |
| AI content | 62% of ReelShort's 1,961 dramas carry its AI label | [S14] |
| China free model | Hongguo (ByteDance, free and ad-supported) had 168M DAU in Jul-2026 | [S20] |

**Implications:**
- Paid acquisition is the dominant cost, which makes retention and organic discovery (feed, sharing, SEO-able web) VYORA's main lever.
- IAP growth is now in SEA, LatAm and India, where an **ad-first** economy is needed.

---

## 2. Short-drama app matrix (US storefront unless noted)

| App (seller) | Store signal | Free eps / price per episode | Coin packs | Subscriptions | Ads & free-earn paths | UI languages | Notable |
|---|---|---|---|---|---|---|---|
| **ReelShort** (NewLeaf Publishing) | 4.7★ / 547K ratings; #63 Entertainment; 18+ [S1] | Typically 9 free of 50 [S14]; **60 coins/ep ≈ $0.60** [S15][S16]; typical cost to finish ≈ $28, longest >$120 [S16] | One-time SKUs $4.99-$29.99 [S1]; 500 coins = $4.99 [S16]; $9.99 → 1,000 + 150 bonus [W23] | 7-day auto-renew; SKUs at $19.99 [S1]; "weekly pass" $14.99 [S16]; weekly $5.99 / yearly $99.99 [W23]; PK store lists a "Subscription with AD" SKU [S3] | Developer replies list daily check-in, ads for coins, ads to unlock episodes, daily tasks on a Rewards page, and daily coupons from a "Coming Soon" shelf [S2][S3] | EN + 21 (incl. ru, hi, ar, tr, id, th, vi; **no uz/kk/ky**) [S1] | Interactive live-action "choose what happens" stories [S3]; US engagement leader [S17] |
| **DramaBox** (STORYMATRIX) | 4.8★ / 918K; #22; 18+, contains ads [S4] | 9 free of 50 [S14]; per-episode price not published; third-party figures conflict [W26] | "Special offer" $4.99 / $9.99 / $19.99 [S4] | Memberships $5.99 / $17.99 / $19.99 [S4] | Developer: free coins via tasks or ads; a subscription unlocks all dramas [S4]. DramaBox Lite: ad-for-coins prompt; paywall with weekly/monthly/annual plans, **countdown timer and crossed-out prices**; ATT and push prompts at launch [S31] | EN + 15 (no ru, hi) [S4] | Global #1 grossing (~$140M in Q1) [S17]; 39% of the group's US ad spend [S18]; reviews complain about "subscription + coins" [S30] |
| **ShortMax** (SHORTTV) | 4.6★ / 184K; #56; 18+ [S5] | 8 free of 27 [S14]; ~60 coins/ep, with the price reportedly shown only when the balance is low [W20 low-rel] | One-time $3.49-$24.99 [S5] | "Weekly Pass Pro" $9.99 / $19.99 [S5] | Check-in ~25-30 coins/day; ~25 coins per ad, ~6 ads/day [W20 low-rel] | EN + 19 [S5] | Also a supplier to TikTok Minis and PineDrama [W8] |
| **GoodShort** (Singapore New Reading Tech) | 4.9★ / 548K; #41; 13+ [S6] | 9 free of 60 [S14] | **Flat 100 coins/$1**: 500 for $4.99 … 2,500 for $24.99; no bonus listed [S6][S7] | Weekly VIP $5.99 / $9.99 / $19.99, plus "Weekly Membership" $19.99 [S6] | Users report ~4 coins per ad [W21] | EN + 15 [S6] | US Q3-2026 revenue -44% [S18]; complaints centre on billing and heavy upsell popups [S30] |
| **DramaWave** (SKYWORK AI; Kunlun group per [W18]) | 4.9★ / 225K; **#11**; 16+ [S10] | n/a | Offers $6.99 / $9.99 / $19.99 [S10] | Weekly VIP $7.99 / $19.99; **Monthly VIP $36.99** [S10]; yearly $199.99 [W22] | Contains ads [S10] | **32 languages** (widest found) [S10] | Same developer as **FreeReels** (free, #1 SD app by downloads, 100M+ installs [S17][W24]); UK ASA ruling against a sexual/violent ad (Feb 2026) [S29]; US downloads +384% in Q3 [S18]; Kunlun dubbing desk covers 38 languages [W18] |
| **NetShort** (NETSTORY) | n/a | Reviewers want 25 coins/ep (current price is higher) [W10] | One-time $9.99-$19.99 [W10] | Weekly VIP $19.99-$29.99; Indonesia Rp 349-399k; Vietnam ₫349-499k [W10] | VIP = no ads, HD, offline download [W10]; free users report heavy ads [W10] | n/a | #3 by global downloads; IAP challenger in JP/KR/SEA [S17]; lowest US churn [S18] |
| **FlexTV** (YUDER) | 4.5★ / 7.5K; 13+ [S11] | Changelog mentions a "Limited Free" feature [S11]; complaints that episode price rises deeper into a series [W27] | One-time $4.99-$29.99 [S11] | **Weekly $29.99, Monthly $49.99** [S11] | Contains ads [S11] | EN + 14 [S11] | Most bug and playback complaints [S30] |
| **MoboReels** (CHANGDU HK) | 4.5★ / ~41K; 17+ [S8] | n/a | Coins $9.99-$49.99; **"Check-in Rewards Pack" $14.99 / $19.99 / $28.99** [S8] | Weekly $19.99 / $29.99; Monthly $49.99 [S8] | n/a | English only [S8] | Est. ~$1-2M/month [S8] |
| **Kalos TV** (Storyverse) | 4.5★ / 13K; 13+ [S12] | n/a | "Standard Gear" $6.99-$24.99; **"Coin Package Week" $14.99 / "Month" $29.99** [S12] | Auto-renewing "vip free week" $19.99 / $24.99 [S12] | Reviewers call check-in rewards meagre and praise ad unlocks [S12] | EN + 11 [S12] | "TopShort" **could not be verified** as a current app, so it is excluded |
| **ReelRush** (Beijing Yueying Xinghe) | Released Dec-2025 [S9] | n/a | Coins $9.99-$24.99 [S9] | Weekly $19.99 / $24.99 / $29.99; Monthly $49.99 [S9] | n/a | EN | Long-tail example: est. <$50K/month [S9] |
| **PineDrama** (TikTok) | Launched 16 Jan 2026 in US and BR [S21]; top-10 iPhone free chart in US, BR, TH [S19] | **All free**; ~1-min episodes [S21] | None | None | Ad-free at launch [S21], ads added later [S19] | n/a | Discover tab (All / Trending), endless personalized vertical feed, watch history, favorites, comments, full-screen mode [S21]; 82% paid downloads, 66% churn, near-zero IAP [S18] |
| **Melolo** (ByteDance) | Launched Nov-2024 in ID and PH [W9] | All free [W9] | n/a | n/a | Ad-supported audience in Indonesia [S20] | n/a | Built on the Hongguo free playbook [S20] |
| **My Drama** (Holywater) | n/a | n/a | n/a | n/a | n/a | n/a | Fox equity stake plus 200 vertical titles [S13]; sister apps **My Muse (AI series)** and Freebits (ad-supported) [S20]; strong revenue gains [S17] |

**Pricing observations:**
- Coins are roughly 100 coins per $1 with 0-15% bonus.
- The main US weekly price point is $19.99, with cheaper weekly SKUs ($5.99-$9.99) as entry or A/B tiers.
- Monthly plans ($36.99-$49.99) cost about 2-2.5× a weekly plan, which pushes users toward weekly.
- **Coin subscriptions** that pay coins out daily ("Coin Package Week/Month", "Check-in Rewards Pack") are an emerging pattern. That they require a daily check-in to claim is my inference from the product names.

---

## 3. Big-platform benchmarks

| Platform | Feed & discovery | Series / episodic | Viewer monetization | Controls & wellbeing | What VYORA takes (principle) |
|---|---|---|---|---|---|
| **TikTok** | Full-screen vertical For You / Following feeds, autoplay, actions on a right-side rail (MK). "Manage topics" sliders, reachable from Settings and from a post via Share → Why this video [W5] | "Series" paywalled collections: up to 80 videos of up to 20 min, $0.99-$189.99 (2023 terms) [W7]. **TikTok Minis** microdrama section in-app (late 2025) [S21]. Standalone **PineDrama** [S21] | Ads; coins for creator gifts (MK); Series one-off purchases [W7] | EU preliminary finding: infinite scroll, autoplay, push and recommender are addictive by design, and existing screen-time tools are ineffective [S28]. Lite rewards programme withdrawn in EU [W6] | Feed as the top of the funnel into series; explain "why this video"; topic controls; **no rewards for raw watch time** |
| **Instagram Reels** | Full-screen vertical feed (MK). **"Your Algorithm"** shows top interests, lets users add or remove topics, gives an AI summary of what shapes recommendations, adds "From [topic]" labels, and can be shared to Story. Rolled out to Reels Dec-2025, Explore Apr-2026, Feed Jun-2026 [S23] | None native | Ads; UK ad-free subscription £2.99 web / £3.99 iOS-Android, the gap being store fees [W16] | Topic editing | **User-editable taste profile** with visible reasons; **web price lower than in-app** where policy allows |
| **YouTube Shorts** | Shorts feed. Each Short can carry one **"related video"** link to long-form or live [W4] | Playlists (MK) | Ads between Shorts (MK); Premium $15.99 / Lite $8.99 (US 2026) [W2] | **Daily Shorts feed time limit** (Oct-2025), dismissible; non-dismissible for supervised teens, parents can set 0 min [W3] | Persistent link from clip to full series; **opt-in daily limit** |
| **Netflix** | Mobile redesign (30 Apr 2026, global 25 Aug 2026). **"Clips"** is a vertical feed of scenes from series and films with save-to-My-List, share and Explore; search moved to the bottom nav; collections, podcasts and live coming [S22] | Full seasons; Continue Watching, Top-10 rows (MK) | Monthly only: $8.99 with ads / $19.99 Standard / $26.99 Premium (US, Mar-2026) [W1]. No per-episode payment | Profiles and maturity ratings (MK) | Clips feed = discovery that **lands in a series, not an endless loop**; premium, uncluttered presentation; simple plans |

---

## 4. Cross-cutting analysis (the 12 dimensions in brief §5.1)

### 4.1 Feed and episode discovery
- **Two surfaces:**
  - a **vertical hook feed** (TikTok, Reels and Shorts style; also Netflix Clips and PineDrama's endless feed [S21][S22]);
  - a **series catalog** with shelves (Popular / Trending / Categories / trope filters [S31]) and a pre-typed "Most trending" search [S31].
- SD apps open **straight into content, skipping onboarding**: DramaBox Lite lands on the "Popular" feed in the first second [S31].
- Discovery is built around tropes ("hidden identity", "powerful male lead" filters [S31]). The catalog is long-tail and AI-heavy [S14].
- *Implication:* VYORA needs both the hook feed and the series catalog. Every feed item must carry a one-tap **"Watch from Ep 1 / Continue Ep N"**, the pattern behind Netflix Clips "go deeper" [S22] and YouTube's related-video link [W4].

### 4.2 Free-episode strategy
- Free episodes are set **per series**. The typical drama has 8-9 free of ~48-60. About 1 in 10 dramas gives away ≥25% of episodes and about 1 in 7 gives ≤5. The same drama can have a different free count on different apps [S14][S16].
- The paywall is placed at a story peak. RevenueCat says the ad, episode, price and payment moment are designed as one journey [S13]. Claims that scripts are written backwards from the paywall position are UNVERIFIED (search snippet, source unclear). Reviewers call this a "cliffhanger-timed paywall" [S30].
- Other free paths: ad-unlocks, check-in coins and tasks [S2][S4]; "Limited Free" windows [S11]; daily coupons from a Coming Soon shelf [S3]; wait-for-free daily unlocks (KakaoPage/Webtoon pattern, MK).
- *Implication:* keep the brief's **10 free** default, configurable per series. Place the lock at the end of the first story arc, not mid-scene. Fixed rules shown up front build trust.

### 4.3 Episode locking UI (pattern, not design)
- Episode grid or bottom sheet with lock badges. At a locked episode, a sheet offers **coins / watch ad / VIP** [S2][S4][S31] (layout detail is MK).
- Complaints:
  - the price is only discoverable at the lock, or when the balance runs out [W20][S30];
  - "coin math" is confusing [S30];
  - the price per episode rises deeper into a series [W27].
- *Implication:* VYORA shows **price per episode, total remaining cost and its money equivalent on the series page, before Ep 1**. The price never escalates within a series.

### 4.4 Coin pricing and packs
- The base rate converges on **~100 coins per $1**. Pack ladders run $0.99/$3.49/$4.99 up to $49.99 [S5][S6][S8]. Bonuses run 0% (GoodShort [S6]) to ~15% (ReelShort $9.99 → 1,150 [W23]).
- ReelShort's ~60 coins per episode means a 50-episode drama with 9 free costs ≈ $28 [S16].
- "Special offer" and first-purchase SKUs exist ($4.99-$19.99) [S4][S10].
- Coin subscriptions ("Coin Package Week/Month") [S12][S8].
- *Implication:* one currency, a round rate, a clear money equivalent, and a full-series bundle so no one buys episode by episode at a premium.

### 4.5 Rewarded ads
- Used as both an **unlock path** ("watch ads to unlock episodes") and a **coin faucet** [S2][S3][S4]. ReelShort's PK store lists a cheaper "Subscription with AD" SKU [S3].
- Reported generosity varies:
  - ~4 coins per ad on GoodShort [W21];
  - ~25 coins per ad, ~6/day on ShortMax [W20];
  - up to 20 ad unlocks a day on ReelShort (anecdote) [S32].
- AdMob policy:
  - **explicit opt-in** before a rewarded ad (except rewarded interstitials, which need a decline screen);
  - clear disclosure of the action and the reward;
  - the reward must be delivered on completion;
  - the ad must be skippable or dismissible;
  - no direct-monetary rewards [S26].
- Server-side verification sends `transaction_id`, `user_id`, `custom_data` and `reward_amount`, signed with ECDSA, with up to 5 retries [S27].
- Free users of some apps report **six ads for one short episode** [W10].
- *Implication:* 1 verified ad = 1 episode. Show the ad count up front, cap it per day, and never stack hidden extra ads.

### 4.6 Subscriptions
- Weekly plans dominate: 88.5% of recurring revenue; weekly price $9.99 (mode) to $29.99 [S13][S11]. Monthly runs $36.99-$49.99 [S8][S9][S10][S11]. Yearly runs $99.99-$199.99 [W22][W23].
- Apple's minimum auto-renew period is 7 days [S24], which is why weekly is the floor.
- Retention is poor: first renewal 31.1% [S13]. The billing complaint share is high: 23% of negative reviews, mentioning auto-renew surprises, refused refunds, a pre-selected yearly plan framed as a weekly price, and charges after cancel [S30][W19].
- "VIP" doesn't always unlock everything, and ads continue after paying [S30]. Contrast DramaBox's own claim that a subscription unlocks all dramas [S4].
- Netflix and YouTube are monthly or annual only, at $8.99-$26.99 a month [W1][W2].
- *Implication:* highlight **Monthly** as the default plan; Weekly is available but never dark-defaulted; Annual is the value plan. **Premium = everything, ad-free.**

### 4.7 Check-in, daily bonus and tasks
- Standard: daily check-in, ad tasks, daily tasks on a Rewards page, a new-user bonus, coupons [S2][S3][W20]. ReelShort ships "Earn more coins" reward updates [S1].
- Check-in values are small (~25-30 coins a day ≈ half an episode [W20]). Users call them meagre [S12].
- Coin subscriptions tie value to **daily return** [S8][S12].
- *Implication:* check-in should be generous enough to matter (~3 episodes a week). Never punish a missed day (no streak reset). Rewards go for content actions (finish a series, follow), not raw scrolling time (TikTok Lite precedent [W6]).

### 4.8 Retention mechanics
- Cliffhanger endings, continue-watching, favorites, history [S21]. Push notifications and lock-screen re-engagement [S13]. Coming Soon shelf [S3]. Interactive choice stories [S3]. Content drops and in-app events [S17].
- In the US, retention is weak: churn ~60% and 6-month retention 1.8% [S13][S18]. Growth is being bought, not retained.
- *Implication:* VYORA's retention levers are:
  - a **release calendar** with follow and remind-me;
  - **new-episode pushes for followed series only**;
  - a series-complete → "next series for you" handoff;
  - optional weekly drops;
  - quality, since AI makes volume cheap and taste is the differentiator.

### 4.9 Recommendation presentation
- Big platforms now **show and let users edit** the model: Instagram's Your Algorithm [S23], TikTok's Manage Topics and "Why this video" [W5].
- SD apps show "Trending", "Popular" and trope rows without explanations [S21][S31].
- The brief §9 asks for a transparent, measurable ranking with user controls. *Implication:* show reason chips ("Because you watched…", "Trending in {country}"), offer topic and trope controls, "Not interested" and "Reset". Provide a non-personalized option (MK: DSA requires one for very large platforms; it is good practice for us).

### 4.10 Localization and markets
- UI languages: DramaWave 32, ReelShort 22, ShortMax 20, DramaBox 16, GoodShort 16, FlexTV 15, Kalos 12, MoboReels 1 [S1][S4][S5][S6][S8][S10][S11][S12].
- ReelShort lists Russian, Hindi, Arabic and Turkish. **None of the leaders lists Uzbek, Kazakh or Kyrgyz** [S1][S4]. That gap is white space for VYORA's founder language list.
- Dubbing is industrializing: Kunlun's dubbing desk covers 38 languages from 2 CNY/min [W18]. Users punish poor machine translation (17% of negative reviews [S30]).
- Downloads come mostly from SEA, LatAm and India [S17]. **The founder's initial list (brief §13) has Spanish but no pt-BR, Indonesian, Thai, Vietnamese or Filipino** (open question Q3).
- Regional pricing in store listings: ReelShort PK weekly ≈ Rs 1,700 [S3]; NetShort ID Rp 349-399k [W10]. Some apps barely discount.

### 4.11 Mobile UX patterns
- No onboarding: content first [S31]. Guest mode with a coin incentive to register later [W29].
- Social-login bottom sheet triggered when the user tries to save a list [S31].
- Variable playback speed 0.75-2× [W28]; full-screen "clean" mode [S21]; offline download for VIP [W10]; history editing [S31].
- Anti-pattern: **ATT and push permission prompts in the first seconds** [S31].
- *Implication:* guest-first, register at the first "save" or purchase (supports brief §9.3 guest → account progress merge). Ask for permissions in context, at "Follow series → notify me".

### 4.12 International expansion and acquisition
- Paid UA drives 68-82% of downloads [S18]. Top platforms spend heavily on marketing [S13].
- PineDrama has a traffic advantage through TikTok, which lowers its acquisition cost [S19].
- Ad creatives create regulatory risk [S29].
- *Implication:* VYORA's web client (SEO-indexable series pages, shareable episode-1 links) and **clip sharing** (Netflix Clips share [S22]) are its low-CAC channels.

---

## 5. Complaints and regulation: evidence → required response

| Issue | Evidence | Rule / regulator | VYORA response |
|---|---|---|---|
| Opaque coin pricing | 29% of 1-3★ reviews; "coin math" [S30]; price shown only at the lock [W20] | EU CPC principles: show real-money price, avoid hidden costs, limit currency complexity [W11] | Money equivalent everywhere; price table on the series page |
| Price escalation in a series | [W27] | CPC hidden costs [W11] | Price fixed per series; changes apply only to new viewers, with notice |
| Auto-renew surprises; charges after cancel; minors buying £19.99 weekly | [S30][W19] | Google Play subscription policy (disclose cost, frequency, trial conversion; in-app cancel path) [S25]; Apple 3.1.2 (no bait-and-switch, describe value) [S24]; US ROSCA enforcement, FTC ANPRM Mar-2026 [W12]; California AB 2863 (express consent, online cancel, annual reminder) [W13] | Renewal price and period at equal prominence; cancel deep link in Settings; reminders; no trials at launch |
| Annual shown as monthly; yearly preselected | [S30] | Google Play lists annual plans shown mainly as a monthly cost as a violation [S25] | Show the billed amount as the headline; per-week or per-month only as secondary |
| Purchased coins expiring or vanishing | 18% [S30] | Apple 3.1.1: IAP currency may not expire; restore mechanism needed [S24] | Purchased coins never expire; server ledger; restore |
| Double paywall; ads after paying | 13% [S30] | Apple 3.1.2(c): describe what the user gets [S24] | Premium = all episodes, no ads |
| Countdown timers and crossed-out prices | DramaBox Lite paywall [S31] | (MK) EU price-indication and unfair-practices rules on false urgency and reference prices | Real deadlines only; reference price = our own prior price |
| Rewards for watching / addictive loops | TikTok Lite EU withdrawal [W6]; DSA TikTok preliminary findings [S28] | DSA risk assessment; EU push against infinite scroll and night-time push [S28] | No watch-time rewards; break reminders; quiet hours; opt-in limits |
| Rewarded ads without consent | AdMob policy [S26] | AdMob/Ad Manager reward policies [S26]; brief §10.2 | Opt-in only; SSV before grant [S27] |
| Sexual or violent ad creatives in general placements | ASA v Skywork (DramaWave), 18 Feb 2026 [S29] | UK CAP Code 1.3 / 4.1 [S29]; Apple 2.3.1(a) misleading marketing [S24] | Creative policy + review; age-gated placements |
| Machine-translated catalog | 17% [S30] | Quality, not legal | Human QA gate per language (also RISKS R-006) |
| AI-generated realistic video unlabelled | ReelShort labels AI dramas [S14] | EU AI Act Art. 50(4) deepfake disclosure applies from 2 Aug 2026; Art. 50(2) marking has transition to 2 Dec 2026 for systems already on market [W17] | "AI-generated" badge on series and episodes, plus C2PA/watermark metadata (MK) |
| Store-fee arbitrage, web prices | Meta's web price is lower than mobile [W16]; US iOS external links allowed since May-2025, with Apple commission back after a Dec-2025 appeal ruling (amount pending) [W14]; Google US external links: 10% / 20% fees [W15]; Sensor Tower suspects spend moving off-store [S18] | Store policies by country | Web checkout as a first-class channel; in-app links only where allowed (see RISKS R-002) |

---

## 6. Product principles VYORA should adopt

| # | Principle | Why (evidence) |
|---|---|---|
| P1 | **Hook feed → series door.** Every feed card offers one tap to Ep 1 or Continue Ep N; the feed is the top of the funnel, the series is the product | Netflix Clips [S22], YouTube related video [W4], PineDrama [S21] |
| P2 | **Generous, predictable free sample.** Default 10 episodes (~15-25% of a series), set per series and shown before play; the lock sits at the end of the first arc | Market 8-9 free [S14]; brief §10 |
| P3 | **Price legibility.** The series page shows free range, coins per episode, money equivalent, remaining total and a bundle price. Prices never escalate within a series | Complaints [S30][W20][W27]; CPC [W11] |
| P4 | **One currency, one round rate** (100 coins ≈ 1 USD price tier). No gems, tickets or second currency | CPC: limit currency complexity [W11] |
| P5 | **Three honest unlock paths side by side** (coins, verified ad, Premium), with no pre-selection of the most expensive | [S2][S4][S26] |
| P6 | **Premium means everything**: all episodes including premium series, ad-free, early access, HD, offline. Never a second paywall | [S30]; brief §10.3 |
| P7 | **Subscription honesty**: billed amount and period as headline; Monthly highlighted; in-app cancel link; renewal reminders; no free trial by default | [S13][S25][S24][W13] |
| P8 | **Respect time**: rewards for content actions only; no streak resets, fake timers or rewards for scrolling; opt-in daily limit; quiet hours; break reminders | [S28][W6][W3] |
| P9 | **Verified rewards and an immutable ledger.** Grant only on SSV; show the ledger to the user | [S27]; brief §10.1-10.2 |
| P10 | **Wallet transparency**: purchased vs earned balances, expiry dates, full history; earned coins spent first | [S24][S30] |
| P11 | **Controllable, explained recommendations**: reason chips, topic and trope controls, "Not interested", reset, non-personalized mode | [S23][W5]; brief §9 |
| P12 | **Context-timed permissions**: notification ask at "Follow → notify me"; tracking consent never at first launch | [S31] (anti-example) |
| P13 | **Guest-first**: watch free episodes without an account; register at first save or purchase; merge progress | [S31]; brief §9.3 |
| P14 | **Localization quality before breadth**: per-series glossary from the Story Bible; human QA on top titles; subtitle + dub toggle; original-language label | [S30][W18]; RISKS R-006 |
| P15 | **AI transparency**: badge AI-generated series and synthetic voices; keep provenance metadata | [S14][W17] |
| P16 | **Responsible acquisition**: ads show real content from the advertised series, are age-appropriate and placement-checked | [S29][S24] |
| P17 | **Release rhythm**: Coming-soon shelf with remind-me, follow-based pushes only, weekly drops | [S3][S13] |
| P18 | **One wallet, one entitlement across web, Android and iOS**, with per-store price parity rules | Brief §1; [W14][W15] |
| P19 | **Ad-first mode per region** (higher ad caps, lower prices) where ARPPU is low; paywall-first where it is high | [S17][S18][S19][S20] |
| P20 | **Guardrail metrics alongside revenue**: refund rate, billing-complaint rate, cancel-flow completion, ad-unlock share | [S30] |

## 7. Anti-patterns VYORA must not ship

| # | Anti-pattern | Evidence |
|---|---|---|
| AP1 | Price revealed only at the lock or when the balance runs out | [W20][S30] |
| AP2 | Per-episode price rising deeper into a series | [W27] |
| AP3 | Auto-unlock or auto-spend **on by default**; silent coin deduction | (MK) + complaints [S30] |
| AP4 | Weekly plan as a dark default; yearly preselected but framed as a weekly price; annual priced mainly as a monthly figure | [S30][S25] |
| AP5 | Trials or intro prices that convert silently; SKU names like "vip free week" on auto-renewing plans | [S12][S25] |
| AP6 | Hard-to-cancel or post-cancel charging; cancel only on one platform with no guidance | [W19][W12][W13] |
| AP7 | VIP that doesn't unlock everything; ads shown to payers | [S30] |
| AP8 | Expiring **purchased** coins; no restore | [S24][S30] |
| AP9 | Fake countdowns, fake strikethrough prices, "only today" offers that are always on | [S31] (pattern) |
| AP10 | Rewards for raw watch time; streak loss; daily-claim-or-lose coin subscriptions | [W6][S8][S12] |
| AP11 | Forced or non-skippable ads; ads mid-episode; rewarded ads without opt-in; several hidden ads per unlock | [S26][W10]; brief §10.2 |
| AP12 | Granting rewards from client callbacks, or showing "success" before verification | [S27]; brief §2.4 |
| AP13 | Sexualized, violent or misleading ad creatives; serving them in general-audience apps | [S29][S24] |
| AP14 | Multiple currencies or confusing coin math | [S30][W11] |
| AP15 | ATT and push prompts before the user has seen value | [S31] |
| AP16 | Unreviewed machine-translated catalogs | [S30] |
| AP17 | Upsell popup spam (repeated modals per session) | [S30] |
| AP18 | Infinite autoplay with no break reminders; night-time push | [S28] |
| AP19 | Rewarding or forcing ratings and reviews | Apple 3.2.2(x) [S24] |
| AP20 | Pack sizes that force over-buying (e.g., cheapest pack far above one episode) | CPC [W11] |

---

## 8. RECOMMENDED DEFAULT ECONOMY for VYORA

> **This is a recommendation, not a decision.** These are launch defaults to configure in Super Admin and A/B test. All prices are US anchors; other countries use store price tiers plus the regional rules in §8.9. Founder sign-off is required (see §9).

### 8.1 Design goals
1. About **30-50% cheaper to finish a series than ReelShort** (~$28 [S16]; see §8.10). AI production lowers cost per episode, and price is a visible wedge.
2. **Premium is the obvious choice for bingers**, coins for occasional viewers, ads for the price-sensitive.
3. A patient non-payer can finish a series in **~5 days**. That converts in ad-first markets without making paying pointless.
4. Every number is admin-configurable per series, per region and per platform (brief §10, §15.1).

### 8.2 Unlock rules
| Rule | Default | Notes |
|---|---|---|
| Free episodes | **Eps 1-10** (brief §10) | Per-series override. For series under 30 eps use `ceil(25% × count)`, minimum 5. Free count is shown before play |
| Locked episodes | Ep 11+ | Unlock with coins, a verified ad, Premium, promo or admin grant (brief §10) |
| Price stability | Fixed per series for a user once they start it | Price changes apply only to users who haven't started the series |
| Auto-unlock next episode | **Off** by default | If the user turns it on, a per-series coin budget is set and a toast shows each spend |
| Full-series bundle | **20% off the remaining locked episodes** | Shown on the series page and in the lock sheet |
| Wait-for-free (optional, Phase 2) | Off | 1 free unlock per 24 h per followed series (MK pattern from webtoon platforms); experiment in ad-first regions |

### 8.3 Coin unit and pack ladder (US)
Reference rate: **100 coins = the $0.99 tier**, so 1 coin ≈ $0.01. The UI always shows the local-currency equivalent at the user's best pack rate, e.g. "40 coins (≈ $0.33-0.40)".

| Pack | Price | Base coins | Bonus | Total | Effective $/100 coins |
|---|---|---|---|---|---|
| Starter | $0.99 | 100 | 0 | 100 | 0.99 |
| Small | $4.99 | 500 | 50 (10%) | 550 | 0.91 |
| Medium | $9.99 | 1,000 | 150 (15%) | 1,150 | 0.87 |
| Large ("one series") | $19.99 | 2,000 | 400 (20%) | 2,400 | 0.83 |
| XL | $49.99 | 5,000 | 1,250 (25%) | 6,250 | 0.80 |
| XXL | $99.99 | 10,000 | 3,000 (30%) | 13,000 | 0.77 |
| First-purchase offer (once per account) | $1.99 | 200 | 200 | 400 | 0.50 |

- The $0.99 starter pack buys 2.5 episodes, so nobody is forced to over-buy (AP20, CPC [W11]).
- Bonus coins in packs are part of the purchase and are **treated as purchased coins: they never expire** (Apple 3.1.1 [S24]).
- No coin subscriptions at launch (AP10).

### 8.4 Episode price tiers
| Tier | Coins/ep | ≈ USD | Use |
|---|---|---|---|
| Catalog | 30 | $0.25-0.30 | Older or short-episode titles (<60 s) |
| **Standard (default)** | **40** | **$0.33-0.40** | Most series (episodes 60-120 s) |
| Premium / new release | 60 | $0.50-0.60 | Flagship titles, first 30 days |

Rationale: ReelShort's ~60 coins (≈$0.60) [S15][S16] is the price ceiling users already resent [S30]. 40 coins is a visible 33% discount. Price per minute stays near SD norms because episodes are ~1-2 min [S14][S21].

### 8.5 Premium plans (US anchors)
| Plan | Price | ≈ per week | Positioning | Trial |
|---|---|---|---|---|
| Weekly | **$7.99** | $7.99 | Entry and impulse; below the $9.99 category mode [S13] | None |
| **Monthly (highlighted)** | **$19.99** | ~$4.61 | Default highlighted plan; equals ~1 series in coins; same price as Netflix Standard [W1] | None |
| Annual | **$99.99** | ~$1.92 | Best value ($8.33/mo); half the DramaWave and ReelShort yearly prices [W22][W23] | None at launch (optional 7-day trial on Annual only, behind a flag, with a reminder 48 h before conversion) |
| Custom (admin) | n/a | n/a | Promos, regional, gifting, family (Phase 2) | n/a |

- **Benefits:** all episodes including premium series; no ads of any kind; early access (+72 h on new episodes); 1080p where available; offline downloads on mobile.
- **No coin spend needed while active.** Coins stay in the wallet. If interactive "choices" are ever coin-gated, Premium includes them.
- **Display rules:** billed amount and period as the headline; per-week figure secondary; renewal terms beside the CTA; "Cancel anytime in Settings → Subscription" deep link.
- **Reminders:**
  - push or email before Annual renews;
  - an annual reminder for California users [W13];
  - on Weekly, after 4 consecutive renewals, a "switch to Monthly and save" notice (honest upsell).

### 8.6 Rewarded ads and ad load
| Parameter | Default (Tier-1 markets) | Ad-first markets (SEA, LatAm, India, Central Asia, until measured) |
|---|---|---|
| Rewarded "unlock this episode" | **1 ad (≤30 s) = 1 episode**; the user picks it from the lock sheet | Same |
| Daily cap on ad unlocks per user | **10** | **20** |
| Rewarded "earn coins" (Rewards center) | 10 coins per ad, **5/day** | 10 coins per ad, 8/day |
| Total rewarded ads per day (hard cap) | 15 | 28 |
| Grant condition | **SSV callback verified** (signature + `transaction_id` idempotency) [S27]; show "Verifying…", never fake success | Same |
| Interstitials | **Off** | Max 1 per 3 free episodes **between** episodes, ≥180 s apart, never mid-episode, never in the first session |
| Native in-feed ads | 1 per 8 feed items, labelled "Sponsored" | 1 per 6 |
| Banners | None on the player | Non-player screens only |
| Payers | Premium: zero ads. Coin buyers: no interstitials for 7 days after any purchase | Same |
| Minors (if allowed) | No personalized ads (MK: DSA Art. 28) | Same |

**Ad-unlock economics (to calibrate with real data).**
- An ad unlock pays off if `ads_per_unlock × eCPM / 1000 ≥ marginal delivery cost per episode + cannibalized coin revenue × P(user would have paid)`.
- Rewarded eCPM varies by more than 10× across countries (MK, UNVERIFIED). That is why caps are per region, and why the admin tunes them weekly from measured eCPM and payer conversion.

### 8.7 Daily check-in, tasks, referral and new-user bonus
| Mechanic | Default | Rationale |
|---|---|---|
| New-user registration bonus | **100 coins** (once, after account creation, not as a guest) | Drives guest → account (brief §9.3); worth 2.5 episodes |
| Daily check-in (7-day cycle) | 10, 10, 15, 15, 20, 20, **50** = **140 coins/week** (~3.5 eps) | Beats the ~25-30/day reported elsewhere [W20] at the week level, with the bonus at the end; **a missed day pauses the cycle, no reset** (P8) |
| Daily content tasks | Watch 3 eps +10; finish an episode you unlocked +5; follow a new series +5; share a series link +5 (1/day). **Daily cap 25** | Rewards content actions, not raw time (P8, [W6]) |
| One-time tasks | Verify email +20; complete profile/language +10; first series completed +50 | No rewards for permissions, ratings or reviews (AP19) |
| Referral | **+200 coins to both** when the referee registers and watches 3 episodes; cap 10 per month; device and payment fraud checks | Brief §10.1 referral |
| Promotional grants | Admin campaigns with budget, expiry, audience and ledger source | Brief §10.1 |

### 8.8 Caps, expiry and spend order
| Item | Default |
|---|---|
| Purchased coins (incl. pack bonus) | **Never expire** [S24] |
| Earned coins (check-in, tasks, ads, referral, promo) | **Expire 30 days after grant**; expiry date shown per lot; "expiring in 3 days" notice |
| Spend order | Earliest-expiring earned coins first, then purchased |
| Recurring earned coins per day (excl. ad unlocks) | ~95 (check-in avg 20 + tasks 25 + ad-coins 50); one-time tasks and referrals come on top |
| Patient free path (Tier-1) | 10 ad unlocks + ~2 coin unlocks a day ≈ **12 eps/day** → a 50-locked-episode series in ~4-5 days |
| Negative balance, double spend, replay | Impossible by design (brief §10.1): ledger, DB transactions, idempotency keys |

### 8.9 Regional pricing
- Use store price tiers per country, with **manual overrides** for ad-first markets. Target Weekly ≈ 40-60% of the US USD price, and coin packs at the same ratio.
- Keep coins-per-episode the same worldwide (40) so coin values are comparable; only money-per-coin changes.
- **Web checkout** prices may sit below in-app prices where the stores allow (Meta's £2.99 web vs £3.99 app precedent [W16]). In-app linking to the web only where permitted (US iOS/Android rules [W14][W15]). This needs a policy and legal check (RISKS R-002).
- Central Asia (uz, kk, ky): store billing availability and local payment methods are **not researched here** (open question Q9).

### 8.10 Worked examples (US, standard series: 60 eps, 10 free, 50 locked × 40 = 2,000 coins)
| Persona | Path | Cost | vs ReelShort typical (~$28 [S16]) |
|---|---|---|---|
| Occasional viewer | Buys the "one series" pack ($19.99 = 2,400 coins) | $19.99, with 400 coins left over | −29% |
| Bundle buyer | Full-series bundle at 20% off = 1,600 coins, from the Large pack | ≈ $13.30 effective | −52% |
| Binger (1+ series/week) | Monthly Premium | $19.99/month (vs ~$67+ a month in coins at XXL rates) | n/a |
| Patient non-payer | 10 ad unlocks/day + earned coins | $0, ~5 days | n/a |

### 8.11 Super Admin config keys (handoff to the Monetization and Backend agents)
| Key | Default | Range / notes |
|---|---|---|
| `unlock.freeEpisodes.default` | 10 | 0-∞, per-series override; short-series rule `ceil(0.25·n)`, min 5 |
| `unlock.priceTier.default` | `standard` (40) | `catalog`=30, `standard`=40, `premium`=60; per-series |
| `unlock.priceLockPerUserSeries` | true | Locks the price at first play |
| `unlock.bundleDiscountPct` | 20 | 0-50 |
| `unlock.autoUnlock.default` | false | Per-user opt-in with budget |
| `coins.ratePer099` | 100 | Reference only; SKUs are defined per store |
| `coins.packs[]` | §8.3 table | SKU per store + web |
| `coins.firstPurchaseOffer` | $1.99 → 400 | Once per account |
| `coins.earned.expiryDays` | 30 | 7-365 |
| `coins.spendOrder` | `earned_soonest_first` | n/a |
| `ads.rewardedUnlock.dailyCap` | 10 (T1) / 20 (ad-first) | Per region |
| `ads.rewardedCoins.amount` / `.dailyCap` | 10 / 5 (T1), 8 (ad-first) | Per region |
| `ads.rewarded.totalDailyCap` | 15 / 28 | Hard cap |
| `ads.interstitial.enabled` | false (T1) / true (ad-first) | `minEpisodesBetween`=3, `minSecondsBetween`=180, `firstSessionFree`=true |
| `ads.native.feedSpacing` | 8 / 6 | n/a |
| `ads.postPurchaseNoInterstitialDays` | 7 | n/a |
| `rewards.checkin.cycle` | [10,10,15,15,20,20,50] | `resetOnMiss`=false |
| `rewards.dailyTasks.cap` | 25 | n/a |
| `rewards.registrationBonus` | 100 | n/a |
| `rewards.referral.amount` / `.monthlyCap` / `.qualifyEpisodes` | 200 / 10 / 3 | n/a |
| `subs.plans` | weekly 7.99, monthly 19.99 (highlight), annual 99.99 | Trials off; `annualTrialDays`=0 |
| `subs.premium.earlyAccessHours` | 72 | n/a |
| `wellbeing.dailyLimit.default` | off (adults) / 60 min (under-18 if allowed) | User-settable 15-240 |
| `wellbeing.breakReminder.episodes` | 20 consecutive | n/a |
| `notifications.quietHours` | 22:00-08:00 local | User-editable |

### 8.12 KPIs, guardrails and first experiments
- **North-star:** completed series per weekly active user.
- **Revenue:** payer conversion at D7 and D35 (benchmark 5.5% at 35 d [S13]); revenue per install at D14 (benchmark $0.83 [S13]); first-renewal rate (beat 31.1% [S13]); ARPDAU by region.
- **Guardrails (alert thresholds):**
  - refund rate >3% of transactions;
  - billing complaints >5% of support tickets;
  - cancel-flow completion <95%;
  - ad-unlock share of locked views >70% in Tier-1, which means caps are too generous;
  - push opt-out >30%.
- **First A/B tests, one at a time:**
  1. 40 vs 50 coins/episode;
  2. Weekly $7.99 vs $9.99;
  3. 10 vs end-of-arc free count;
  4. ad-unlock cap 10 vs 6 in Tier-1;
  5. bundle discount 20% vs 30%.

---

## 9. Open questions for the founder (money, brand, legal, irreversible)
1. **Price positioning:** undercut (recommended: 40 coins/ep; $7.99 / $19.99 / $99.99) or match the market (60 coins/ep; $9.99-$19.99 weekly)?
2. **Weekly plan at launch?** Weekly is 88.5% of category recurring revenue [S13], but it drives the worst renewal and complaint profile.
3. **Launch markets and languages:** the brief §13 list has no pt-BR, Indonesian, Thai, Vietnamese or Filipino, yet SEA + LatAm = 55% of SD downloads [S17]. Add pt-BR and id to Phase 1? Which markets come first: Central Asia/CIS (white space) or the US (biggest revenue, ad-heavy UA)?
4. **Content rating:** match leaders at 16-18+ (ReelShort, DramaBox, ShortMax, DramaWave [S1][S4][S5][S10]) or target 13+ (GoodShort [S6])? This affects ad demand, store featuring and minors' rules.
5. **Free ad-supported tier** in emerging markets (PineDrama, Melolo, FreeReels model [S17][S19][S20]) or paywall everywhere?
6. **Web checkout** at lower prices than in-app, and in-app external links in the US? This needs legal review of store fees and rules [W14][W15].
7. **Earned-coin expiry** of 30 days (recommended) vs 90 days; coin refund policy (EU 14-day withdrawal per CPC [W11]).
8. **Interactive choice episodes** (ReelShort feature [S3]): in scope, and are choices free for Premium?
9. **Central Asian payments:** store billing coverage and local methods for uz/kk/ky are not researched (needs the payments agent).
10. **Under-18 accounts:** allow them (with stricter defaults) or 18+ only?

---

## 10. Sources

**Opened and read this session (`S`):**
- S1 ReelShort, US App Store: https://apps.apple.com/us/app/reelshort-short-movie-tv/id1636235979
- S2 ReelShort, US App Store reviews and developer responses: https://apps.apple.com/us/app/reelshort-short-movie-tv/id1636235979?see-all=reviews
- S3 ReelShort, Pakistan App Store: https://apps.apple.com/pk/app/id1636235979
- S4 DramaBox, US App Store: https://apps.apple.com/us/app/id6445905219
- S5 ShortMax, US App Store: https://apps.apple.com/us/app/id6464002625
- S6 GoodShort, US App Store: https://apps.apple.com/us/app/id6448176203
- S7 Adapty paywall library, GoodShort: https://adapty.io/paywall-library/goodshort/
- S8 Adapty paywall library, MoboReels: https://adapty.io/paywall-library/moboreels/
- S9 Adapty paywall library, ReelRush: https://adapty.io/paywall-library/reelrush-short-drama-and-tv/
- S10 DramaWave, US App Store: https://apps.apple.com/us/app/id6670430706
- S11 FlexTV, US App Store: https://apps.apple.com/us/app/id1645515419
- S12 Kalos TV, US App Store: https://apps.apple.com/us/app/kalos-tv/id6463394851
- S13 RevenueCat, "Short drama has cracked mobile acquisition and early monetization" (28 Aug 2026): https://www.revenuecat.com/blog/growth/short-drama-mobile-acquisition-monetization
- S14 GASP vertical-drama tracker (checked 10 Dec 2026; earns affiliate commission): https://gasptv.com/vertical-dramas/
- S15 GASP prices: https://gasptv.com/prices/
- S16 GeekVibesNation, "What it really costs to finish a short drama" (15 Oct 2026): https://geekvibesnation.com/cost-to-finish-short-drama/
- S17 Sensor Tower, State of Short Drama Apps 2026 (Jun 2026): https://sensortower.com/blog/state-of-short-drama-apps-2026-report
- S18 PPC Land on Sensor Tower's US report (25 Nov 2026): https://ppc.land/ads-drive-68-of-us-short-drama-app-downloads-sensor-tower-finds/
- S19 TechNode, PineDrama free model (23 Oct 2026): https://technode.com/2026/10/23/bytedances-pinedrama-targets-overseas-growth-with-an-ecosystem-behind-its-free-model/
- S20 TechNode, China AI microdrama boom (20 Oct 2026): https://technode.com/2026/10/20/china-ai-microdrama-boom-global-mobile-viewing/
- S21 TechCrunch, PineDrama launch (16 Jan 2026): https://techcrunch.com/2026/01/16/tiktok-quietly-launches-a-micro-drama-app-called-pinedrama/
- S22 Netflix, mobile redesign and Clips: https://about.netflix.com/en/news/introducing-exciting-new-ways-to-find-and-enjoy-your-next-favorite-on-mobile
- S23 Instagram, Your Algorithm: https://about.instagram.com/blog/announcements/reels-algorithm-control
- S24 Apple App Store Review Guidelines (3.1.1, 3.1.2, 3.2.2, 2.3.1): https://developer.apple.com/app-store/review/guidelines/
- S25 Google Play subscriptions policy: https://support.google.com/googleplay/android-developer/answer/9900533?hl=en
- S26 AdMob rewarded ads policy: https://support.google.com/admob/answer/7313578?hl=en
- S27 AdMob rewarded ads server-side verification: https://developers.google.com/admob/android/ssv
- S28 European Commission, TikTok addictive design preliminary findings (6 Feb 2026): https://digital-strategy.ec.europa.eu/en/news/commission-preliminarily-finds-tiktoks-addictive-design-breach-digital-services-act
- S29 UK ASA ruling, Skywork AI Pte (DramaWave), 18 Feb 2026: https://www.asa.org.uk/rulings/skywork-ai-pte-a25-1319425-skywork-ai-pte.html
- S30 Unstar, review analysis of 5 SD apps (27 Jun 2026; sample size not stated, low-rel): https://unstar.app/blog/reelshort-dramabox-shortmax-goodshort-flextv-short-drama-apps-ranked-2026
- S31 ScreensDesign, DramaBox Lite flow recording: https://screensdesign.com/showcase/dramabox-lite-mini-drama-tv
- S32 Lab Thoughts, "Two-Minute Titans" (31 Jul 2025; anecdotal, low-rel): https://labthoughts.substack.com/p/two-minute-titans-the-business-model

**UNVERIFIED, search snippet only (`W`):**
- W1 Netflix US prices, Mar 2026: https://www.cbsnews.com/amp/news/netflix-price-increase-2026-subscription-fees
- W2 YouTube Premium US prices, 2026: https://9to5google.com/2026/04/10/youtube-premium-us-price-hike/
- W3 YouTube Shorts daily timer: https://techcrunch.com/2025/10/22/youtube-adds-at-timer-for-you-to-stop-scrolling-shorts
- W4 YouTube Shorts related video: https://support.google.com/youtube/answer/14075157?hl=en
- W5 TikTok Manage topics: https://support.tiktok.com/en/account-and-privacy/account-privacy-settings/manage-topics
- W6 EC, TikTok Lite rewards withdrawn: https://digital-strategy.ec.europa.eu/en/news/tiktok-commits-permanently-withdraw-tiktok-lite-rewards-programme-eu-comply-digital-services-act
- W7 TikTok Series: https://newsroom.tiktok.com/introducing-a-new-way-for-creators-to-share-premium-content-with-series?lang=en
- W8 TikTok Minis and suppliers: https://www.socialmediatoday.com/news/tiktok-launches-branded-minidramas/824044/
- W9 Melolo launch: https://technode.com/2025/01/07/bytedance-to-expand-its-micro-drama-business-with-launch-of-melolo-app/
- W10 NetShort, US App Store: https://apps.apple.com/us/app/netshort/id6504849169
- W11 EU CPC key principles on in-game virtual currencies: https://commission.europa.eu/news-and-media/news/european-commission-hosts-stakeholders-talks-application-cpc-networks-key-principles-games-virtual-2025-06-03_en and https://www.reedsmith.com/articles/qas-on-the-eu-consumer-protection-authorities-joint-guidance-paper/
- W12 FTC negative-option status: https://gibsondunn.com/ftc-restarts-negative-option-rulemaking-after-eighth-circuit-vacatur-enforcement-under-rosca-continues/ and https://www.jonesday.com/en/insights/2026/05/ftc-revives-clicktocancel-rule-new-risks-for-subscription-businesses
- W13 California AB 2863: https://fenwick.com/insights/publications/california-tightens-requirements-for-automatically-renewing-subscriptions
- W14 Apple US external links: https://techcrunch.com/2025/05/02/apple-changes-us-app-store-rules-to-let-apps-redirect-users-to-their-own-websites-for-payments and https://www.macrumors.com/2025/12/11/apple-app-store-fees-external-payment-links/
- W15 Google Play US external links and alternative billing: https://support.google.com/googleplay/android-developer/answer/16497028?hl=en and https://www.androidheadlines.com/2025/10/google-play-store-alternative-third-party-billing-us-ruling-epic-games.html
- W16 Meta UK ad-free subscription: https://about.fb.com/news/2025/09/facebook-and-instagram-to-offer-subscription-for-no-ads-in-the-uk/
- W17 EU AI Act Art. 50 timing: https://www.goodwinlaw.com/en/insights/publications/2026/08/alerts-technology-dpc-eu-ai-act-transparency-obligations-now-in-force
- W18 Kunlun dubbing desk: https://completeaitraining.com/news/kunlun-tech-launches-dubbing-desk-for-short-drama.md
- W19 ReelShort billing complaints: https://uk.trustpilot.com/review/reelshort.com?page=6 and https://www.sikayetvar.com/en/reelshort-us/reelshort-subscription-keeps-charging-apple-card-without-cancellation-option
- W20 ShortMax coin guide (low-rel): https://www.qwe.edu.pl/tutorial/shortmax-guide-coin-trap/
- W21 GoodShort complaints: https://www.sikayetvar.com/en/goodshort-us
- W22 DramaWave yearly price snippet: https://apps.apple.com/app/6670430706
- W23 LootBar ReelShort pricing (returned 404 when opened): https://lootbar.gg/blog/en/reelshort-subscription-price-explained.html
- W24 FreeReels estimates (AppGoblin): https://www.appgoblin.info/apps/com.freereels.app
- W26 DramaBox coin estimates (conflicting, low-rel): https://www.gamsgo.com/blog/dramabox-free-coins
- W27 FlexTV complaints: https://www.sikayetvar.com/en/flextv-us
- W28 Kalos TV listing snippet (playback speeds): https://apps.apple.com/gb/app/kalos-tv/id6463394851
- W29 Oyelabs, "ReelShort vs DramaBox UX patterns" (vendor blog; page truncated when opened): https://oyelabs.com/reelshort-vs-dramabox-what-keeps-users-watching/

**Could not access:** Google Play listings (page content not returned), several help centers (404), reelshort.com (403), Adjust's SD report (429).
