# Review checklists

For the reviewers of our build workflows. Use the one list that fits the change, not all six.

**Run the tools first** and do not repeat what they report: `npm run lint`, `npm run typecheck`, `npm test`, `npm run db:check`, `flutter analyze`, `flutter test`. The lists hold what these do not find.

Origin of an item: **[P]** a trap shown by running our own code or database on 2026-12-17, **[E]** idea taken from ECC and checked against our design, **[D]** a rule of our documents that reviewers must not miss.

A list says what to check, not what is broken today. A defect you find goes to [KNOWN_ISSUES.md](KNOWN_ISSUES.md) with file, proof and owner.

## 0. Before you report

Report a finding only if you can answer all four **[E]**:

1. Which file and line?
2. Which input or state makes it fail, and what is the wrong result?
3. Did you read the caller, the neighbouring database rule and the test? The guard is often one step away.
4. Did you look it up in DATABASE.md, ARCHITECTURE.md and DECISIONS.md? It may be a recorded decision.

A blocking finding needs a proof: a failing test, a query, or a request with its answer. Check the proof too: a stand-in that never reaches the code "proves" anything **[P]**. Zero findings is a valid result. Do not report style, file length or "consider".

## 1. Backend module

- [ ] **Foreign data.** Every query on user data has the owner in its `where`. A test calls each route with the id of another user's row and gets the same answer as for an unknown id. **[E]**
- [ ] **State changes** are one conditional update (`where id and old status`), and a count of 0 is a conflict. Final states are final: a test tries every backward step, and nobody relies on a comment that says the database blocks it. **[P]**
- [ ] **Transactions.** No network call, storage call or sleep inside `inTransaction`. Locks follow the global order (ARCHITECTURE 4.4), audit comes last. **[D]**
- [ ] **One writer per table**; imports go only to lower layers (ARCHITECTURE 3.2). **[D]**
- [ ] **Lists** have a hard maximum, an order that ends with a unique column, and no query inside a loop over rows. **[E]**
- [ ] **Responses** are built from the contract schema, never a Prisma row passed on. Look for hashes, ciphertext, internal notes, e-mail addresses of other people. **[E]**
- [ ] **Rate limits.** Who shares the key? An address can be one mobile operator, a payment provider or our own web server. Check the class of the route **and** the global limit per address, which counts first. Calculate with 1,000 viewers behind one address and with a burst of callbacks. **[P]**
- [ ] **Outside calls and jobs.** Calls have a timeout, limited retries and a size limit, and foreign URLs go through `SafeHttpClient`. A job can run twice, or stop at any line, without double effect. **[D]**
- [ ] **Errors.** No `catch` that returns an empty list, null or a default without a log entry. The client can tell "nothing there" from "failed". **[E]**
- [ ] **Tests** run on real PostgreSQL with the integrity SQL; a mocked Prisma proves nothing here (ARCHITECTURE 24). **[D]**

## 2. Money path (coins, payments, refunds, ad unlocks, plans)

- [ ] **The server decides** price, coins, reward and plan. The request holds only ids. An amount sent by the client is refused (BR-355). **[D]**
- [ ] **Idempotency** key and effect are stored in the same transaction. Same key twice: one effect, same answer. Same key with another body: `IDEMPOTENCY_CONFLICT`. **[D]**
- [ ] **Two at once.** A test starts 20 parallel calls and expects exactly one debit, or exactly 15 unlocks on one day. **[D]**
- [ ] **Crash points.** For each step between the provider and our commit: what happens if the process stops here? Who repairs it, and when? **[E]**
- [ ] **Callbacks.** Signature over the raw bytes, before parsing. A failed check stores nothing. Duplicates, late events and wrong order each have a test. **[E]**
- [ ] **Truth comes from the provider's API.** A return page or an SDK event never credits anything. Amount, currency, environment and our reference are compared with our order. Sandbox proof never credits a live account. **[D]**
- [ ] **Refunds.** All refunds of a payment together never exceed the captured amount. Test two full refunds, one after the other and at the same time. **[P]**
- [ ] **Approvals** run once. The status is checked and changed under a row lock. After the request, nothing of it can change: action, payload, permission, target, expiry. **[P]**
- [ ] **Numbers.** Integers in minor units, with the exponent of the currency; rounding in one named place. Try 0, a negative value and NULL for every amount. Estimated and confirmed revenue are never added together (BR-890). **[D]**
- [ ] **Days.** Daily limits use the platform's reset zone (BR-216). Test one second before and after midnight. **[D]**

## 3. Web screen (Next.js 16)

