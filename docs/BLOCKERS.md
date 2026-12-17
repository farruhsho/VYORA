# DASTOVIA — Blockers

What stops work right now, and who can lift it. External dependencies of the launch (company, payment contracts, ad network, stores, domain) are in [PROJECT_STATUS.md](../PROJECT_STATUS.md), section "Blockers and external dependencies".

| Date | Blocker | Effect | Who lifts it |
|---|---|---|---|
| 2026-12-18 | The shared dev PostgreSQL port 54329 is held by node PID 22544 (`.../scratchpad/399360945665/scratchpad/api/dist/main.js`, started 2026-12-17 08:57 by another session), whose socket is connected to itself. No postgres.exe listens there | `npm run db:start` cannot bind 54329, and every engineer starts a private server (54339, 54359, 54371, 54381) | The session that started PID 22544, or the founder: stop that process, then `npm run db:start` |
| 2026-12-18 | Disk C: has 8 to 16 GB free and moves fast while the shoot writes; at 7.8 GB the API's storage check stopped answering for 12 s and two browser tests timed out | Real-backend walks and encodes are flaky under the shoot | Founder: more disk, or the shoot cleans its work folders |

Nothing in wave 1 waits for the founder. Wave 2 (money) waits for nothing either: every provider answers "awaiting configuration" until the founder brings a contract and keys.
