# DASTOVIA: product strategy

_2026-12-17. Money figures: docs/FINANCIAL_MODEL.md. Scope: docs/MVP_SCOPE.md._

## The bet

Make serial vertical dramas that people finish, cheaply enough to test many and keep only the winners, first in languages the big apps ignore. Everything we build in the next three months must help answer one question: **do strangers watch to episode 10, and do some of them then pay?**

## The first programme: hidden rank

The first bet is the founder's own plot: everybody takes the hero for the lowest rank, he beats the strong, and in the end his rank is higher than anyone's. It fits the format: an injustice in the first seconds, a small victory in every episode, one secret that pulls the viewer through the season. It also opens a world where several series share ranks, places and faces.

The first pilot is «РАНГ: ПЕПЕЛ», five episodes (D-020, docs/series/rang-pepel). Its story closes in five episodes, so it can be shown as a short season and not only as a test.

Before paying for 60 episodes of anything, compare it with two more ideas of five episodes each, all shown free. Finish the one that keeps at least half of its viewers from episode 1 to episode 5. If none does, write new ones; do not finish a weak season because its start is paid for. The 50% line is our own choice, as no public figure was found.

## Markets, in order

| Step | Market | Why here | What must be true to go on |
|---|---|---|---|
| 1 | **Kyrgyzstan**, Russian and Kyrgyz, web and Android with ads | Home market and home bank; 6.8 million internet users, small enough to learn cheaply. A Kyrgyz company can publish on Google Play, earn from ads and take cards on its own site. The law asks for a Kyrgyz interface and a Kyrgyz voice track anyway | Strangers reach episode 10; first verified ads; first local card payments |
| 2 | **Kazakhstan and Uzbekistan**, plus Kazakh and Uzbek | 53 million internet users, the same culture and Russian as a bridge; local video services sell at $1.2 to $5.4 a month, so people pay for video; local cards cost 1% to 3% on the web | A legal entity that can sell in Google Play (Kazakhstan and Uzbekistan can, Kyrgyzstan cannot); payers at 2% or more |
| 3 | **English, worldwide, free reach only** | A US viewer is worth about eight times a Central Asian one, and the English dub of a finished season costs about $10 in machine time. Clips on YouTube, TikTok and Instagram lead to the web player | LTV/CAC of 1.5 measured. Until then no bought installs: in the realistic case they return a third of their cost |
| 4 | **India**, Hindi | The largest audience: about 100 million monthly users. LTV/CAC is the best of the three markets and still a loss at 0.55, and the leader alone spent ₹1,105 crore on marketing in a year | A proven hit and a partner (an app, a telecom operator) who brings the viewers |
| 5 | **Latin America**, Spanish, then Brazilian Portuguese | Best retention in the category (20% on day 1, 4% on day 30) and 23% of downloads. Not modelled yet | Run the model with local prices first |

China, Japan, Korea, Europe and the Gulf wait. Russia waits too: payments and store rules there need a separate legal check.

## Where the briefs contradict each other, cost too much or do harm

Each row is a proposed deviation. Nothing is removed for good; it moves behind a gate.