- [ ] **No personal data in shared output.** Nothing that depends on the viewer (locked state, balance, plan, country) is in a static page, a cached fetch or a cached component. Open the page as two users and compare the HTML. **[E]**
- [ ] **The API decides.** `proxy.ts` (the former `middleware.ts`) and the gates are navigation only. Call the API without the role and expect a refusal. **[E]**
- [ ] **Every state ends.** Force loading, empty, error, offline, locked and no permission, and look at each. Also force "no session could be opened": a query with `enabled: ready` then never runs, so the page must show an error with Retry and not load for ever. **[P]**
- [ ] **Session refresh: refused or only failed?** **[P]**
  - 401 on the refresh (`REFRESH_TOKEN_INVALID`, `REFRESH_TOKEN_REUSED`): the session is over, the screen says "sign in again".
  - No network, timeout, 429 or 5xx: the session is kept. The caller gets **that** error, not the 401 of the first call. Otherwise the viewer is told to sign in, counts as a guest, or loses a running video.
  - Neither case ends in a raw error. Uploads are sent as `Blob` or bytes, because a stream cannot be repeated after the refresh.
- [ ] **Player.** A renewal that fails for a moment (0, 429, 5xx) leaves the video running. A token that ends during a film also works on an iPhone without Media Source Extensions, where the new token needs a reload of the source. Watch one episode for 35 s, swipe on, swipe back: no "too many devices". **[P]**
- [ ] **Double click and back button** on every button that buys, unlocks or sends. One idempotency key per action, kept for retries. **[D]**
- [ ] **Redirect targets** are checked with `InternalPathSchema`, on the server too. Try `//evil.example`, `/\evil.example` and a slash, a tab and a second slash. **[P]**
- [ ] **Public pages** are complete in the server HTML. Read the page source without JavaScript: a page that is indexed or in the sitemap shows its titles and links there, not a skeleton. One canonical address, `hreflang` that points back, 404 and not 200 for unknown titles. **[P]**
- [ ] **Keyboard only:** everything is reachable, focus is visible, a sheet keeps the focus, Escape closes it and focus returns to the trigger. Status changes are announced. **[E]**
- [ ] **Sizes:** 320 px wide, 200 % text, Arabic right to left, the longest translation. Prices and actions are not cut (COMPONENTS 0). **[D]**
- [ ] **Speed on a phone profile:** LCP at most 2.5 s, INP 200 ms, CLS 0.1 (NFR-PERF-06). Posters have fixed sizes. Video loads only for the current and the next item. **[D]**

## 4. Flutter screen

- [ ] **After every `await`:** is this object still wanted? The linter checks only `BuildContext`. Check `ref.mounted` in notifiers and "closed or paused meanwhile" in services, before a timer starts, a request goes out or a state changes. **[P]**
- [ ] **What is opened is closed:** timers, controllers, at most 3 video controllers. Swipe through 50 episodes and watch memory and decoder errors. **[E]**
- [ ] **Every state ends.** State is `AsyncValue` or a sealed type and every case is drawn. A plugin can also throw a `PlatformException`: it must lead to the error page and the reporter, not to a spinner without end. **[P]**
- [ ] **Session.** A lost connection during the renewal signs nobody out (`session_test.dart` keeps it so). A key store that cannot be read **now** is not an empty one: do not delete the tokens after one failed read. **[P]**
- [ ] **Player.** The token is renewed one minute before it ends (ARCHITECTURE 10.1), tested with 11 minutes of a film. Swipe on after 35 s, then back: no "too many devices". **[P]**
- [ ] **Rebuilds.** The playback position reaches only the page on screen, never the `PageView`. Count it with `debugOnRebuildDirtyWidget`; a few dozen small widgets per update are normal. Pictures are decoded at display size (`cacheWidth`). **[P]**
- [ ] **App life cycle:** call, lock screen, background, lost network, process killed during an ad or a purchase. After the return the screen asks the server for the truth. **[D]**
- [ ] **Ads and purchases.** The result comes from `getAdSession` or the server check, never from the SDK event. No link to a web payment in a store build. **[D]**
- [ ] **Deep links** are parsed, checked and cannot skip a guard or start a purchase. **[E]**
- [ ] **Errors** are mapped by `ErrorCode` to translated text. No exception text on the screen, nothing personal in crash reports or notifications. **[E]**
- [ ] **Layout on a real phone in profile mode:** `EdgeInsetsDirectional`, safe areas, 200 % text, hit areas of 44 (48 on the player), `Semantics` labels on icons. First frame after a swipe within 300 ms when preloaded (NFR-PERF-02). **[D]**

## 5. Migration

