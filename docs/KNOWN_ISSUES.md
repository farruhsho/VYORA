# DASTOVIA — Known issues

| ID | Date | Issue | Severity | Status |
|---|---|---|---|---|
| K-001 | 2026-12-16 | Environment: `ANDROID_HOME` is set to `C:\Program Files\Java\jdk-17` (a JDK path, not the Android SDK). Flutter still finds the SDK at `%LOCALAPPDATA%\Android\Sdk`. `java` on PATH is 1.8 while `JAVA_HOME` is JDK 17. Flutter uses the Android Studio JBR 21. | Low (machine config) | Open: the founder can set `ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk` |
| K-002 | 2026-12-16 | The `.idea/` IntelliJ project at the repo root still points at the old Flutter location (`app.iml` moved to `apps/mobile/`). Reopen `apps/mobile` in Android Studio. | Low | Open |
| K-003 | 2026-12-17 | `npm audit --omit=dev`: 4 high, 0 critical. All in the Prisma command line (`prisma` → `@prisma/config` → `deepmerge-ts` GHSA-ggr8-5vv4-36mx, `effect` GHSA-7589-6fvf-x4pw). Not part of the running server: the tool reads only our own config during build and migration. The fix is Prisma 7, a breaking change (D-002) | Low for visitors | Accepted until 2027-03-01 in `scripts/check-audit.mjs`, which CI runs; every other high advisory fails there |
| K-004 | 2026-12-17 | Free episodes do not follow the rule of BR-101 yet: a new series gets 10. Column, setting and function exist, `catalog` and `access` have to use them (plan, S-10) | High for short series | Open, integration of wave 1 |
| K-005 | 2026-12-17 | No picture has a focus yet, and no screen can set one (plan, S-12). Until then titles stand below the picture or use the usual portrait of `framing.ts` | Medium | Open, integration of wave 1 and W3-5 |
| K-006 | 2026-12-17 | Kyrgyz (`ky`) is a launch language and the law asks for it (B-09). The web has no Kyrgyz texts (only `en`, `ru`, `ar`); the app has 97 of 222, not checked by a native reader, the rest appears in English | High before the public launch | Open, W5-3 and W5-4, needs a native reader |
| K-007 | 2026-12-17 | The age mark in the corner of the picture, at least 5 % of the frame (BR-1402, B-08), is in the web player (`RatingMark`), not in the mobile player | High before the public launch | Open, W1-6 |
| K-008 | 2026-12-17 | The Dart code that the app generates from the contract is older than the contract. CI compares it and fails until `node tool/generate.mjs` ran in `apps/mobile` (plan, S-13) | Medium | Open, owner of the app |
| K-009 | 2026-12-17 | Deadlines of complaints and appeals (BR-1310, BR-1312), the refund of BR-627 and BR-727 and the switch of BR-521 exist as settings and rules, without the packages that use them | Planned | W3-6, W2-3, W2-2 |
