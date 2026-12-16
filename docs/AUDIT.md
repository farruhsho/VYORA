# DASTOVIA audit: what existed on the evening of 16 December 2026

Baseline: commit `bb9696d` (2026-12-16 23:58). Method: file list and content of that commit, the commands below, and the founder's brief 6. Changes of the following night are named where they close a gap. This file is a snapshot. It is not updated; current state is in `PROJECT_STATUS.md`.

## 1. Short answer

**No viewer, creator or owner could use anything yet.** There was a detailed design, a contract package that compiles and is tested, a database schema that PostgreSQL accepts, a brand study, and three nearly empty applications.

| Kind | Amount | Works? |
|---|---|---|
| Design and research documents | 26 Markdown files in `docs/` besides the founder's six briefs | They describe. They run nothing |
| API contract | 838 routes in 23 domains, 29,800 lines including generated enums | Compiles, tests pass. **No route was served** |
| Database schema | 196 tables, 101 triggers, 193 CHECKs | Applies to an empty PostgreSQL 17. **No migration and no seed existed** |
| Backend code | 475 lines: configuration, Prisma, errors, health | Starts, answers two health routes |
| Web code | 137 lines | The unchanged "Create Next App" page |
| Mobile code | 122 lines | The unchanged Flutter counter, with the new app name and id |
| Product tests | None for backend, web or mobile | The only Flutter test checks the counter |

## 2. Module by module

**Built** = code that does the job. **Contract** = types and routes only. **Schema** = tables and constraints only. **Paper** = documents only.

| Module | State | What really existed | Missing for brief 6 |
|---|---|---|---|
| Backend core | Built, small | Validated configuration, Prisma service, error envelope, request id, secret redaction in logs, helmet, CORS, rate limit per process, `/health/live`, `/health/ready` | Contract binding, guards, idempotency, audit, jobs, cache, vault |
| Accounts, sessions, guests, roles, MFA | Contract + schema | - | Everything that runs |
| Catalog, search | Contract + schema | - | Everything that runs. **Films did not exist in any layer** |
| Player, progress, history | Contract + schema | - | Everything that runs. No video had ever been packaged to HLS by this code |
| Access resolver | Paper + schema | Rules and a decision table | The resolver |
| Coins and ledger | Schema, strong | Append-only ledger, gapless numbers, reconciliation at commit. Tested with SQL under concurrency on 16 December | The service |
| Rewarded ads | Contract + schema, **old rule** | 3 ads per unlock, 5 a day, web reward trusted the browser | The rule of brief 6 in every layer, and an ad provider |
| Plans, subscriptions | Contract + schema | One kind of premium | Free, Basic, Standard, Premium, own plans; streams, quality, ads per plan |
| Payments | Contract + schema for Stripe and the two stores | No adapter | Local providers for Kyrgyzstan, hosted checkout, any adapter |
| Finance | Contract + schema, thin | Payments, refunds, expenses, reconciliation items | Settlements, bank statement, cash flow, tax estimate, estimated apart from confirmed |
| Owner | Did not exist | A "super admin" with every permission; the finance role saw the full reports | Owner role, owner-only settings, re-authentication for reports |
| Admin panel, Creator Studio | Contract, screens on paper | 108 screen descriptions, viewer screens included | Every screen |
| AI gateway, pipeline, characters, quality | Contract + schema | - | Every adapter and worker |
| Localization, moderation, notifications, SEO, marketing, branding | Contract + schema | - | Everything that runs |
| Analytics | Contract + schema | Event catalog, daily tables | Collection, rollups, valid views, suspicious views |
| Design tokens | Built | Generated CSS, TypeScript and Dart with a contrast report | Use in the apps |
| Brand | Built as files | Five logo directions with exports. "Monument" chosen, then the name changed | Final DASTOVIA logo |
| Video tools lab | Outside the repository | First checks of nine named editing tools, research notes | Video agent, character engine |
| CI | File only | Node, Flutter and iOS jobs | Never confirmed green here. `jest` ends with an error while the backend has no test, so the Node job **cannot** pass until the first test exists |
| Deployment, backups, monitoring | Paper | - | All |

## 3. What was only a document

These sentences were true in documents and false in the product. They stay false until code and tests exist:

