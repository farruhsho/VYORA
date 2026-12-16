# VYORA — Risks

| ID | Risk | Impact | Mitigation | Owner/Status |
|---|---|---|---|---|
| R-001 | **iOS can't be built or tested on this Windows machine** (needs macOS + Xcode) | iOS acceptance criteria can't be verified locally | Write platform-correct Flutter/iOS code; set up CI on a macOS runner (GitHub Actions) once the repo is pushed; the founder tests on a Mac/TestFlight | Open |
| R-002 | Store policy: virtual coins and subscriptions sold in-app must use Apple IAP / Google Play Billing; web purchases unlocking in-app content are restricted | Rejection or lost revenue | Provider-independent entitlements; native billing on mobile; policy notes in `docs/research/monetization.md` | Open |
| R-003 | AI video character consistency isn't guaranteed by any provider | Quality of AI series | Reference-image workflows, per-scene regeneration, human QC gate; never claim perfect consistency | Open |
| R-004 | AI generation costs per finished minute could exceed content revenue | Unit economics | Cost model, per-project budgets, cost limits, no infinite retries, economy routing | Open |
| R-005 | Voice cloning and likeness rights | Legal | Voice consent records, licensed voices only, consent required before cloning | Open |
| R-006 | Weak TTS/STT coverage for Uzbek, Kazakh and Kyrgyz | Localization quality | Provider coverage matrix; human review gate per language | Open |
| R-007 | **The name DASTOVIA has no legal clearance.** (The old name VYORA was dropped on 2026-12-16 because `vyora.tv` is somebody else's live streaming service, D-016.) `.com`, `.app` and `.tv` were unregistered on 2026-12-16 and are not reserved for us | Somebody else registers the domains; a trademark conflict shows up after launch | Founder registers the domains; a lawyer runs the trademark search before public launch; native speakers confirm the meaning in the launch languages; name kept in config and tokens, never hardcoded | Open: founder action needed |
| R-008 | No Docker locally | Dev/prod parity | embedded-postgres (same PG major); docker-compose for servers | Mitigated |
| R-009 | Rewarded ads on web have weaker or no server-side verification than mobile SSV | Reward fraud | Server-issued ad sessions, caps, rate limits, risk scoring; research to confirm | Open |
