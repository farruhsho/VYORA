# Requests for the amendment after the architect's review fixes (2026-12-17)

First read `git log -5`, `git diff HEAD~3 --stat` and docs/DECISIONS.md: part of this list may be done already. Do not repeat it.
Six engineers build wave 1 at the same time in apps/backend/src/modules/{media,rights,catalog,studio-core,studio,access,playback,discovery,engagement}, apps/web and apps/mobile. Never edit those paths. Changes to schema, SQL and contracts must be ADDITIVE for them: no renamed or removed column, type, route or export. Rebuild packages/contracts only when it compiles.

## A. Providers and markets
1. Payment providers: add Freedom Pay (first, adapterKey `freedompay`) and Finik; KICB as a reserve value. Stripe cannot be opened by a company in Kyrgyzstan: keep its adapter value as "awaiting configuration" and record why.
2. A company in Kyrgyzstan cannot sell in the app through Google Play today: in-app purchase stays off by default, per store and country, as an owner setting.
3. Freedom Pay callback: the MD5 signature proves little. Only the status request, compared with our amount, currency and order, counts as paid. Polling when no callback comes. A chargeback after the coins were spent creates a debt, never a silent loss.
4. Prices in som (KGS) as price rows; a fiscal receipt per payment and refund (port, "awaiting configuration").
5. Ad networks: AdMob first, then Yandex and AppLixir (web). Every network has a proof level: SERVER_VERIFIED or CLIENT_ATTESTED. A client-attested event never opens content by default; only the owner can allow it per network, and the panel shows the risk.

## B. Limits and prices
6. Hourly caps of BR-510 and BR-520 conflict with fifteen unlocks a day: the brief wins, so the default hourly cap must allow fifteen in one evening; keep it as an owner setting against abuse.
7. Ad unlock duration: 72 h proposed by finance, 48 h in the rules. Keep one owner setting; take the value of brief 6, otherwise 72 h, and write down the reason.
8. Coin price of an episode: finance proposes 40 coins; owner setting, the seed uses it.
9. Free episodes: the default 10 gives a five-episode series nothing to sell. Add the rule: the default is the smaller of 10 and 60 % of the season (at least 1); the owner can set it per series.

## C. Law of Kyrgyzstan (docs/legal/KG_LEGAL_READINESS.md, B-01 to B-17)
10. Settings and deadlines: minimum age 14 (owner sets it per country), export of personal data within 7 working days, complaints within 5 working days, notice of changed terms 30 days ahead, age mark on every title, pro-rata refund of a plan, interface in Kyrgyz, days without ads (mourning) as a calendar the owner edits.

## D. Defects proved by running our code (C:/project/vyora-lab/toolkit/ecc-review, proposed-fixes.sql)
11. prisma/sql/001_integrity.sql: PostgreSQL accepts NULL for a pack's coins, an unlock's price, the amounts of promo codes, and a plan with 50 bonus coins and no coins. Take the tested fixes over, also into the migration.
12. An approval can go from REJECTED, EXECUTED or EXPIRED back to an open state: forbid it (nine allowed steps; FAILED is final, a new request is needed).
13. The sum of refunds of a payment can exceed what was captured: forbid it in the database, also for two refunds at the same time.
14. ARCHITECTURE 10.2: a heartbeat ends only the lease of the other sessions of the same device, never the sessions.
15. Limits per address: many viewers share one mobile address. Guest start, sign-in and registration need their own classes; provider callbacks only their own class limit; anonymous page requests of our web server must not share one viewer limit (service identity or caching). Wrong passwords stay slowed down per account.
16. 002_growth_identity.sql:597 accepts slash, tab, slash. 003_monetization.sql:489 has a condition that is always true. The header of 001_integrity.sql calls re-running safe although it locks 103 tables.
17. scripts/rename-brand.mjs:59 crashes on tracked files that were deleted and would change the store id.

## E. Requests of the foundations
18. sessions.authenticated_at; guest_sessions.preferences as JSON; a WebhookSource value for AppLixir; a pending reward time zone; ReauthResult carries the new token pair for the app; a setting for the served regions.
19. Key pictures (poster, cover, still) need a focus: head, brows, lips and chin as optional fractions 0..1, so a title never covers a face (docs/design/QUALITY_BAR.md).
20. packages/design-tokens: `.vy-focus-ring` uses a variable that does not exist (`--vy-button-focus-ring-color` against `--vy-button-focus-ring`); add a chart palette that passes contrast in dark mode.
21. docs/design: BRAND 9.2, 9.3 and COMPONENTS 5.1, 5.2: the leaving curve becomes `standard`; BRAND 5.5(5), 11 and COMPONENTS 5.3, 6.1 and the tokens `component.locked-episode.*` describe the locked sheet of QUALITY_BAR.md; SCREENS and COMPONENTS: "1 of 3 ads" becomes one ad per episode and fifteen a day; COMPONENTS 4.1 price on tiles; SCREENS V08. "Super admin" becomes "owner" where money and rights are meant. vy_locale and Vy* names become app_locale and App*.
22. .github/workflows/ci.yml: db:check, db:verify, jobs:ensure, reward-limit.proof.mjs, generate.mjs --check of the app, IP_HASH_SECRET in the environment. `npm audit --omit=dev` with its result in docs/KNOWN_ISSUES.md.
23. DATABASE.md 6.1 (migrations and seed exist), ARCHITECTURE 4.10, 11.3, 20.1, 20.2, 22 as the backend foundation built them. Development databases must be UTF8: app_dev and app_test have the encoding WIN1251 and no data; recreate them and run db:setup.
24. Copy the open defects of docs/REVIEW_CHECKLISTS.md's review that stay open into docs/KNOWN_ISSUES.md, and the new numbers of docs/FINANCIAL_MODEL.md into docs/RISKS.md.