| # | The briefs say | Problem | Better |
|---|---|---|---|
| 1 | 16 languages from the start (brief 1, section 13) | Lip sync in 15 extra languages adds $700 to $1,750 a season, up to half of its cost, for markets we are not in | Interface ready for 15. Dubs in 2 or 3 languages, subtitles elsewhere, a new dub when a country shows viewers |
| 2 | One ad may unlock "a film or episode" (brief 6, part 1) | One ad for a 90-minute film earns $0.0008 per viewing hour in Central Asia and the servers cost $0.011 | One ad opens one episode, or one film part of up to 3 minutes |
| 3 | Ads unlock episodes and also give coins (BR-514) | Coins from ads go around the limit of 15 | Ad unlocks only. Coins for ads stay off |
| 4 | 3 ads per unlock and 5 unlocks a day in the old rules, 10 or 20 in the research, 15 in brief 6 | Three answers to one question | 1 ad and 15 a day (D-017), with a country test against 5 |
| 5 | Free, Basic, Standard and Premium plans (brief 6, part 1) | Four plans for a catalogue of a few seasons confuse the viewer; each one is another store product and another set of refunds | Build any number of plans. Launch one, Premium, by week, month and year |
| 6 | "Billion-dollar scale", proof up to 100,000 concurrent viewers (briefs 3 and 6) | Servers are not what can kill us; an empty catalogue is | Design for growth, test 1,000 viewers at once for the MVP, publish the capacity model, buy nothing in advance |
| 7 | An advertising and marketing department of 12 agents, campaigns in many networks (brief 5) | Bought installs return 30 to 55 cents per dollar, even counting the free ones | One job at first: cut each episode into clips, publish with approval, measure who comes |
| 8 | Full AI studio with every named model (briefs 1, 2, 5) | Each adapter needs care, and prices change monthly | One good path per step, behind one interface. Add a second provider when the first fails or a benchmark beats it |
| 9 | Creators may generate with coins (implied in brief 6, part 2, section 6) | At a fair margin a 5-second clip costs about 633 coins in Central Asia | Studio for our own team only. Never unlimited |
| 10 | Photoreal quality, free local tools, several films overnight | The laptop needs about 10 hours for one finished minute | Local generation for openers and tests, paid models for winning seasons after approval |
| 11 | 838 API routes in the contract, drawn from all six briefs | Each unfinished route is a risk and a test to write | Bind only what MVP_SCOPE.md needs; the rest stays unbound and hidden |
| 12 | Company and payments in Kyrgyzstan (brief 6) | No Google Play merchant account and no Stripe for a Kyrgyz company. Halyk in Kyrgyzstan is now another bank; FINCA names only Elcard; MPO.KG may be the operator whose licences were suspended on 2026-12-11 (not confirmed) | Freedom Pay on the web, ads in the Android app. Decide on a second company in Kazakhstan with a lawyer before step 2 |
| 13 | The name DASTOVIA | DASTORIA, a live AI-drama channel, is one letter away, in India, which is market 4 (D-019) | Clear the name before buying domains, store listings or ads. The code is ready for a change |
| 14 | Rewarded ads for premium content on every platform | Google allows the unlock, but only AdMob in the apps sends our server a signed proof. On the web the proof is undocumented or missing | Ad unlocks in the Android app at launch. Web viewers get free episodes, coins and plans until a signed web callback has been seen (docs/research/ads-providers-2026-12.md) |

## What has to become an advantage, and how we will know

| Claim | Test | Fails if |
|---|---|---|
| Local languages win viewers | The same pilot in Russian and in Kyrgyz or Uzbek, half of the viewers each | The local dub keeps no more viewers than the Russian one |
| We can test stories faster | Five pilots in a month under $1,000 in total | Cost or correction time doubles the plan |
| Faces and voices stay the same | Viewers asked after episode 5; face-distance check per shot | More than one viewer in ten names it as a fault |
| Honest paying pays | Refunds under 3%, billing complaints under 5% of tickets | Either line is crossed two months in a row |

## Numbers on the wall

One north star: **seasons finished per weekly viewer.** Beside it: share of viewers reaching episode 10, payers within 35 days, verified unlocks per active viewer, cost per finished minute, LTV/CAC by country.

## Decisions only the founder can make

1. Company: a Kyrgyz ОсОО in the Creative Industries Park now, and whether to add one in Kazakhstan for store sales.
2. The name, after a trademark search.
3. Release of money gate by gate (FINANCIAL_MODEL.md section 8), starting with $38 for the model benchmark.
4. Bank, Freedom Pay and AdMob accounts; they need his documents, and the bank must not be under sanctions.
5. Whether a web ad without signed proof may ever open an episode. Our advice is no.