- [ ] **No applied migration was edited.** Compare with the last release: only new folders. Prisma does not warn: `migrate deploy` and `migrate status` both report success and the edited line never reaches the database (tested with 6.19.3). **[P]**
- [ ] **NULL passes a CHECK.** `coins > 0` is not false for NULL, so the row is accepted. Write `CHECK ((...) IS TRUE)` or test `IS NOT NULL` in the same branch. For each new CHECK, a test inserts one good row, one wrong row and one row with NULL. **[P]**
- [ ] **State triggers** name the columns that may change, not those that may not, and list the allowed steps. A new column is then protected by default. **[P]**
- [ ] **One file is one transaction.** Locks are kept to the end of the file. `NOT VALID` and `VALIDATE CONSTRAINT` belong in two migrations, otherwise the strong lock stays for the whole check. **[P]**
- [ ] **Never paste a whole `prisma/sql` file into a later migration.** Running one again locks about a hundred tables exclusively until it ends. Copy only the changed function or constraint. **[P]**
- [ ] **Rules of DATABASE.md 6.2** are followed: `lock_timeout`, `CREATE INDEX CONCURRENTLY` alone in its file, enum values in their own migration, backfill by a job in batches. **[D]**
- [ ] **Old code on the new schema.** Run the tests of the previous release on the migrated database. Remove a column one release later. **[D]**
- [ ] **Delete paths.** If the change starts to delete parent rows, each foreign key that points to them needs an index. Measured with 1 million child rows: about 100 ms per delete without it, about 0.3 ms with it. Other keys without an index are a recorded decision (DATABASE.md 4.3). **[P]**
- [ ] **New table:** owner module, purge rule, `is_test` if money or statistics touch it, append-only trigger if it is evidence. **[D]**
- [ ] **Populated copy.** Try it on a copy with realistic row counts and note the time. An empty database proves only the syntax. **[E]**

## 6. Release

- [ ] **What was checked and what was not** is written down: commit, commands, screens, devices. A green CI alone is not a release decision. **[E]**
- [ ] **The built product** was tested (production build, store build in release mode), not the development server. **[E]**
- [ ] **Main path by hand** on a phone and a desktop: open, watch, reach the locked episode, unlock by ad, by coins and by plan, sign in on a second device, refund. **[D]**
- [ ] **End-to-end tests** wait for something visible or a response, never for a fixed time and not for `networkidle`. A test that passes only on retry is a defect. **[D]**
- [ ] **Way back.** The previous version runs on the new schema; the command is written down and was tried in staging. A backup exists and one restore was tested. **[E]**
- [ ] **Switches** exist for payments, ads, AI spending and new features, and were flipped once. **[E]**
- [ ] **Live or sandbox:** each provider shows its state. Nothing in production is sandbox, mock or a test ad unit. What is not configured says so to the viewer. **[D]**
- [ ] **Secrets:** search the built web bundle (also every `NEXT_PUBLIC_` value), the app package, the container image and the logs of a test run. **[E]**
- [ ] **Alarms ring.** Trigger one wallet, one webhook and one queue alarm and see that a person receives it (ARCHITECTURE 21). **[E]**
- [ ] **Licences, stores and law:** each new package has a licence that allows a paid product. Version numbers, permissions, data forms, age rating and legal texts are right. Drafts are not published as final. **[D]**

**Stop the release** if one of these is true: a sensitive route without a server check, a payment event that can count twice, a migration that cannot run beside the old version, a secret in a public file, no tested way back. **[E]**

## 7. Advice from ECC that is wrong for us

Reviewers sometimes repeat it. Do not.

| Advice | Why not here |
|---|---|
| "`@updatedAt` does not fire on `updateMany`" | False for our Prisma 6.19.3: the date is refreshed (tested) |
| "An edited migration fails with P3006 everywhere" | False: it is skipped without a message (tested). See list 5 |
| Index every foreign key | Many have none, on purpose (DATABASE.md 4.3). See list 5 for the exception |
| Row level security with `auth.uid()` on every table | Supabase design. We have one API role and check in the services |
| `bigint` ids, `numeric` money | We use UUIDv7 and integer minor units |
| About 100 requests per 15 minutes and address | Would block normal viewers behind one mobile operator |
| Wait for `networkidle` in end-to-end tests | Video segments and analytics keep the network busy, so the test hangs or becomes random |
| Files under 800 lines, functions under 50 | Our route and schema tables are data. Length is no defect |

## Source and licence

Ideas marked [E] come from ECC, https://github.com/affaan-m/ECC, commit `bf100d562a6643406a67a0ec3c63a6b68058112f` (version 2.2.3), MIT licence, Copyright (c) 2026 Affaan Mustafa. Rewritten in our own words; no text or code was copied. Read in full or in part: agents `code-reviewer`, `security-reviewer`, `database-reviewer`, `typescript-reviewer`, `silent-failure-hunter`, `flutter-reviewer`; skills `database-migrations`, `prisma-patterns`, `security-review`, `nestjs-patterns`, `nextjs-turbopack`, `flutter-dart-code-review`, `production-audit`, `deployment-patterns`, `e2e-testing`, `accessibility`, `seo`. ECC itself is not installed and should not be (toolkit `LICENSES.md`).

The [P] items were checked with small scripts in `C:/project/vyora-lab/toolkit/ecc-review` (outside the repository, on the machine of 2026-12-17).
