# DASTOVIA: financial model

_Compiled 2026-12-17. USD. A planning model, not a forecast: the platform has no users and no revenue yet._

Every table below is printed by `node tools/finance/model.mjs`. Inputs, each with source, date read and confidence, are in `tools/finance/assumptions.json`. After changing an input run `node tools/finance/model.mjs --write`; `--check` fails when a table here and the model differ. Numbers in the text are typed by hand: reread them after a change. Tests: `node --test tools/finance/model.test.mjs`.

## 1. Answers

1. **How many rewarded unlocks a day pay for a free viewer?**
   - The video stream itself: one ad pays for about 80 episodes in Central Asia or India, if we package and deliver the video ourselves on R2.
   - All servers and support, at 1 million delivered minutes a month: **about 7 a day in Central Asia and India, 1 in the US.**
   - Those plus the viewer's share of a season's production cost: about 21 a day in Central Asia and India, which is over the limit of 15, and 2 in the US.
   - Those plus an average cost of winning the viewer through advertising: over 50 a day everywhere. **Ads never repay a bought viewer in the realistic case.**
   - We plan with 3 unlocks a day, not 7. So in Central Asia and India the payers carry the free viewers until delivery gets cheaper with volume.
2. **Is 15 a day sustainable?** Yes as a ceiling. On our own packaging an ad earns about four times what its episode costs in servers at 1 million minutes a month, and using all 15 takes about 30 minutes a day, more than the category's average viewing of 25. It is not an income plan: one coin unlock earns as much as about 70 ads in Central Asia and 22 in the US. Keep 15 and watch the payers with the rule in section 4.
3. **Which coin price covers production?** Audience covers production, price does not. At 40 coins an episode, a season pays for itself from coins alone at about 12,000 viewers in the US, 61,000 in India and 76,000 in Central Asia. With 5,000 viewers in Central Asia it would take about 600 coins an episode, which nobody will pay. **Set 40 coins, and lower the cost of a season instead of raising the price.**
4. **Can we buy users?** Not at first. In the realistic case we get back 30 to 55 cents for each dollar of advertising, and that already counts a third of viewers who come free. The first audience has to come from our own clips, search and sharing.
5. **How much is at stake before we know?** About **$3,700** through five gates (section 8). Nothing is spent without the founder's approval.

Of the 92 inputs, 39 are our own assumptions and 35 have low confidence. We found no published figure for Central Asia for the three that matter most: eCPM, share of payers, unlocks a day. The first 1,000 viewers will tell us more than this document.

## 2. Main inputs

<!-- table:inputs -->
| Input (pessimistic / realistic / optimistic) | Central Asia | India | United States | Confidence |
|---|---|---|---|---|
| Rewarded eCPM, our share | $0.50 / $1.20 / $2.40 | $0.63 / $1.15 / $2.50 | $8.00 / $13.20 / $19.63 | low |
| Installs that ever pay | 1.0% / 2.0% / 3.8% | 1.6% / 2.7% / 3.8% | 1.6% / 3.5% / 5.5% | low |
| First-month spend of a payer (ARPPU) | $2.99 / $5.35 / $9.76 | $4.33 / $9.76 / $15.00 | $13.09 / $19.08 / $23.85 | low to medium |
| Cost per install (CPI) | $0.76 / $0.45 / $0.20 | $0.70 / $0.45 / $0.20 | $6.50 / $3.50 / $1.90 | low |
| Installs that are bought | 77% / 68% / 51% | 77% / 68% / 51% | 77% / 68% / 51% | medium (US) |
| VAT inside the price | 13.3% | 18.0% | 0.0% | medium |
| Store and card fee, plans / coins | 11.4% / 11.4% | 15.0% / 15.0% | 15.0% / 19.2% | medium |
<!-- /table -->

Sources and weak spots:

- **Rewarded eCPM is the weakest input.** The networks do not publish it. US: Appodeal, Q4 2024, $13.2 on Android, read off a chart by [Playio](https://blog.playio.co/mobile-game-ecpm-benchmarks-2026), mostly games. India: AdMob $0.80 to $1.50 according to CAS.AI (UNVERIFIED, seen in a search result) and $0.63 to $0.85 on Android in [forum data](https://www.multibagg.ai/market-pulse/articles/cpm-gap-india-global-rates-cmrhgo9uahz46nw0juq794cd0). **Central Asia: no public figure found, so it is our guess between those.**
- **Payers.** [RevenueCat](https://www.revenuecat.com/blog/growth/short-drama-mobile-acquisition-monetization): 5.5% of installs pay within 35 days in the median short drama app, 1.6% in other entertainment apps; $23.85 in the first month; 31.1% renew once; 1.8% remain after six months. India: 17 million payers, about $15 each ([Lumikai, through Business Today](https://businesstoday.in/trending/entertainment/story/can-india-monetise-microdramas-as-the-market-booms-but-profitability-remains-elusive-539568-2026-06-28)). Central Asia: a guess below India.
- **Retention.** 15% of installs come back on day 1 and 2% on day 30 worldwide, 20% and 4% in Latin America ([Adjust, through PPC Land](https://ppc.land/reelshort-beats-netflix-daily-time-with-short-drama-installs-up-913-in-latam/)). That is about four active days per install in half a year.
- **Cost per install.** US $3.50 to $6.50, India $0.20 to $0.70 ([SEM Nexus](https://semnexus.com/cpi-by-country-where-app-budget-goes-furthest-2026/), a vendor blog). 68% of US short drama downloads are bought ([Sensor Tower, through PPC Land](https://ppc.land/ads-drive-68-of-us-short-drama-app-downloads-sensor-tower-finds/)). Central Asia: a guess inside the India range.
- **Store fees.** Google: subscriptions 10% + 5% billing in the US; other purchases 20% + 5% for new installs; elsewhere 15% on the first $1M a year ([Google](https://support.google.com/googleplay/android-developer/answer/112622)). Apple: 15% under $1M a year ([Apple](https://developer.apple.com/app-store/small-business-program/)).
- **VAT.** Kazakhstan 16% ([PwC](https://taxsummaries.pwc.com/kazakhstan/corporate/other-taxes)); India 18% general rate ([PwC](https://taxsummaries.pwc.com/india/corporate/other-taxes)); Kyrgyzstan 12% (Tax Code, KG_LEGAL_READINESS.md section 4); Uzbekistan 12% (UNVERIFIED, seen in search results).

All links read on 2026-12-17.

Sanity check against the market: the model gives a US first-month ARPU of $0.76 and an Indian one of $0.27. Adjust reports purchase revenue per monthly user of $1.29 in North America for Q1 2026 (the article does not say whether per month or per quarter). Lumikai's "over $300M a year" over 100 million monthly users is about $0.25 a month. The realistic case is of the right size.

## 3. Cost of production and delivery

<!-- table:production -->
| USD per finished minute | pessimistic | realistic | optimistic |
|---|---|---|---|
| Video, 720p | $55.44 | $18.00 | $8.52 |
| First frames | $2.25 | $2.25 | $2.25 |
| Script, story memory, character sheets | $0.37 | $0.37 | $0.37 |
| Original voice, lip sync, music, effects | $0.69 | $0.69 | $0.69 |
| Extra dubs without lip sync | $0.40 | $0.20 | $0.10 |
| **Machines, total** | $59.15 | $21.51 | $11.93 |
| People: direction, edit, language check | $24.00 | $12.00 | $6.00 |
| **All-in** | $83.15 | $33.51 | $17.93 |
| **Episode of 1.5 min** | $125 | $50 | $27 |
| **Season, 60 episodes, 90 min** | $7,484 | $3,016 | $1,614 |
<!-- /table -->

- The realistic case uses models at $0.10 a second and three takes per kept shot. Both must be measured.
- People are a third of the cost. Better automatic checks save as much as a cheaper model.
- **Dubbing all 15 extra languages with new lip sync adds about $700 a season with Kling lip sync and $1,750 with sync.so** (RESEARCH_REPORT.md section 8). Two extra dubs without new lip sync add $18.

<!-- table:ownGpu -->
| Own generation, Wan 2.2 5B, 704x1280, 3 takes | Hours per finished minute | Season | Video cost per finished minute |
|---|---|---|---|
| RTX 4070 Laptop, measured speed | 9.9 | 37 days without a pause | electricity only |
| Rented RTX 4090, speed assumed 2.5x | 4.0 | 15 days on one card | $3.53 |
| Paid API, realistic case | minutes | days | $18.00 |
<!-- /table -->

The laptop speed is one measured run with the memory nearly full (2026-12-17), so treat it as the slow side. Free local generation is right for pilots and openers. It cannot make seasons: one season would take more than a month of uninterrupted work.

<!-- table:delivery -->
| Delivery route | Per viewing hour | Per episode of 1.5 min | Share of one ad, Central Asia | Share of one ad, India | Share of one ad, United States |
|---|---|---|---|---|---|
| Own packaging on R2 | $0.000540 | $0.000014 | 1.2% | 1.2% | 0.1% |
| Bunny CDN | $0.0216 | $0.000540 | 47.4% | 49.4% | 4.3% |
| Cloudflare Stream | $0.0600 | $0.0015 | 131.6% | 137.3% | 12.0% |
| All servers included, 100,000 min a month | $0.0570 | $0.0014 | 125.0% | 130.4% | 11.4% |
| All servers included, 1,000,000 min a month | $0.0114 | $0.000285 | 25.0% | 26.1% | 2.3% |
<!-- /table -->

**Delivery decides whether ads make sense at all.** On Cloudflare Stream an Indian or Central Asian ad earns less than the episode costs to deliver. On our own packaging it costs about 1% of the ad. Cloudflare's terms for video from R2 still need written confirmation (infrastructure.md section 2); Bunny is the fallback and eats half of the ad income there. Storage is negligible: a season costs about $0.14 a month.

## 4. Rewarded ads

Unlocks per active day that pay for a viewer who never buys. Bold means more than the limit of 15.

<!-- table:freeViewer -->
| Market | Case | One verified ad earns | Streaming alone (R2) | All servers and support | + share of a season | + average cost of winning the viewer |
|---|---|---|---|---|---|---|
| Central Asia | pessimistic | $0.000450 | 0.4 | **60.5** | **over 99** | **over 99** |
| Central Asia | realistic | $0.0011 | 0.2 | 6.5 | **20.5** | **91.8** |
| Central Asia | optimistic | $0.0024 | 0.1 | 2.4 | 2.9 | 9.5 |
| India | pessimistic | $0.000567 | 0.3 | **48.0** | **over 99** | **over 99** |
| India | realistic | $0.0011 | 0.2 | 6.8 | **21.4** | **95.8** |
| India | optimistic | $0.0025 | 0.1 | 2.3 | 2.8 | 9.1 |
| United States | pessimistic | $0.0072 | under 0.1 | 3.8 | **46.4** | **over 99** |
| United States | realistic | $0.0125 | under 0.1 | 0.6 | 1.9 | **52.3** |
| United States | optimistic | $0.0192 | under 0.1 | 0.3 | 0.4 | 8.0 |
<!-- /table -->

What an ad is worth next to a coin unlock:

<!-- table:limit -->
| Market (realistic) | One ad earns | One 40-coin unlock earns | Ads that replace one coin unlock | Break-even share of replaced unlocks | Installs that ever pay |
|---|---|---|---|---|---|
| Central Asia | $0.0011 | $0.0791 | 69 | 1.4% | 2.0% |
| India | $0.0011 | $0.0728 | 67 | 1.5% | 2.7% |
| United States | $0.0125 | $0.272 | 22 | 4.6% | 3.5% |
<!-- /table -->

If more than 1.4% of ad unlocks in Central Asia replace a coin unlock that would have happened, the ad loses money. About 2% of viewers ever pay, so ads and coins are close to balance. **Rewarded unlocks are a way to keep viewers, with a small income attached.** Their share of income is 5% to 15% in the realistic case.

<!-- table:limitTime -->
| Daily limit | Days to finish a season free | Time a day to use the limit fully |
|---|---|---|
| 5 | 10 | 10 min |
| 10 | 5 | 20 min |
| 15 | 4 | 30 min |
| 20 | 3 | 40 min |
<!-- /table -->

**Rule for the limit.** Run 15 against 5 in each country. Keep 15 while the drop in payers stays under this line:

<!-- table:limitTest -->
| Payers we may lose when the limit is 15 instead of 5 | Central Asia | India | United States |
|---|---|---|---|
| 5% of viewers use the whole limit every active day | 2.0% | 1.1% | 3.8% |
| 10% of viewers use the whole limit every active day | 4.1% | 2.2% | 7.5% |
| 25% of viewers use the whole limit every active day | 10.2% | 5.6% | 18.8% |
<!-- /table -->

**Films.** One ad must not open a whole film:

<!-- table:filmRule -->
| One ad opens | Ad income per viewing hour, Central Asia | Ad income per viewing hour, India | Ad income per viewing hour, United States | All servers per viewing hour |
|---|---|---|---|---|
| 1.5 min | $0.0456 | $0.0437 | $0.502 | $0.0114 |
| 3 min | $0.0228 | $0.0218 | $0.251 | $0.0114 |
| 5 min | $0.0137 | $0.0131 | $0.150 | $0.0114 |
| 10 min | $0.0068 | $0.0066 | $0.0752 | $0.0114 |
| 90 min | $0.000760 | $0.000728 | $0.0084 | $0.0114 |
<!-- /table -->

Split a film into parts of up to 3 minutes and let one ad open one part. Beyond about 5 minutes per ad the income in Central Asia and India falls under the cost of the servers.

**Recommended owner settings:**

| Setting | Today in BUSINESS_RULES.md | Recommended | Why |
|---|---|---|---|
| Ads per unlock | 3 (BR-214) | 1 | D-017 |
| Unlocks a day | 5 (BR-214) | 15, same in every country at launch | D-017; change it per country only after the test above |
| How long an ad unlock lasts | Permanent (BR-250) | 72 hours | A coin unlock stays permanent, so paying keeps an advantage. A product choice, not a calculation |
| Ads an hour | 6 (BR-510), on the web 2 an hour and 5 a day (BR-520) | 15 an hour, 15 a day | The old caps make 15 a day impossible on the web and slow in the app |
| Ad unlock on the web | Allowed | Off until the network gives signed proof | Only AdMob in the apps proves a reward to our server today (ads research section 7) |
| Coins as a reward for ads | 10 coins per ad (BR-514) | Off at launch | It goes around the limit of 15, and 10 coins are worth 17 ads in Central Asia and 5 in the US |

AdMob pays out from $100 ([Google](https://support.google.com/admob/answer/2772208?hl=en)). At $1.20 per 1,000 ads that is about 83,000 ads, so the first payout in Central Asia takes time.

## 5. Coins

Coins an episode must cost if coin income alone has to cover a season (realistic case, every payer buys 25 episodes):

<!-- table:coinPrice -->
| Market (realistic) | 5,000 viewers | 25,000 viewers | 50,000 viewers | 100,000 viewers | Viewers needed at 40 coins | Viewers needed at 50 coins | Viewers needed at 60 coins |
|---|---|---|---|---|---|---|---|
| Central Asia | 611 coins | 123 coins | 62 coins | 31 coins | 76,000 | 61,000 | 51,000 |
| India | 491 coins | 99 coins | 50 coins | 25 coins | 61,000 | 49,000 | 41,000 |
| United States | 100 coins | 20 coins | 10 coins | 5 coins | 12,000 | 10,000 | 8,300 |
<!-- /table -->

What the viewer pays, with a pack of 1,150 coins for $9.99 in the US and 30% of that price in Central Asia and India:

<!-- table:seasonPrice -->
| Market | Episode, 40 coins | Season, 50 locked episodes | Same with the 20% bundle | Monthly plan | What we keep of the bundle |
|---|---|---|---|---|---|
| Central Asia | $0.10 | $5.21 | $4.17 | $2.99 | $3.16 |
| India | $0.10 | $5.21 | $4.17 | $1.99 | $2.91 |
| United States | $0.35 | $17.37 | $13.90 | $19.99 | $10.89 |
<!-- /table -->

- **40 coins an episode in every country; only the price of a pack changes by country.** BR-109 says 50; change the default to 40 and test 50 later. Fifty covers costs with a fifth fewer viewers only if nobody buys less, and we do not know that.
- In Central Asia and India the monthly plan is cheaper than one season bought with coins; in the US it is cheaper from the second season. That is what we want.

<!-- table:packFees -->
| Fee as a share of the price | $0.99 | $2.99 | $4.99 | $9.99 | $19.99 |
|---|---|---|---|---|---|
| Kazakh acquirer, 2.8%, min 25 KZT | 5.4% | 2.8% | 2.8% | 2.8% | 2.8% |
| Uzbek acquirer, local cards, 0.8% | 0.8% | 0.8% | 0.8% | 0.8% | 0.8% |
| Kyrgyz acquirer, KICB, 3.5% | 3.5% | 3.5% | 3.5% | 3.5% | 3.5% |
| App stores, 15% | 15.0% | 15.0% | 15.0% | 15.0% | 15.0% |
| Stripe, 2.9% + 0.30 | 33.2% | 12.9% | 8.9% | 5.9% | 4.4% |
| Paddle, 5% + 0.50 | 55.5% | 21.7% | 15.0% | 10.0% | 7.5% |
<!-- /table -->

**Small packs lose money with fixed-fee processors.** Where the web uses Stripe or Paddle, start packs at $4.99. Sell the $0.99 pack only in the stores and through local acquirers. Rates: [Stripe](https://stripe.com/pricing), [Paddle](https://www.paddle.com/pricing), [NBU](https://nbu.uz/ru/malyi-biznes/ekvayring/internet-ekvairing), [BCC](https://www.bcc.kz/business/payments/ecom/). Kyrgyz rates: KICB 3.5% for Visa and Mastercard and 2.5% for Elcard, plus 1,368 som a month; Finik 2% for QR; Freedom Pay, our first choice, names its rate only in the contract (payments research section 3).

If generation is ever sold to creators, this is the lowest price. Never sell it without a limit.

<!-- table:generation -->
| Generation sold to creators, 60% margin | Central Asia | India | United States |
|---|---|---|---|
| One second, 720p | 127 coins ($0.33) | 138 coins ($0.36) | 37 coins ($0.32) |
| A 5-second clip | 633 coins ($1.65) | 687 coins ($1.79) | 184 coins ($1.60) |
<!-- /table -->

## 6. Plans

<!-- table:plans -->
| Market | Plan | Price | We keep after VAT, fee, refunds | Servers at 30 min a day | Servers at 120 min a day | Margin at 120 min a day |
|---|---|---|---|---|---|---|
| Central Asia | weekly | $0.99 | $0.75 | $0.04 | $0.16 | 79% |
| Central Asia | monthly | $2.99 | $2.27 | $0.17 | $0.68 | 70% |
| Central Asia | annual | $19.99 | $15.16 | $2.08 | $8.32 | 45% |
| India | weekly | $0.69 | $0.48 | $0.04 | $0.16 | 67% |
| India | monthly | $1.99 | $1.39 | $0.17 | $0.68 | 51% |
| India | annual | $9.99 | $6.98 | $2.08 | $8.32 | -19% |
| United States | weekly | $7.99 | $6.59 | $0.04 | $0.16 | 98% |
| United States | monthly | $19.99 | $16.48 | $0.17 | $0.68 | 96% |
| United States | annual | $99.99 | $82.44 | $2.08 | $8.32 | 90% |
<!-- /table -->

Server cost uses the all-in price at 1 million minutes a month, so it is on the high side for a large service. The weak spot is an annual plan in India sold to somebody who watches two hours every day. Do not sell annual plans in India before delivery cost is measured.

Local price anchors: Yandex Plus in Kazakhstan 2,499 KZT or $5.35 a month ([Finratings](https://finratings.kz/news/16876-iandeks-plius-snova-dorozhaet-kazakhstantsam-pridetsia-platit-pochti-30-tysiach-tenge-v-god/)); Uzbek services mostly 15,000 to 59,000 UZS or $1.2 to $4.8 ([Spot.uz](https://www.spot.uz/ru/2025/12/26/films/)); Kuku TV in India 399 INR a quarter and 899 INR a year at launch ([MediaNews4U](https://www.medianews4u.com/?p=2449514)).

## 7. Unit economics by market

An install is a new viewer on the web or in an app. LTV covers 180 days, after VAT, fees, refunds, servers and support, and before content. CAC is the average over bought and free installs.

<!-- table:units -->
| Market | Case | ARPU, first month | ARPPU | LTV per install | CAC per install | CAC per payer | LTV/CAC | Payback | Highest CPI we can pay at LTV/CAC 1.5 |
|---|---|---|---|---|---|---|---|---|---|
| Central Asia | pessimistic | $0.0307 | $2.99 | -$0.0430 | $0.585 | $58.52 | -0.07 | never | none |
| Central Asia | realistic | $0.114 | $5.35 | $0.0905 | $0.306 | $15.30 | 0.30 | never | $0.0603 |
| Central Asia | optimistic | $0.413 | $9.76 | $0.482 | $0.102 | $2.68 | 4.72 | 10 days | $0.321 |
| India | pessimistic | $0.0703 | $4.33 | -$0.0175 | $0.539 | $33.69 | -0.03 | never | none |
| India | realistic | $0.271 | $9.76 | $0.169 | $0.306 | $11.33 | 0.55 | never | $0.112 |
| India | optimistic | $0.614 | $15.00 | $0.462 | $0.102 | $2.68 | 4.53 | 7 days | $0.308 |
| United States | pessimistic | $0.222 | $13.09 | $0.116 | $5.01 | $312.81 | 0.02 | never | $0.0774 |
| United States | realistic | $0.759 | $19.08 | $0.740 | $2.38 | $67.04 | 0.31 | never | $0.493 |
| United States | optimistic | $1.66 | $23.85 | $2.11 | $0.969 | $17.62 | 2.17 | 20 days | $1.40 |
<!-- /table -->

<!-- table:margins -->
| Market | Case | Income per install | of it ads | Gross margin after content | Result, organic install | Result, average install | Income per viewing hour | Cost per viewing hour | Marketing per viewing hour |
|---|---|---|---|---|---|---|---|---|---|
| Central Asia | pessimistic | $0.0275 | 4% | below -100% | -$0.791 | -$1.38 | $0.0338 | $1.01 | $0.720 |
| Central Asia | realistic | $0.136 | 9% | 22% | $0.0302 | -$0.276 | $0.0864 | $0.0672 | $0.195 |
| Central Asia | optimistic | $0.584 | 16% | 81% | $0.474 | $0.372 | $0.141 | $0.0266 | $0.0247 |
| India | pessimistic | $0.0601 | 2% | below -100% | -$0.766 | -$1.30 | $0.0739 | $1.02 | $0.663 |
| India | realistic | $0.236 | 5% | 46% | $0.108 | -$0.198 | $0.150 | $0.0812 | $0.195 |
| India | optimistic | $0.580 | 17% | 78% | $0.454 | $0.352 | $0.140 | $0.0305 | $0.0247 |
| United States | pessimistic | $0.227 | 8% | below -100% | -$0.632 | -$5.64 | $0.279 | $1.06 | $6.16 |
| United States | realistic | $0.921 | 15% | 74% | $0.680 | -$1.70 | $0.587 | $0.153 | $1.52 |
| United States | optimistic | $2.46 | 31% | 85% | $2.10 | $1.13 | $0.597 | $0.0884 | $0.235 |
<!-- /table -->

Results are before profit tax, with content spread over 10,000, 50,000 and 200,000 viewers per season. The cost per viewing hour covers fees, servers, support and content.

Monthly break-even with two new seasons a month:

<!-- table:breakEven -->
| Market | Case | Seasons and fixed costs a month | Organic installs a month needed | Installs a month needed at today's paid share |
|---|---|---|---|---|
| Central Asia | pessimistic | $18,968 | cannot break even | cannot break even |
| Central Asia | realistic | $8,033 | 89,000 | cannot break even |
| Central Asia | optimistic | $4,228 | 8,800 | 11,000 |
| India | pessimistic | $18,968 | cannot break even | cannot break even |
| India | realistic | $8,033 | 48,000 | cannot break even |
| India | optimistic | $4,228 | 9,200 | 12,000 |
| United States | pessimistic | $18,968 | 160,000 | cannot break even |
| United States | realistic | $8,033 | 11,000 | cannot break even |
| United States | optimistic | $4,228 | 2,000 | 3,700 |
<!-- /table -->

What moves the result most (organic installs a month needed, realistic case):

<!-- table:sensitivity -->
| Input moved (worse by half / better by half) | Central Asia | India | United States |
|---|---|---|---|
| Base | 89,000 | 48,000 | 11,000 |
| Share of payers | 210,000 / 56,000 | 100,000 / 31,000 | 19,000 / 7,600 |
| Spend per payer | 210,000 / 56,000 | 100,000 / 31,000 | 19,000 / 7,600 |
| Rewarded eCPM, or unlocks a day | 96,000 / 83,000 | 49,000 / 46,000 | 12,000 / 9,900 |
| Price of generated video | 110,000 / 71,000 | 57,000 / 38,000 | 13,000 / 8,700 |
| Human hours per minute | 100,000 / 77,000 | 54,000 / 41,000 | 12,000 / 9,400 |
| Fixed costs | 100,000 / 78,000 | 54,000 / 42,000 | 12,000 / 9,500 |
<!-- /table -->

Reading:

- **Work on payers first.** Halving the payers or their spending more than doubles the audience we need in Central Asia. Halving the ad price changes it by 8%.
- **A US viewer is worth about eight times more than a Central Asian one and costs about eight times more to reach.** In both places only free reach pays at first.
- **The gap between the cases is the real finding.** Average numbers lose money on bought users; numbers at the top of the category pay back within three weeks. The leader in India spent ₹1,105 crore on marketing for ₹1,484 crore of revenue and only then became profitable ([Inc42](https://inc42.com/buzz/ipo-bound-kuku-technologies-turns-profitable-in-fy26-revenue-surges-6x-to-₹1484-cr/)).

**When to buy installs:** only when measured cohorts of 60 days show LTV/CAC of 1.5 or more. Stop when it falls under 1.

## 8. Money at risk, gate by gate

<!-- table:budget -->
| Gate | What | USD | Open the next gate when |
|---|---|---|---|
| 0 | Store accounts: Google once, Apple for a year | $124 | Legal entity decided |
| 1 | Model benchmark, five models | $38 | One pipeline holds a face for 20 shots |
| 2 | Pilots: 3 ideas x 5 episodes, 22.5 min, machines only | $484 | One pilot keeps at least half of its viewers to episode 5 |
| 3 | Rest of the winning season, 82.5 min, all-in | $2,765 | Season finished and checked |
| 4 | Three months of servers | $285 | Measured payers, eCPM and unlocks a day replace the guesses |
|  | **Total** | **$3,696** |  |
<!-- /table -->

Not included: salaries, company registration, lawyer, accountant, Kyrgyz translation of the interface and documents, cash register software, trademark, domains, and any advertising.

## 9. Taxes and who can receive the money

Details and links: [payments research](research/payments-kyrgyzstan-2026-12.md), [ad providers](research/ads-providers-2026-12.md), [legal readiness](legal/KG_LEGAL_READINESS.md). Not legal advice.

| Way to be paid | For a Kyrgyz company |
|---|---|
| Cards on our own site | **Yes.** Freedom Pay first, Finik for QR second, KICB as the backup. No contract exists yet |
| Ads (AdMob) | **Yes**, by wire, after Google approves the account |
| Google Play, coins and plans | **No.** Google lists Kyrgyzstan for developer accounts but not for merchant accounts; Kazakhstan and Uzbekistan are on both lists ([Google](https://support.google.com/googleplay/android-developer/answer/9306917?hl=en)) |
| Apple, coins and plans | Unclear: the list of bank countries is visible only inside an account |
| Stripe | **No** ([list](https://stripe.com/global)). Kazakhstan and Uzbekistan are not on it either |

So we start with ads in the Android app and card payments on the site. Selling inside the app needs a second company in a supported country. That choice comes before any store purchase work.

**The tax regime is worth more than any price change:**

<!-- table:kyrgyzSale -->
| Of 100 som paid by card on our site | General regime | Creative Industries Park |
|---|---|---|
| VAT | 10.7 | 0.0 |
| Sales tax | 1.8 | 0.0 |
| Single tax and park fee | 0.0 | 1.0 |
| Card acquirer | 3.5 | 3.5 |
| **Left before refunds** | 84.0 | 95.5 |
| Profit tax on what remains after costs | 10% | 0% |
<!-- /table -->

The park column assumes that its single tax replaces the other taxes and is open to an internet service. The Tax Code excludes businesses "on the internet" from the ordinary single tax, so this needs a written answer from the park and the tax service (KG_LEGAL_READINESS.md section 4). The High Technology Park does not fit: it wants 80% export.

Also not in the model: a software cash register for every web sale, and refunds of unused coins and plan time, which Kyrgyz law seems to require (conflicts B-04, B-05, B-11). They raise refunds above the 3% we assume.

Abroad, Google collects VAT for purchases in Kazakhstan, and in Uzbekistan and India for sellers outside those countries ([Google](https://support.google.com/googleplay/android-developer/answer/138000?hl=en)). On our own checkout it is our duty.

## 10. Measure first, in this order

1. Verified unlocks per active viewer per day, and the share of viewers who reach the limit.
2. eCPM by country from the network's report, and impressions against verified rewards.
3. Share of viewers who pay within 35 days, and the first-month amount.
4. Viewers who start a season, and how many reach episode 10, the last free one.
5. Takes per kept shot, human hours and real cost per finished minute (`GenerationJobs`).

Replace the matching input, set its `kind` to `SOURCED` with our report as the source, and run the model again. Review monthly.
