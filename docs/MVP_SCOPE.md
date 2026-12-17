# DASTOVIA: MVP scope and release gate

_2026-12-17. Brief 6, sections 3 and 14. Reasons and numbers: docs/PRODUCT_STRATEGY.md, docs/FINANCIAL_MODEL.md. Order of work: docs/IMPLEMENTATION_PLAN.md._

## The MVP in one sentence

A stranger in Kyrgyzstan opens a link, watches ten free episodes in Russian or Kyrgyz, unlocks the next one with an ad in the Android app, or with coins or a plan bought on the site, comes back tomorrow on another device, and the owner sees what it earned and what it cost.

Anything that does not serve this sentence waits.

## In scope

| Part | In the MVP | Waits, and what opens it |
|---|---|---|
| **Viewer** (web, Android) | Guest viewing, sign-up, login, password reset; home, catalogue, categories, search; series page, vertical player with sound and subtitle choice; history, resume, favourites; profile, language, account deletion | Comments, sharing rewards, recommendations by learning: enough viewers to need them. iOS: built in CI, released when somebody can test it on a Mac (R-001) |
| **Access** | At most 10 free episodes and at most 60 % of a season; 1 verified ad opens 1 episode, 15 a day, in the Android app; coins; plans Free, Basic, Standard and Premium by month and by year, and plans the owner adds, all inactive until the owner sets prices; one access decision on the server, behind every stream | Ads on the web: a signed callback from the network has been seen. A weekly period: possible, sold when the owner wants it. Plans with hand-picked titles: their lists need versions first. Coins for ads: not planned |
| **Payments** | Web checkout through Freedom Pay, prices in som, fiscal receipt; verified callbacks, refunds, cancellation, ledger, reconciliation | Finik QR: after the first provider settles real money. Google Play and Apple purchases: adapters ready, live only with a company the stores can pay |
| **AI studio** (own team only) | Idea to script, characters with a lock, story memory, scenes and shots, image, video, voice, music, edit and render, automatic checks with human approval, poster and trailer, cost before and after each job. One connected provider for each step | More providers: a benchmark shows a gain, or the first one fails. Selling generation: our own series pay first |
| **Marketing** | Logo and brand kit, posters, trailer, clips cut from episodes, search pages, calendar with approval, links that show where viewers came from | Buying ads, automatic posting, agent roles: LTV/CAC of 1.5 |
| **Owner** | Money in and out, users, views, ads (impressions, verified rewards and confirmed income kept apart), coin ledger, plans, AI cost per series, daily limit and prices, export, health | Forecasts, custom report builder: the owner asks twice for the same missing number |
| **Languages** | Interface and content in Russian, Kyrgyz and English; Uzbek and Kazakh with market 2 | Others: a country shows viewers |
| **Content at launch** | One finished series («РАНГ: ПЕПЕЛ», 5 episodes) plus two pilots; one full season before the payments open | Second season: the first keeps its viewers |

**Content is part of the scope.** By the default rule (BR-101) a five-episode series has three free episodes and two to sell. That is enough to test the payment, not to learn who pays: payments need at least one longer season.

## Two launches, not one

1. **Closed test.** 100 to 300 invited viewers, free episodes only, no payments. Opens with the gate lines marked **T**. It answers the first question, whether people keep watching, weeks before contracts with a bank and an ad network are signed. With 100 viewers a result of 50% means somewhere between 40% and 60%; invite 300 if two stories are to be compared.
2. **Public launch.** All lines. Both need the founder's decision (D-018).

## Release gate

A line is ticked only with a link to its evidence: a test run, a report or a signed document. "Code exists" is not evidence.

**State on 2026-12-17: none is met.** At 00:40 the repository had the contract, the schema, the designs and a backend skeleton with a health endpoint, but no user features and no migrations. The foundation is being built in parallel; docs/TASKS.md shows the current state.

| Met | Gate (brief 6, section 14) | Evidence required | Needs from the founder |
|---|---|---|---|
| [ ] | 1. **T** A new user can register | End-to-end test on web and Android; mail arrives | Mail service account |
| [ ] | 2. **T** A user can discover and watch eligible content | End-to-end test from home to the last second of an episode; a real finished series in the catalogue | Approval of the series |
| [ ] | 3. Content unlocks through a verified rewarded ad | Signed callback from the live network, shown in the ledger. A test double does not count | AdMob account, published app |
| [ ] | 4. The limit of 15 is enforced | Tests for the 15th, the 16th, two at once, a repeated event, the day change | - |
| [ ] | 5. Coins can be bought through a verified provider | Test-mode purchase, then one real purchase with refund and receipt | Company, bank account, Freedom Pay contract |
| [ ] | 6. Coin spending is safe | Parallel-spend test; ledger sum equals balance for every wallet | - |
| [ ] | 7. Plans work | Sandbox run: buy, renew, cancel, refund, expire | As in line 5 |
| [ ] | 8. **T** The player enforces access | Direct address, expired token, another user's token, guest on a locked episode: all refused | - |
| [ ] | 9. The owner sees real analytics and income | Every figure traced to rows; test data excluded; estimate and confirmed income apart | Real income needs lines 3 and 5 |
| [ ] | 10. Every production step has a connected provider | One episode made in the studio from idea to published video, with job log and licences of all models | API keys, or approval to use only local models |
| [ ] | 11. Marketing material can be made | Poster, trailer and three clips of the launch series, made in the product | - |
| [ ] | 12. Costs are measured | Cost per finished minute of that episode, set against FINANCIAL_MODEL.md | - |
| [ ] | 13. **T** Security tests pass | Report with no open high finding; access matrix tested by role | - |
| [ ] | 14. **T** Backup and recovery tested | Restore into an empty database, time measured | Hosting account |
| [ ] | 15. Legal blockers documented | [KG_LEGAL_READINESS.md](legal/KG_LEGAL_READINESS.md) exists as a draft. Still needed: a lawyer has read it; conflicts B-01 to B-17 are fixed or cleared in writing; Kyrgyz versions published | Lawyer, accountant, company |
| [ ] | 16. **T** No secrets and no invented money data | Secret scan; production refuses `is_test` rows and test providers | - |

Three lines we add:

| Met | Gate | Evidence required | Needs from the founder |
|---|---|---|---|
| [ ] | 17. **T** Everything published may be published | A licence for commercial use recorded for every model, voice, track and font in the series; content marked as AI-made where a platform or law asks | - |
| [ ] | 18. The name is cleared | Trademark search by a lawyer; domain registered (R-007, D-019) | Lawyer, purchase |
| [ ] | 19. **T** The series may be shown in Kyrgyzstan | Written answer of the Cinema Department: does streaming need a distribution certificate (KG_LEGAL_READINESS.md section 13) | Sends the question |

Six of the nineteen lines can be closed without the founder: 4, 6, 8, 13, 16 and 17. Lines 11 and 12 follow line 10. Start the account and contract work now, because banks and stores take longer than code.
