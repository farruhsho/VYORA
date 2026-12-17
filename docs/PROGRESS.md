# DASTOVIA — Progress

Short and visible. Details: [PROJECT_STATUS.md](../PROJECT_STATUS.md), tests: [TEST_RESULTS.md](TEST_RESULTS.md), plan: [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md).

## Wave 1, the viewer journey (P1): integrated 2026-12-18

What a person can do now, in real Chrome against the real API and database (screens in [progress/wave-1](progress/wave-1/)):

1. Open the start page and see three photoreal demo titles with their posters (`01-discover`).
2. Open a series page: rating, genres, 12 episodes, "the first 10 episodes are free" (`02-series`).
3. Watch episode 1 from the protected HLS stream of the API, with subtitles and the age mark; it goes on to episode 2 by itself (`03-watch`).
4. Open episode 11 and read why it is locked, with no video loaded and no button that does not work (`04-locked`).
5. Find the Russian title «Демо: Зал рангов» by its English name (`05-search`), open the film page (`06-film`), and play the feed (`07-feed`).
6. As a guest, watch, register, bring the watched episode into the new account (`08-merge-phone`), confirm the address from the mail, and continue on a second device at the same second (`09-account-continue-phone`, `10-account-profile-ru-desktop`).
7. On a phone and on a desktop. The account screens were checked against the real API in English, Russian and Arabic (right to left); the viewer screens against the real API in English, and in all three languages against the stand-in API of W1-5A.

The Android app has the same screens and passes `flutter analyze` and its 154 widget tests against the same contract; it was not walked on a device or an emulator in this run.

Not visible yet: money (wave 2): coins, ads, plans. A locked episode says only why it is locked. Other languages of the demo titles wait for the language gate G7 (W4-6).

| Wave | State |
|---|---|
| 0, foundation | Done |
| 1, viewer journey | Integrated, all checks green; open items in [KNOWN_ISSUES.md](KNOWN_ISSUES.md) K-010 to K-016 |
| 2, money | Not started |
| 3 to 5 | Not started |