- "One access resolver decides everything." No resolver.
- "Rewards are verified by the ad network." No ad account, no callback handler.
- "Payments are idempotent." True for the tables, no payment code.
- "Every staff action is audited." True for the table, no staff action.
- "The limit of unlocks is enforced." On that evening neither the old nor the new limit was enforced anywhere.
- "AI creates characters, scenes and voices." No provider connected, no key, budget 0.
- "Web, Android and iOS." Two templates. iOS cannot be compiled on this Windows machine.

## 4. External accounts

None was connected: no payment provider, bank, Apple, Google Play, AdMob, Ad Manager, AI, e-mail, storage or push account. So there was no revenue, no ad view and no real figure of any kind.

## 5. Brief 6 against the design, and the change of the night

Schema, contract and documents were changed on 17 December before backend work started, so no data and no released client is affected.

| Brief 6 | On the evening | After the change (design, schema, contract) | Still to build |
|---|---|---|---|
| One verified ad opens one episode or film | 3 ads, episodes only | Episode, film, season or bundle; BR-214 | Service, AdMob adapter, screens |
| 15 per account and day, reset zone, owner only | 5 per day, changeable by staff | Counter and limit inside the database; versioned rules per country and platform; BR-216, BR-217 | Service, owner screen |
| Unlock can end, and is never paid twice | Always permanent | 48 h by default, configurable; BR-218, BR-219 | Resolver |
| Films | Missing | `series.content_type`, rules in triggers; BR-113 | Pages |
| Plans | One kind | Tiers with benefits per plan; BR-600, BR-601 | Service, prices from the owner |
| Owner and six staff roles | Super admin | `owner`, `tech_admin`, owner-only permissions; BR-858 to BR-860 | Guards, seed |
| Kyrgyz banks beside Stripe and the stores | Stripe and stores | Provider table, routes, order before payment, saved cards; BR-416, BR-417, BR-626 | Adapters after a contract |
| Settled, waiting, confirmed, estimated | One mixed view | Settlements, bank lines, separate fields; BR-890 to BR-894 | Importers, reports |
| Views by access method, drop-off, suspicious views | Partly | Valid view rule, daily table per episode; BR-765 | Collection, rollup |
| Exports CSV, XLSX, PDF | CSV | Formats and permission per report | Export job |
| Gaps found by the architects | Tables missing for ticket messages, staff exports, report schedules, safety terms; a guest index; two setting limits | Closed (ARCHITECTURE.md section 26, rows 7 to 10 and 12) | - |

## 6. Proof of the daily limit

Run on 17 December 2026 against PostgreSQL 17 in a database of its own, with 40 parallel connections. It proves the **database**, not yet the API: the same test must be repeated through the service.

```
npm run db:check -- --keep --db app_<name>_test
node apps/backend/prisma/sql/reward-limit.proof.mjs --db app_<name>_test
```

| Test | Result |
|---|---|
| 1st, 15th, 16th unlock | 0 → 1, 14 → 15, then `LIMIT_REACHED` |
| 40 verified ads at the same moment, five rounds | 15 unlocked and 25 refused in every round; slots 1 to 15 used once each |
| One ad completed by 40 connections at once | 1 unlock, 39 times "already done", counter 1 |
| 80 direct requests for a slot | 15 granted |
| 40 raw increments past all functions | Stop at 15 by a CHECK |
| Lower or delete the counter, insert a 16th unlocked row | Refused |
| Unlock without proof; the same provider event twice | Refused |
| Two verified ads for one episode | 1 unlock, 1 slot |
| Reset | At 00:00 Asia/Bishkek (18:00 UTC), not at 00:00 UTC |
| Change of the time zone there and back | No second allowance |
| Reversal of an unlock | The slot stays used |
| Reconciliation of counters and unlocks | No difference except the one made on purpose |

Not covered by this proof: weekly, per-title, cooldown and eligibility rules (service), the signature of the ad network, and several accounts of one person (risk rules BR-540 to BR-546).

## 7. Checks behind this audit

| Command | Result |
|---|---|
| `git ls-tree -r bb9696d`, `git show`, `git grep -c` | The figures of sections 1 and 2 |
| `npm run db:check` on 17 December | All SQL files apply twice: 219 tables, 129 triggers, 225 CHECKs, 733 indexes |
| `npm test -w @platform/contracts` on 17 December | 31 of 31 pass; 863 routes in 23 domains |
| `npx jest` in `apps/backend` | Exit code 1: no tests found |
| iOS build, CI run, web and mobile in a browser or device | **Not run for this audit** |
