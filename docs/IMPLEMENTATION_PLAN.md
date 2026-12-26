# DASTOVIA: implementation plan

_2026-12-17, amended the same day after the architecture review (ARCHITECTURE 27). Waves 1 to 5 on top of wave 0 (backend kernel, web and mobile foundation). Scope: [MVP_SCOPE.md](MVP_SCOPE.md). Design: [ARCHITECTURE.md](ARCHITECTURE.md). Rules: [BUSINESS_RULES.md](BUSINESS_RULES.md)._

**In short.** 30 packages in 5 waves, 6 per wave; four large ones have two parts, each for one engineer. The contract has 872 routes: 612 are built, 260 stay unbound with a reason (section 8). Each package has one owner, its own paths, and acceptance criteria that a reviewer can run. Where this plan and ARCHITECTURE.md or the contract differ, those two win.

Contents: [1 Rules](#1-rules-for-every-package) · [2 Integrator](#2-work-of-the-integrator) · [3 Overview](#3-overview) · [4 Packages](#4-packages) · [5 The 24 tests](#5-the-24-tests-of-brief-6) · [6 Release gate](#6-release-gate) · [7 Test vectors and legal points](#7-test-vectors-legal-points-packages-to-install) · [8 Unbound routes](#8-unbound-routes) · [9 Requests](#9-requests-to-schema-contract-and-architecture) · [10 Founder](#10-what-only-the-founder-can-do) · [11 Risks](#11-risks)

## 1. Rules for every package

1. **Own paths only.** Nobody but the integrator edits `app.module.ts`, `main.ts`, `src/kernel`, `src/common`, `src/config`, `schema.prisma`, migrations, `packages/contracts`, the root `package.json`, lock files or CI. Needs go into `changeRequests`, with the exact text to insert.
2. **Types first.** A backend package writes `<module>.types.ts` and its exported classes with the signatures below as its first step, then the bodies. Packages that start at the same time code and test against these types with fakes in test code. The integrator runs the real combination.
3. **A new sub-folder is its own Nest module** (`modules/studio/shots/shots.module.ts`). It never edits the module file of a neighbour. `changeRequests` names the class to register.
4. **`area: web` can include a backend half.** Then the rules of both areas apply: database tests for the module, a real browser for the screens. Without that half the screen does not count as done.
5. **Web files.** Only the wiring owner of a wave edits `src/config`, `src/components` and the shared text files. Others use their own route group, their `features` folder and their own text file in `en` and `ru`. Lines for the navigation and the address list go into `changeRequests`.
6. **Unbound means invisible.** No client calls a route of section 8, and no text promises its function. The menu entry stays `ready: false`. The typed client of the contracts leaves these routes out.
7. **Personal data.** A module that stores it registers `UserDataContributors` (export and erase). A module with data of guests also registers `GuestMergeContributors`. Both have a test.
8. **Money, rewards, access.** One transaction, row lock, idempotency key, append-only ledger. A test with real parallel connections, not with mocks. An idempotent route names the place of its key in `@Route`; a staff action without a key column uses `StaffOperationsService.once` (ARCHITECTURE 4.3). Whoever grants, refunds or opens something by hand takes `app_lock_four_eyes` before reading the sums of BR-853.
9. **Without credentials** an adapter answers `AWAITING_CONFIGURATION`. Doubles live in test code and speak the real format. No flag anywhere skips a check of a signature, payment or ad.
10. **Tests of brief 6** carry their number in the title: `[B6-07] the same event 40 times uses one slot`. Reviewers work with [REVIEW_CHECKLISTS.md](REVIEW_CHECKLISTS.md). The test harness makes a database per test file (`app_s_…_test`) and removes it; a database that a package makes by hand is called `app_<package>_test`, for example `app_w1_1_test`.

## 2. Work of the integrator

At the end of each wave, besides the steps of the workflow:

1. Register modules, jobs, publication checks and menu entries from the `changeRequests`.
2. **Routes.** `packages/contracts/src/route-plan.ts` exists and holds the routes of section 8 by group. The start-up test fails when a bound route is in that list. In wave 1 add `scripts/check-routes.mjs`, which reads the route lists of this document. It fails when: a route of a finished wave is not bound, a route is neither in a package nor in section 8, a route has two owners, or code in `apps/web/src` or `apps/mobile/lib` calls a route that is not bound yet. It runs in CI with the number of the last finished wave. OpenAPI lists only bound routes; the others answer 404 in the normal error format.
3. **Wave 1 also checks wave 0**: the 74 routes of the list below are bound, and TV-34 passes. What is missing is repaired here.
4. **Prepare the next wave** before it starts: install the packages of section 7, create the text files named in `owns` as `{}` in `en` and `ru` and register them, create missing route groups.
5. The menu test compares `ready` with the pages that exist. It must ignore folder names in parentheses.
6. The requests of section 9 that name a wave are tasks of that wave, with the integrator as owner.

**Repairs of wave 1.** Found by the review after the packages had started:

- `analytics.rollup` does not exist yet, and `AnalyticsService.seriesStats` is missing. W1-4 needs both for the ranking. The integrator builds the part for `series_stats_daily` and `episode_stats_daily` in `modules/analytics/series-stats.*`: views, starts, completions and saves per title and day, without test rows. The other reports stay in W3-2, which finds these files there.
- Public pages send `WEB_SERVER_TOKEN` (ARCHITECTURE 20.2), otherwise all visitors share one limit.

**Routes of wave 0 (74)**

- `auth` (21): config, createGuestSession, deleteGuestSession, register, login, oauthSignIn, completeOAuth, mfaChallenge, resolveDeviceLimit, refresh, logout, logoutAll, reauth, verifyEmail, resendVerification, forgotPassword, resetPassword, enrollTotp, verifyTotp, replaceRecoveryCodes, disableTotp
- `users` (25): getMe, updateMe, getPreferences, updatePreferences, changeRewardTimeZone, previewGuestMerge, mergeGuest, listSessions, revokeSession, getSecurity, listSecurityEvents, changePassword, requestEmailChange, confirmEmailChange, linkAccount, unlinkAccount, getConsents, recordConsents, getLegalDocument, acceptLegalDocuments, listExports, requestExport, getExportDownload, requestDeletion, restoreAccount
- `webhooks` (9): receiveAppleSignIn, receiveStripe, receiveGooglePlay, receiveAppStore, receivePaymentGateway, receiveAdVerification, receiveCloudflareStream, receiveAiProvider, receiveEmailProvider
- `analytics` (1): ingestEvents
- `security` (2): getLiveness, getReadiness
- `admin` (16): listApprovals, getApprovalSummary, getApproval, decideApproval, cancelApproval, listDataRequests, resolveDataRequest, listLegalDocuments, createLegalDocument, getLegalDocument, updateLegalDocument, deleteLegalDocument, publishLegalVersion, listTesters, addTester, removeTester

## 3. Overview

### Wave 1: Viewer journey (P1)

A stranger finds a series, watches, signs up and continues on another device, on the web and on Android.

| Step | Package | Area | Visible result | Needs | Routes |
|---|---|---|---|---|---|
| 1 | [W1-1 Media: from upload to a protected HLS stream](#w1-1) | backend | A clip plays through the signed address in a browser | - | 17 |
| 2 | [W1-2 Catalog, publication and the gates an uploaded episode needs](#w1-2) | backend | An uploaded episode goes live only after its gates | W1-1 | 39 |
| 3 | [W1-3 Access decision, playback and progress](#w1-3) | backend | A free episode plays, a locked one answers with its reason | W1-1, W1-2 | 16 |
| 4 | [W1-4 Discovery, search, favourites and the content importer](#w1-4) | backend | A filled catalogue with photoreal demo titles | W1-1, W1-2, W1-3, rollup of the integrator | 30 |
| 5 | [W1-5 Web viewer: from the first visit to the last second](#w1-5) | web, wiring | The whole viewer journey in Chrome | W1-1, W1-2, W1-3, W1-4 | - |
| 5 | [W1-6 Android viewer: the same journey in the app](#w1-6) | mobile | The same journey in the Android app | W1-1, W1-2, W1-3, W1-4 | - |

### Wave 2: Money (P2)

A locked episode opens with one verified ad, with coins or with a plan. The owner controls every price and limit.

| Step | Package | Area | Visible result | Needs | Routes |
|---|---|---|---|---|---|
| 1 | [W2-1 Wallet, ledger and coin unlock](#w2-1) | backend | Coins open episode 11 once | W1-2, W1-3 | 5 |
| 2 | [W2-2 Rewarded ads: one verified ad, one unlock, fifteen a day](#w2-2) | backend | Ad 15 opens, ad 16 is refused | W1-3, W2-1 | 15 |
| 3 | [W2-3 Billing: coin packs, plans, Freedom Pay, renewals, refunds](#w2-3) | backend | A test purchase, renewal and refund against a fake bank | W1-3, W2-1, W2-2 | 38 |
| 4 | [W2-4 Web: locked episode, wallet, shop and plans](#w2-4) | web, wiring | The locked sheet, wallet, shop and plans | W1-5, W2-1, W2-2, W2-3 | - |
| 4 | [W2-5 Owner control: prices, limits, plans, providers, switches](#w2-5) | web | The owner changes 15 to 12 and it works at once | W1-2, W2-1, W2-2, W2-3 | 13 |
| 4 | [W2-6 Android: rewarded ad, coins and plans in the app](#w2-6) | mobile | The ad flow in the app with a fake SDK | W1-6, W2-1, W2-2, W2-3 | - |

### Wave 3: Owner, finance, people, trust (P3)

The owner sees what comes in and what it costs. The team runs content, users, support and takedowns in the panel.

| Step | Package | Area | Visible result | Needs | Routes |
|---|---|---|---|---|---|
| 1 | [W3-1 Finance: money in, money out, money on the account](#w3-1) | web | Captured, settled and received money side by side | W2-2, W2-3, W2-5 | 24 |
| 2 | [W3-2 Owner dashboard, analytics and exports](#w3-2) | web | The first page of the owner, with exports | W1-4, W2-2, W2-3, W3-1 | 18 |
| 1 | [W3-3 People, roles, corrections and the role matrix](#w3-3) | web | A user page with corrections, and the role matrix | W2-1, W2-5 | 25 |
| 1 | [W3-4 Security center and system health](#w3-4) | web | Security center and health page | W2-2 | 16 |
| 1 | [W3-5 Content desk: upload, rights, gates and removal in the panel](#w3-5) | web, wiring | Upload to published without a command line | W1-2, W1-4, W2-1 | 8 |
| 1 | [W3-6 Support, reports, moderation and copyright notices](#w3-6) | web | A ticket, a report and a takedown from start to end | W2-3 | 28 |

### Wave 4: Studio (P4)

One episode goes from idea to published inside the product, with gates, costs and a locked cast.

| Step | Package | Area | Visible result | Needs | Routes |
|---|---|---|---|---|---|
| 1 | [W4-1 AI gateway: one door, budgets, retries, cost of every attempt](#w4-1) | backend | A local model makes a picture at cost 0 | W1-1, W2-5 | 38 |
| 2 | [W4-2 Story: idea, bible, screenplay, scenes](#w4-2) | web, wiring | A series from idea to scenes, also by hand | W1-2, W4-1 | 41 |
| 3 | [W4-3 Characters: one face for the whole series, one voice, a written consent](#w4-3) | web | A locked character with impact list | W4-1, W4-2 | 33 |
| 4 | [W4-4 Picture: storyboard, shots, takes and the quality board](#w4-4) | web | Takes side by side, one chosen and approved | W4-1, W4-2, W4-3 | 22 |
| 5 | [W4-5 Sound, cut, render, quality check, publish](#w4-5) | web | A rendered episode from five clips | W1-1, W1-2, W4-3, W4-4 | 17 |
| 6 | [W4-6 Languages, subtitles, and the control room of AI](#w4-6) | web | Kyrgyz subtitles added to a published episode | W1-1, W4-1, W4-2, W4-5 | 20 |

### Wave 5: Brand, marketing, search, release (P5, P6)

Posters, trailer, campaign and public pages. Then proof: attack, load, restore, full journeys, the release gate.

| Step | Package | Area | Visible result | Needs | Routes |
|---|---|---|---|---|---|
| 1 | [W5-1 Brand kits, posters, thumbnails and trailers](#w5-1) | web | Poster and trailer of one series in three languages | W1-1, W4-1, W4-3, W4-5 | 17 |
| 2 | [W5-2 Marketing: campaign, calendar, links that show where viewers came from](#w5-2) | web | A campaign package and a link with its clicks | W3-2, W4-1, W5-1 | 39 |
| 1 | [W5-3 Landing page, public pages and SEO](#w5-3) | web, wiring | Landing page and public series page | W1-5, W2-4 | 15 |
| 1 | [W5-4 Android release candidate](#w5-4) | mobile | A build for testers | W1-6, W2-6, W3-6 | - |
| 1 | [W5-5 Operations: images, deployment, backup that was restored, alarms](#w5-5) | infra | A database brought back from a backup, with the time | - | - |
| 2 | [W5-6 Proof: security tests, load, full journeys, the release gate](#w5-6) | infra | The release gate with evidence | W3-3, W3-4, W5-5 | - |

**Step** is the natural order inside a wave. With four places at once, packages of a later step start on the types of the earlier ones (rule 2). **Wiring** marks the owner of the shared web files.

**Packages in two parts.** Four packages are too large for one engineer and one review. Their parts have separate files, so they can run one after the other or side by side once the types stand. W1-2 and W1-5 were already running when the review asked for this: there, a part that the first run does not finish is a package of its own in the next run, not a long list of repairs.

| Package | Part a | Part b |
|---|---|---|
| W1-2 | Series, seasons, episodes, films, gates, publication | Genres, collections, home rails, languages (`modules/catalog/taxonomy/**`) |
| W1-5 | Shell, home, feed, series, player, locked sheet, registration and sign-in, the journey test | Search, browse, library, profile, settings, legal pages, age gate, consent |
| W2-3 | Products, prices, checkout, Freedom Pay, coin purchase, refund, disputes | Plans, renewal, failed payments, change of plan, cancellation (`modules/billing/subscriptions/**`) |
| W4-2 | Projects and the stage engine (`modules/studio-core/**`), tested with a fake stage | Story: bible, scripts, scenes and their screens |

**Shortest way to the closed test** (MVP_SCOPE: free episodes, no payments): wave 1, then W3-2 without the money block and without exports, W3-3, the event list and the health page of W3-4, W3-5, W3-6, W5-5, the signed build and the app links of W5-4, and the security half of W5-6. A closed test without W3-2 answers no question, because nobody sees who came back. These packages need wave 2 only for coins, prices and refunds; in this order those parts wait. Gate lines 1, 2, 8, 9 (viewers, without income), 13, 14 and 16 can then close, except for what the founder must bring: a mail account, hosting and the approval of the series.

**If time runs out, cut in this order:** W5-2 except links and package download, the AI screens of W4-6, W3-4 except the event list, PDF export in W3-2, film posters in more than two languages. Never cut a test of section 5.

## 4. Packages

Signatures without the word `new` are copied from ARCHITECTURE.md. A `…View` type that is defined nowhere is defined by the package in its types file. Route names are those of `packages/contracts/src/routes/<domain>.routes.ts`.

### Wave 1: Viewer journey

<a id="w1-1"></a>

#### W1-1 Media: from upload to a protected HLS stream

A file uploaded in parts is scanned, checked, encoded to one video ladder with separate audio and subtitle renditions, and served only through a signed path token. Local disk and R2 share one code path. Every asset gets a rights record at upload.

- **Priority, area:** P1, backend
- **Owns:** `apps/backend/src/modules/media/**`, `apps/backend/src/modules/rights/**`
- **Depends on:** wave 0 only
- **Read:** ARCHITECTURE 5, 10.1, 17, 20.4; BR-1010, BR-1014, BR-1015
- **Jobs:** `media.scan`, `media.render`, `media.purge`, `media.sweep`

**Exported services**

```ts
// MediaAssetsService, RenderService, TracksService, StreamService, QcService, RightsService: ARCHITECTURE 5, unchanged
MediaAssetsService.createUpload(actor: UserActor, req: CreateUploadRequest): Promise<UploadSession>;
MediaAssetsService.completeUpload(actor: UserActor, uploadId: string, parts: CompleteUploadRequest): Promise<void>;
MediaAssetsService.requireReady(assetId: string): Promise<MediaAssetView>;
MediaAssetsService.signedReadUrl(assetId: string, ttlSeconds: number): Promise<string>;
StreamService.source(video: VideoAssetView, claims: PlaybackClaims): Promise<{ manifestUrl: string; subtitles: SubtitleSource[] }>;
QcService.publicationBlockers(tx: Tx, episodeId: string): Promise<PublicationBlocker[]>;
RightsService.coverage(subject: RightsSubject, at: Date): Promise<{ ok: boolean; territories: string[] | 'WORLDWIDE'; problems: string[] }>;
// new: media (layer 2) may not import rights (layer 3), so media declares the port and rights fills it
export interface AssetRightsPort {
  record(tx: Tx, assetId: string, rights: MediaRightsInput, byUserId: string): Promise<MediaRightsRecord>;
  ofAsset(assetId: string): Promise<MediaRightsRecord | null>;
}
```

**Routes (17)**

- `media` (17): createUpload, listUploads, getUpload, createUploadPartUrls, uploadPart, completeUpload, abortUpload, listAssets, getAsset, createAssetAccessUrl, getEpisodeMedia, setEpisodeSource, setEpisodeFile, addEpisodeAudioTrack, addEpisodeSubtitleTrack, repackageVideo, setAssetRights

**Decisions**

- `PlaybackClaims` is declared in `modules/media/gate/` and signed by `playback`. The gate function imports no framework, because the production Worker uses the same file.
- Cloudflare Stream is not built (TECHNICAL_ROADMAP chose R2). Its driver answers `AWAITING_CONFIGURATION`.
- `publicationBlockers` adds `TEST_MEDIA` when an asset has `is_test` and `NODE_ENV` is production. This is what keeps demo content out of production.

**Acceptance**

1. A 20 s file of 1080x1920 goes up in parts over HTTP and ends `READY` with heights 360, 540, 720 and 1080. `ffprobe` opens the master playlist through the gate, every segment starts with a keyframe, and the result measures -16 LUFS ±1.
2. A ZIP renamed to `.mp4`, an SVG, a truncated MP4 and a 16:9 video are refused, each with its own reason. A file marked infected can never become `READY`.
3. Gate: an expired token, a token of another episode, a height above `h`, a changed signature and `..%2f` in the path are refused, and the gate makes no database call (asserted).
4. The same render asked for twice runs once. Killing the worker in the middle restarts the same row, and no half-written package is ever visible.
5. A second audio language adds one audio playlist. The checksums of the video segments do not change.
6. User A gets 404 for an asset of a project or account that is not his. No log line contains a playback token.

**Tests:** `modules/media/**/*.spec.ts` with real FFmpeg. Generated test clips exist only inside the tests.

<a id="w1-2"></a>

#### W1-2 Catalog, publication and the gates an uploaded episode needs

Staff create series and films with texts, genres, collections and home rails, and take an uploaded episode through quality check, rights checklist and final approval to published or scheduled. Nothing can be published around the gates.

- **Priority, area:** P1, backend
- **Owns:** `apps/backend/src/modules/catalog/**`, `apps/backend/src/modules/studio-core/**`, `apps/backend/src/modules/studio/**`
- **Depends on:** W1-1
- **Read:** ARCHITECTURE 3.3, 5, 13.3; BR-113, BR-1000 to BR-1016; TV-32
- **Jobs:** `catalog.publish-due`

**Exported services**

```ts
// CatalogService, GatesService: ARCHITECTURE 5, unchanged. Gates G5, G6 and G8 now, the others in wave 4
CatalogService.episodeFacts(episodeIds: readonly string[]): Promise<Map<string, EpisodeAccessFacts>>;
CatalogService.episodeFactsInTx(tx: Tx, episodeId: string): Promise<EpisodeAccessFacts | null>;
CatalogService.setAccessFields(tx: Tx, change: AccessFieldChange): Promise<void>;
CatalogService.transitionEpisode(tx: Tx, episodeId: string, to: EpisodeStatus, opts: { publishAt?: Date; reason?: string }): Promise<void>;
CatalogService.setCounters(tx: Tx, seriesId: string, counters: SeriesCounters): Promise<void>;
GatesService.decide(tx: Tx, cmd: { gate: ProductionGate; artifact: ArtifactRef; decision: GateDecision; comment: string | null; actor: UserActor }): Promise<void>;
GatesService.recordSystem(tx: Tx, cmd: { gate: 'G5_AUTOMATED_QC'; artifact: ArtifactRef; passed: boolean; evidenceId: string }): Promise<void>;
GatesService.isApproved(tx: Tx | null, gate: ProductionGate, artifact: ArtifactRef): Promise<boolean>;
// new: the read side for discovery, which owns no catalog table. *View types in catalog.types.ts
export class CatalogReadService {
  seriesBySlug(slug: string): Promise<SeriesView | null>;
  seriesByIds(ids: readonly string[], locale: string): Promise<Map<string, SeriesView>>;
  publishedSeries(q: { genreSlug?: string; collectionSlug?: string; languageCode?: string; contentType?: ContentType; sort: 'NEW' | 'TITLE'; cursor: string | null; limit: number; locale: string }): Promise<{ items: SeriesView[]; nextCursor: string | null }>;
  searchTitles(q: { text: string; locale: string; cursor: string | null; limit: number }): Promise<{ items: SeriesView[]; nextCursor: string | null }>;
  episodesOf(seriesId: string, range: { from: number; to: number }, locale: string): Promise<EpisodeView[]>;
  genres(locale: string): Promise<GenreView[]>;
  collections(locale: string): Promise<CollectionView[]>;
  homeRails(locale: string): Promise<HomeRailView[]>;
}
```

**Routes (39)**

- `admin` (36): listSeries, createSeries, getSeries, updateSeries, putSeriesTranslation, publishSeries, unpublishSeries, deleteSeries, listEpisodes, createEpisode, getEpisode, updateEpisode, putEpisodeTranslation, submitEpisode, unpublishEpisode, deleteEpisode, listPublishingQueue, getPublicationReview, verifyRightsChecklist, publishEpisode, scheduleEpisode, unscheduleEpisode, requestEpisodeChanges, listGenres, createGenre, updateGenre, deleteGenre, reorderGenres, listCollections, createCollection, getCollection, updateCollection, setCollectionSeries, deleteCollection, getHomeRails, setHomeRails
- `studio` (3): getRightsChecklist, setRightsChecklist, submitRightsChecklist

**Decisions**

- `transitionEpisode` refuses unless the checks `gates` and `production` are registered (ARCHITECTURE 3.3), and the studio comes only in wave 4. So this package registers both: `gates` in `modules/studio-core`, and `production` in `modules/studio/publication`. The second passes an episode **without** a production project and blocks one with a project until wave 4 replaces it.
- Publishing is the decision of a person. With one owner, `studio.allow_self_approval` decides whether the uploader may also approve; the record is then flagged.

**Acceptance**

1. TV-32: an episode with every gate except G6 answers `409 GATE_NOT_PASSED {G6}` and stays unpublished.
2. Upload, G5 from the QC report, G6 submitted and verified, G8, publish: the episode is visible. Replacing its master afterwards voids G5 and G8.
3. A scheduled episode goes live at `publish_at`. One that lost an approval ends in `SCHEDULE_FAILED`.
4. A film has exactly one episode; the database and the API refuse a second one.
5. `updateSeries` and `updateEpisode` refuse access fields. Of two editors with the same version, the second gets `VERSION_CONFLICT`.
6. `searchTitles` finds a Cyrillic title and a title with one typing error.

**Tests:** `modules/catalog/**/*.spec.ts`, `modules/studio-core/**/*.spec.ts`: TV-32, schedule, film rules, gate hash, permission of each route.

<a id="w1-3"></a>

#### W1-3 Access decision, playback and progress

One resolver answers for every title, person and country whether it plays, why, and which offers open it. A playback token exists only after ALLOW. Progress, history and stream limits follow the person across devices.

- **Priority, area:** P1, backend
- **Owns:** `apps/backend/src/modules/access/**`, `apps/backend/src/modules/playback/**`
- **Depends on:** W1-1, W1-2
- **Read:** ARCHITECTURE 8, 10; BR-100 to BR-113, BR-200 to BR-206, BR-750 to BR-765, BR-1421
- **Jobs:** `access.expire-entitlements`

**Exported services**

```ts
// AccessService, AccessConfigService, UnlocksService, EntitlementsService: ARCHITECTURE 8. PlaybackService, ProgressService: ARCHITECTURE 10
AccessService.resolve(viewer: ViewerContext, episodeId: string, opts?: { tx?: Tx }): Promise<ResolvedAccess>;
AccessService.resolveMany(viewer: ViewerContext, episodeIds: readonly string[]): Promise<Map<string, AccessDecision>>;
AccessService.toError(d: AccessDecision): AppError;
AccessConfigService.change(tx: Tx, change: AccessFieldChange, reason: OverrideReason): Promise<{ grandfatheredUsers: number; grandfatheredGuests: number }>;
UnlocksService.create(tx: Tx, u: NewUnlock): Promise<{ unlockId: string } | null>;
UnlocksService.revoke(tx: Tx, unlockId: string, cmd: { approvalId: string; reason: AdminReasonCode; caseRef: string }): Promise<void>;
EntitlementsService.apply(tx: Tx, e: EntitlementTransition): Promise<{ entitlementId: string; state: EntitlementState }>;
EntitlementsService.effective(userId: string, at: Date, tx?: Tx): Promise<EffectivePlan>;
PlaybackService.grant(viewer: ViewerContext, episodeId: string, req: PlaybackTokenRequest): Promise<PlaybackGrant>;
ProgressService.report(actor: GuestActor | UserActor, batch: ProgressBatchRequest): Promise<ProgressBatchResult>;
// new: the read side for discovery
ProgressService.continueCandidates(actor: GuestActor | UserActor, limit: number): Promise<{ seriesId: string; nextEpisodeId: string; positionMs: number; lastWatchedAt: Date }[]>;
```

**Routes (16)**

- `playback` (14): createEpisodeDownload, getEpisodeAccess, createPlaybackToken, createPreviewToken, reportProgress, sendHeartbeat, endPlaybackSession, listStreams, stopOtherStreams, listHistory, deleteHistoryItem, clearHistory, listContinueWatching, deleteContinueWatching
- `admin` (2): updateSeriesAccess, updateEpisodeAccess

**Decisions**

- All 17 steps of the decision table are built now, also those that read plans, coin unlocks and ad unlocks. Their rows do not exist until wave 2.
- The resolver lists an offer only when the module that can fulfil it is registered. In wave 1 a locked episode therefore has no offers, and the clients say so.
- `unlockEpisode` and the auto-unlock belong to W2-1.

**Acceptance**

1. One table-driven test per row of the decision table, and TV-01, TV-02, TV-03, TV-20, TV-21, TV-22, TV-47. Of TV-18 and TV-19 only the decision for the entitlement states GRACE, ON_HOLD and EXPIRED: the messages of the stores belong to U-01.
2. **Test 13.** A guessed media path, the token of a free episode used on a locked one, an expired token, the token of another person and the token route for a locked episode all refuse. No response leaks a media address.
3. A device beyond `max_streams` gets `STREAM_LIMIT`. `stopOtherStreams` frees the place within one heartbeat.
4. Watching on device A to 0:42 and opening device B continues at 0:42. A repeated batch changes nothing. A position past the end is refused.
5. A feed page of 20 episodes needs one statement for all grants (asserted by a query counter). The p95 of 200 local token requests is measured and reported (target 100 ms).
6. Deleting an account erases progress and history through `UserDataContributors`. A guest merge moves them once.

**Tests:** `modules/access/**/*.spec.ts`, `modules/playback/**/*.spec.ts`; title `[B6-13]`.

<a id="w1-4"></a>

#### W1-4 Discovery, search, favourites and the content importer

Feed, home, series pages, genres, search and favourites answer with the lock state of the person who asks. One importer puts a folder of finished episodes on the platform through the real upload path. A demo catalogue of photoreal material, marked is_test, makes every later screen visible.

- **Priority, area:** P1, backend
- **Owns:** `apps/backend/src/modules/discovery/**`, `apps/backend/src/modules/engagement/**`, `apps/backend/src/cli/content/**`
- **Depends on:** W1-1, W1-2, W1-3
- **Read:** BR-800 to BR-806, BR-900 to BR-913; TV-25
- **Jobs:** `discovery.counters`

**Exported services**

```ts
// new
export class EngagementService {
  followedSeriesIds(userId: string): Promise<string[]>;
  countsOf(seriesIds: readonly string[]): Promise<Map<string, { likes: number; favorites: number; follows: number }>>;
}
// Importer, started by a person:
//   node apps/backend/dist/cli/content/import.js <folder> --as <staff e-mail> [--demo]
export interface ImportManifest {                  // <folder>/manifest.json, checked with zod
  series: { slug: string; contentType: 'SERIES' | 'FILM'; originalLanguage: string; freeEpisodeCount: number; rating: ContentRating;
            isAiGenerated: boolean; translations: Record<string, { title: string; synopsis: string }>; genres: string[]; poster: string; cover: string };
  episodes: { number: number; video: string; translations: Record<string, { title: string }>;
              audio: { language: string; file: string; isAiVoice: boolean }[]; subtitles: { language: string; file: string }[] }[];
  rights: Record<string, MediaRightsInput>;        // one entry per file, no default
}
```

**Routes (30)**

- `catalog` (22): getAppConfig, getLanding, getHome, getFeed, sendFeedFeedback, deleteFeedFeedback, listHiddenSeries, listTrending, listSeries, listGenres, getGenre, listCollections, getCollection, listLanguages, getLanguage, search, suggestSearch, getSeries, getSeriesViewerState, listEpisodes, listRelatedSeries, getEpisodePage
- `engagement` (8): likeEpisode, unlikeEpisode, listFavorites, addFavorite, removeFavorite, listFollows, followSeries, unfollowSeries

**Decisions**

- **Real content stops before G8.** Without `--demo` the importer leaves episodes `READY_FOR_REVIEW`, and the owner approves them. Only `--demo` approves by itself, as a test account and with `is_test` media, and it refuses to run in production.
- Demo catalogue: `node apps/backend/dist/cli/content/demo.js <kit folder>` builds it from the licensed kit (`C:/project/vyora-lab/kit-cinematic`). One series of 12 short episodes with 10 free, so 11 and 12 are locked. One series of 5 with `freeEpisodeCount` 3, the shape of the launch series. One film. Photoreal stills with slow camera movement and the music of the kit, subtitles in Russian and English, "Demo" in every title. No drawn or flat pictures (founder feedback 2026-12-16).
- The founder does not accept moved stills as a demo of the product. They only fill the catalogue for development. As soon as finished footage of «РАНГ: ПЕПЕЛ» or another real clip exists, the demo catalogue uses it first.
- `seriesStats` is empty for a new title. Then the formula of BR-903 works with its other signals, and the order is stable.
- The launch series «РАНГ: ПЕПЕЛ» comes through the same importer when its footage is finished (docs/series/rang-pepel).

**Acceptance**

1. `demo.js` fills an empty database. A second run changes nothing. With `NODE_ENV=production` it refuses. SQL shows `is_test = true` on every demo asset.
2. Of two titles with the same age and the same number of starts, the one that more people watch to the end stands above the other (with rows written by `analytics.rollup`). TV-25 gives exactly the stated order. The same snapshot gives the same feed twice. The second page repeats nothing.
3. A guest, a 13-year-old, a person in a blocked country and one with a plan each get the right cards and lock states from `getFeed`, `getSeries` and `listEpisodes`.
4. Search finds by Russian and by English title. An empty result returns suggestions, not an error.
5. When ranking throws, the feed answers with the popularity list (NFR-AVAIL-03).
6. Favourites, likes and follows are idempotent, merge from guest to account, and appear in the data export.

**Tests:** `modules/discovery/**/*.spec.ts`, `modules/engagement/**/*.spec.ts`, importer test with a generated clip.

<a id="w1-5"></a>

#### W1-5 Web viewer: from the first visit to the last second

A stranger opens the site on a phone or a computer, finds a series, watches it in the language he wants, signs up, and continues on another device. Every screen of this journey is real, in Russian and English.

- **Priority, area:** P1, web. Wiring owner of the wave
- **Owns:** `apps/web/**`
- **Depends on:** W1-1, W1-2, W1-3, W1-4
- **Read:** SCREENS and NAVIGATION for the screens below; USER_FLOWS F01 to F09
- **Screens:** V02, V03, V04, V05, V06, V07, V08, V09, V10, V11 (explains the lock), V18, V19, V20, V21, V23, V24 (playback, privacy, delete account), V25, V26, V27, V29 (exists since wave 0); merge prompt, age gate, consent, legal document, legal acceptance, suspended, region not served

**Decisions**

- Order inside the package: series page and player, home and feed, registration and login, search and browse, library, settings.
- `/` sends to `/discover` until W5-3 builds the landing page.
- The rating mark stands in the corner of the player frame, at least 5 % of the screen (B-08 of KG_LEGAL_READINESS). The AI label comes from `aiDisclosure`.
- Nothing may promise what is unbound: no Rewards tab, no bell, no "we will notify you" at Follow, no "Why am I seeing this", no referral.
- One ad opens one title, and the sheet says "14 of 15 left today" (SCREENS V11, BR-214, BR-216).

**Acceptance**

1. `npx playwright test apps/web/e2e/viewer.spec.ts` in real Chrome, phone and desktop: home, series, episode 1 to the last second, next episode, register with the code from the dev mailbox, merge, sign in in a second browser, continue at the same second.
2. Episode 11 shows the locked sheet with the real reason. Opening its address directly shows the same sheet and sends no media request.
3. Switching subtitles or audio keeps the position. A token that ends during play is renewed without a pause.
4. Every screen exists in loading, empty, error, offline and denied state (SCREENS 0.2). Screenshots in Russian and English, and in Arabic for direction.
5. `next build` passes. With the keyboard only: register, find, play, change subtitles. Contrast AA.
6. Refusing analytics consent sends no optional event; watching still works.

**Tests:** vitest beside the features; `apps/web/e2e/viewer.spec.ts`.

<a id="w1-6"></a>

#### W1-6 Android viewer: the same journey in the app

The journey of W1-5 in the Flutter app: feed, series, player, search, library, sign-up and settings, with at most three players alive and progress that survives the loss of the network.

- **Priority, area:** P1, mobile
- **Owns:** `apps/mobile/**`
- **Depends on:** W1-1, W1-2, W1-3, W1-4
- **Read:** SCREENS and NAVIGATION for the screens below; USER_FLOWS F01 to F09
- **Screens:** V02 to V10, V11 (explains the lock), V18 to V21, V23, V24 (playback, privacy, delete account), V25 to V27; merge, legal, age gate, suspended, update required

**Decisions**

- Same rules as W1-5 for the rating mark, the AI label and unbound functions.
- iOS is compiled only in CI. The report says so and claims nothing more.

**Acceptance**

1. `dart format --output=none --set-exit-if-changed lib test`, `flutter analyze` and `flutter test` pass. A debug APK is built, or the report quotes why not.
2. Widget tests on a fake API walk home, series, play, next, register, merge, continue.
3. Offline: 20 progress events wait in the queue and arrive once and in order after reconnecting.
4. Scrolling 30 feed items never holds more than three controllers (test). Data Saver preloads nothing.
5. A locked episode never asks for a token. Screenshots through Flutter web at phone width in Russian, English and Arabic.

**Tests:** `apps/mobile/test/**`.

### Wave 2: Money

<a id="w2-1"></a>

#### W2-1 Wallet, ledger and coin unlock

Coins arrive, are spent and are taken back only through one locked, append-only ledger. An episode opened with coins is debited once, whatever arrives at the same moment.

- **Priority, area:** P2, backend
- **Owns:** `apps/backend/src/modules/wallet/**`, `apps/backend/src/modules/playback/**`
- **Depends on:** W1-2, W1-3
- **Read:** ARCHITECTURE 9.1 to 9.3; BR-205, BR-210, BR-215, BR-300 to BR-359, BR-700 to BR-712
- **Jobs:** `wallet.expire-lots`, `wallet.reconcile`, `wallet.reconcile-full`, `wallet.removal-refund`

**Exported services**

```ts
// WalletService: ARCHITECTURE 9.1, unchanged
balance(userId: string): Promise<Wallet>;
ledger(userId: string, query: LedgerQuery): Promise<LedgerPage>;
unlockEpisode(cmd: UnlockCommand): Promise<CoinUnlockResult>;
credit(tx: Tx, cmd: CreditCommand): Promise<OperationResult>;
clawback(tx: Tx, cmd: ClawbackCommand): Promise<OperationResult & { recovered: number; debtCreated: number }>;
reverseClawback(tx: Tx, cmd: { clawbackOperationId: string; idempotencyKey: string }): Promise<OperationResult>;
reverseEntry(tx: Tx, cmd: { entryId: string; approvalId: string; reason: OverrideReason; actor: UserActor }): Promise<OperationResult>;
refundRemovedEpisode(episodeId: string, afterUnlockId: string | null, limit: number): Promise<{ done: boolean; last: string | null }>;
expireLots(limit: number): Promise<number>;
forfeit(tx: Tx, userId: string): Promise<void>;
freeze(tx: Tx, userId: string, reason: string): Promise<void>;
unfreeze(tx: Tx, userId: string, reason: OverrideReason): Promise<void>;
```

**Routes (5)**

- `wallet` (5): getWallet, listLedger, unlockEpisode, listUnlockedSeries, listUnlockedEpisodes

**Decisions**

- In `modules/playback` this package adds only `unlockEpisode`, whose response carries a playback grant, and the auto-unlock in `ProgressService.report`.
- Write order: the operation row first, with its final response. Anything else fails with `23503` (ARCHITECTURE 9.2).

**Acceptance**

1. **Test 16.** 200 coins, price 60: one debit across the right lots (TV-04), the episode plays, the ledger shows before and after.
2. **Test 17.** `INSUFFICIENT_COINS` with the shortfall; nothing is written.
3. **Test 18.** TV-06 and TV-07 with 10 real connections, TV-08 for a repeated and a reused key, and 50 users unlocking in parallel. Afterwards the sum of the ledger equals the balance for every wallet.
4. TV-05, TV-14 to TV-17, TV-33.
5. A changed price gives `PRICE_CHANGED`, not a debit. Auto-unlock stops at its daily maximum and stays silent.
6. A balance changed by hand in SQL is refused by the database.

**Tests:** `modules/wallet/**/*.spec.ts`; titles `[B6-16]`, `[B6-17]`, `[B6-18]`.

<a id="w2-2"></a>

#### W2-2 Rewarded ads: one verified ad, one unlock, fifteen a day

A verified rewarded ad opens one episode or film, and the sixteenth of the day is impossible for any number of devices, requests or replays. The owner sets limit, duration, countries and rules. AdMob is the first network.

- **Priority, area:** P2, backend
- **Owns:** `apps/backend/src/modules/ads/**`, `apps/backend/src/modules/security/**`
- **Depends on:** W1-3, W2-1
- **Read:** ARCHITECTURE 9.4, 11.3; BR-214 to BR-219, BR-254, BR-500 to BR-546; research/ads-providers-2026-12.md
- **Jobs:** `ads.verify`, `ads.expire-attempts`, `ads.revenue-import`, `ads.counter-check`

**Exported services**

```ts
// RewardedUnlocksService, RewardPoliciesService: ARCHITECTURE 9.4. RiskService: ARCHITECTURE 5
start(user: UserActor, cmd: StartRewardedUnlock): Promise<AdSessionCreated>;
report(user: UserActor, adSessionId: string, event: AdSessionReportRequest): Promise<AdSession>;
complete(proof: VerifiedAdEvent): Promise<{ outcome: 'UNLOCKED' | 'ALREADY_DONE' | 'ALREADY_UNLOCKED' | 'LIMIT_REACHED' | 'WEEKLY_LIMIT_REACHED' | 'TITLE_LIMIT_REACHED' | 'COOLDOWN' | 'OFFER_ENDED' | 'REJECTED' }>;
quota(userId: string, at: Date, tx?: Tx): Promise<AccessRewardQuota>;
reverse(tx: Tx, unlockId: string, cmd: { approvalId: string; reason: OverrideReason; actor: UserActor }): Promise<void>;   // executor of UNLOCK_REVOKE
RewardPoliciesService.resolve(countryCode: string | null, platform: ClientPlatform, at: Date): Promise<RewardPolicyView>;
RewardPoliciesService.publish(tx: Tx, next: NewRewardPolicy, reason: OverrideReason): Promise<RewardPolicyView>;
RiskService.score(input: { userId: string; deviceId: string | null; signal: RiskSignal }): Promise<{ score: number; blocked: boolean }>;
RiskService.raise(tx: Tx, flag: { userId?: string; deviceId?: string; kind: RiskFlagKind; score?: number; signals: Prisma.InputJsonObject }): Promise<void>;
```

**Routes (15)**

- `wallet` (5): getAdConfig, getAdEligibility, createAdSession, getAdSession, reportAdSession
- `admin` (8): listRewardPolicies, setRewardPolicy, retireRewardPolicy, getAdConfig, updateAdProvider, createAdPlacement, updateAdPlacement, updateAdRules
- `finance` (2): listRewardedUnlocks, reverseRewardedUnlock

**Decisions**

- Tests sign callbacks with a test key pair in the exact format of the network, so the real verification code runs. There is no switch that skips the signature.
- Coin ads stay off (`ads.coin_rewards.enabled = false`), so `ads` does not import `rewards` in the MVP. A request with the coin purpose gets `FEATURE_DISABLED`.
- No network with a proven callback exists for the web. The resolver lists no ad offer there (TV-44), and the web client says nothing about ads.
- Development stands only (2026-12-20): the TEST ad network `TEST_WEB` (`ads/test-ad-network.ts`) lets a stand without an ad account walk the whole rewarded unlock. The web shows a full-screen ad labelled TEST for 12 s; on EARNED the server, which saw it SHOWN at least 10 s before, hands its own proof to `complete`, the path of a signed callback, so ledger, quota, audit and limits run as usual. Its unit is a test unit, so every row is `is_test`; on the stand only those TEST unlocks open content for any viewer (exception to BR-801, never in production). It needs `ADS_TEST_NETWORK=1` outside production; production refuses the variable at the start, `isConfigured`/`forUnlock` leave the network out, the grants count no test unlock, and the proof is refused.
- Kyrgyz law: no ads on days of mourning (B-16). The setting `ads.days_without_ads` lists the days (BR-513).
- A network without a server proof opens nothing (BR-521). `updateAdProvider` takes `clientAttestedAllowed` only from a person with the role `owner`, writes person and time, and A20 shows the level and the warning of BR-521. The database checks the same.
- The limits are those of the reward country of the account, the offer is that of the country of the request (BR-217).
- `reverseRewardedUnlock` always goes through `ApprovalsService.requestOrDecide`. The owner decides at once and the record is flagged.
- A20 names the first reason why an offer is hidden in a country: rule off, day without ads, no network, network not approved, emergency stop.

**Acceptance**

1. TV-35 to TV-46, TV-55, TV-59 and TV-60 through the service and over HTTP.
2. **Tests 1 to 12, 14 and 15**, one test each with its number in the title. Test 6: 40 connections, exactly 15 unlocked. Test 7: the same event 40 times, one slot. Test 8: wrong key, changed parameter and missing signature leave no webhook row and one security event each. Tests 11 and 12: the counter belongs to the account.
3. A rewarded unlock and a coin unlock of one episode at the same moment: one wins, and the person loses neither coins nor a slot for nothing.
4. `node apps/backend/prisma/sql/reward-limit.proof.mjs` still gives 15.
5. Everybody except the owner gets 403 for every change of a reward policy. The owner needs a fresh confirmation, and the audit row holds before and after.
6. Without credentials a network reports `AWAITING_CONFIGURATION` and no offer appears. Production refuses a test ad unit.
7. TV-64: the report of the browser alone opens nothing. After the owner allowed the network it opens one episode, uses a slot, keeps the state CLIENT_ATTESTED and is a separate number in every report. Switching it off stops the next one.

**Tests:** `modules/ads/**/*.spec.ts`; titles `[B6-01]` to `[B6-12]`, `[B6-14]`, `[B6-15]`.

<a id="w2-3"></a>

#### W2-3 Billing: coin packs, plans, Freedom Pay, renewals, refunds

Coins and plans are bought on a page of the bank, and only an answer of the bank itself, compared with our order, counts as paid. Renewal, cancellation and refund change access and coins exactly once. The code is complete and waits for a merchant contract.

- **Priority, area:** P2, backend
- **Owns:** `apps/backend/src/modules/billing/**`
- **Depends on:** W1-3, W2-1, W2-2
- **Read:** ARCHITECTURE 11; BR-400 to BR-417, BR-600 to BR-626, BR-700 to BR-726; research/payments-kyrgyzstan-2026-12.md 4.1
- **Jobs:** `billing.sync`, `billing.checkout-poll`, `billing.checkout-due`, `billing.renew-due`, `billing.renew`, `billing.refund`, `billing.receipt`, `billing.reconcile`

**Exported services**

```ts
// BillingService, PaymentProvidersService, PaymentAdapter, HostedCheckoutAdapter: ARCHITECTURE 11.1
BillingService.applyPurchase(truth: PurchaseTruth, boundUserId: string): Promise<{ paymentId: string; credited: number; duplicate: boolean }>;
BillingService.applySubscription(truth: SubscriptionTruth, boundUserId: string): Promise<{ subscriptionId: string; state: EntitlementState }>;
BillingService.applyRefund(truth: RefundTruth): Promise<{ refundId: string; duplicate: boolean }>;
BillingService.previewPlanChange(user: UserActor, planId: string): Promise<SubscriptionPlanChangePreview>;
BillingService.applyDispute(tx: Tx, cmd: { paymentId: string; state: 'OPENED' | 'WON' | 'LOST'; amount: Money; reference: string; actor: { type: ActorType; id: string | null } }): Promise<{ refundId: string }>;
PaymentProvidersService.optionsFor(ctx: { countryCode: string | null; platform: ClientPlatform; productType: ProductType; currency: string }): Promise<PaymentOption[]>;
// FreedomPayAdapter implements HostedCheckoutAdapter, adapterKey 'freedompay', store 'GATEWAY'
// new: electronic receipt for every payment by the public (B-11), kept in `fiscal_receipts`. A port until a cash register service is chosen
export interface FiscalReceiptPort {
  status(): Promise<IntegrationStatus>;
  issue(cmd: { paymentId: string; amount: Money; title: string; buyerEmail: string | null; kind: 'SALE' | 'REFUND' }): Promise<{ receiptNumber: string; url: string | null }>;
}
```

**Routes (38)**

- `monetization` (14): submitApplePurchase, submitGooglePurchase, listCoinPacks, listPlans, createCoinCheckout, getCheckout, listPayments, getPayment, getEntitlements, createSubscriptionCheckout, previewPlanChange, changePlan, cancelSubscription, resumeSubscription
- `admin` (12): setProductStoreSkus, listProducts, createProduct, updateProduct, createProductPrice, endProductPrice, listPlans, createPlan, updatePlan, listPaymentProviders, updatePaymentProvider, setPaymentRoutes
- `finance` (12): listSubscriptions, getSubscription, listPayments, getPayment, verifyPayment, getRefundPreview, refundPayment, listRefunds, getRefund, listDisputes, recordDispute, closeDispute

**Decisions**

- Only Freedom Pay is built. Stripe, Apple and Google are backlog (U-01), because no company of ours can open those accounts today. Their webhook routes answer `INTEGRATION_AWAITING_CONFIGURATION`.
- The signature of Freedom Pay is MD5 and proves little. The status request and the comparison of amount, currency and reference decide.
- Prices in som are rows of `price_points`, not code. A product without a price in the currency of the buyer is not offered.
- Freedom Pay (`adapterKey` `freedompay`), Finik and KICB are seeded with switched-off routes for Kyrgyzstan. The callback of Freedom Pay is signed with MD5 only: it starts the status request and proves nothing else (BR-416).
- Leaving with money back (BR-627, BR-727) is one function per sum and two country lists that are empty. No screen mentions it while they are.
- A refund above `admin.four_eyes.refund_threshold_usd`, or one that brings the sums of BR-853 above their limits, becomes an approval. The executor writes our side; the job `billing.refund` calls the bank (BR-726).
- A renewal asks for `renewal_amount_minor`, the price the buyer accepted. A new price list changes nothing for him (BR-626).
- An upgrade counts the rest of the old period by value, a downgrade waits for the period end, and a second renewing web plan is refused (BR-611, BR-613). `acceptDoubleBilling` exists only for a plan that an app store renews.
- No free trials on the web. Plans with hand-picked titles do not exist in the MVP (ARCHITECTURE 25).
- Banks here report a dispute by letter or in the settlement file, so finance records it by hand.
- Mail templates of this package: receipt, failed renewal with the date of the next try, end of the plan, refund done.

**Acceptance**

1. **Test 19.** Checkout, signed form callback, status request, coins credited, `payment.completed`. The fake gateway lives in test code and speaks the real formats: form fields in, signed XML out.
2. **Test 20.** The same callback 20 times, and callback, return of the buyer and poll at the same moment: one payment, one credit.
3. **Test 21.** Full refund, refund after spending (debt), refund repeated, and TV-58: the bank does not answer, and no second refund is sent. **Test 22.** Renewal, decline, GRACE, retry, ON_HOLD, paying again in both states, and a timeout that is never charged twice. **Test 23.** A cancelled plan plays until the end of the period, then locks.
4. TV-48: the callback says 350.00, the status request says 3.50. No credit, an alert, the session stays open. TV-53: a payment seen first as authorized and then twice as completed is credited once.
5. TV-51 and TV-52: upgrade by value, and a price change before the renewal. A change of plan whose quote is out of date is refused.
6. TV-54 and a dispute recorded by hand: the coins are taken once, web purchases are closed, and a dispute we win gives back what was taken.
7. A repeated checkout request gives the same order. With a crash between our row and the bank, the bank still sees one merchant reference.
8. The order with the waiver of the withdrawal right: payment and receipt carry its version and time.
9. A callback for an order of another person, currency or provider credits nobody. A payment in the test mode of the gateway gives TEST coins to a test account, nothing to anybody else, and leaves the revenue at 0.
10. TV-63: two refunds at the same moment, one of them reported by the store, never exceed the payment. A dispute after the coins were spent leaves a debt of exactly the missing coins.
11. Every change of a price, plan or provider refuses everybody except the owner. Without a contract `listCoinPacks` shows packs without a payment option. Production refuses a provider in state SANDBOX.

**Tests:** `modules/billing/**/*.spec.ts`; titles `[B6-19]` to `[B6-23]`.

<a id="w2-4"></a>

#### W2-4 Web: locked episode, wallet, shop and plans

A locked episode on the web offers exactly what the server allows: coins or a plan. The viewer sees price, balance, history and receipts, pays on the page of the bank and lands back on his episode.

- **Priority, area:** P2, web. Wiring owner of the wave
- **Owns:** `apps/web/src/app/[locale]/**`, `apps/web/src/features/{access,wallet,store,premium,feed,player,series,account}/**`, `apps/web/src/components/**`, `apps/web/src/config/**`, `apps/web/src/i18n/*.{ts,tsx}`, `apps/web/src/i18n/messages/index.ts`, `apps/web/src/i18n/messages/ar/**`, `apps/web/src/i18n/messages/{en,ru}/{access,account,auth,common,errors,nav,player,staff,store,viewer}.json`, `apps/web/e2e/monetization.spec.ts`
- **Depends on:** W1-5, W2-1, W2-2, W2-3
- **Read:** SCREENS and NAVIGATION for the screens below; USER_FLOWS F01 to F09
- **Screens:** V11, V12 with history, V16, V17, V19 (Unlocked), payments and receipts, checkout return

**Decisions**

- The return page asks `getCheckout` until the state is final. The return itself proves nothing.
- Renewal terms, price per period and the way to cancel stand beside the button, with the price in som. Cancelling takes at most two steps.
- When the resolver lists no offer, the sheet says that this episode cannot be opened yet. It never shows a dead button.

**Acceptance**

1. `npx playwright test apps/web/e2e/monetization.spec.ts`: a test account with TEST coins opens episode 11 and plays. With too few coins it sees the shortfall and the shop. After a reload the balance is the same.
2. Double click and two tabs on Unlock: one debit, both play.
3. The price changes while the sheet is open: the new price is shown and nothing is taken.
4. With no payment provider the shop says that payments open later and offers no way to pay.
5. Every screen has the states of SCREENS. Amounts are formatted by locale and currency.

**Tests:** vitest beside the features; `apps/web/e2e/monetization.spec.ts`.

<a id="w2-5"></a>

#### W2-5 Owner control: prices, limits, plans, providers, switches

The owner changes the daily ad limit, unlock duration, coin packs, plans, payment routes, ad rules and switches in the panel, with a fresh confirmation and a record of before and after. Nobody else can.

- **Priority, area:** P2, web
- **Owns:** `apps/backend/src/modules/admin/**`, `apps/web/src/app/(staff)/admin/**`, `apps/web/src/features/{economy,settings,integrations,audit}/**`, `apps/web/src/i18n/messages/{en,ru}/economy.json`
- **Depends on:** W1-2, W2-1, W2-2, W2-3
- **Read:** SCREENS and NAVIGATION for the screens below; USER_FLOWS F01 to F09
- **Screens:** A18, A19 (reward policy part), A20, A21, A31, A32 (settings, flags, integrations, payment providers)

**Exported services**

```ts
// Top layer, exports nothing. Folders: modules/admin/{settings,flags,integrations,audit}
```

**Routes (13)**

- `admin` (13): listSettings, updateSettings, listSettingVersions, listFlags, updateFlag, listIntegrations, configureIntegration, testIntegration, disconnectIntegration, listAuditLogs, getAuditLog, getAuditChain, verifyAuditChain

**Decisions**

- A change of the limit shows its effect before saving: "Now 15. New limit 12. Whoever already used 12 waits until midnight in Bishkek."
- Credentials are write-only. The page shows the state and a masked hint.
- **Immediate alerts to the owner** (BR-858) are built here: the mail templates `owner.security-alert` (roles, second factor, credentials, switches, providers, audit chain) and `owner.cost-alert` (AI budget), one row of the outbox per owner in the transaction of the change. W3-2 shows the same events on A01.

**Acceptance**

1. The owner sets the limit from 15 to 12: the next `start` of a person with 12 used is refused. Back to 15: three are left.
2. Finance, content, support, marketing and technical roles see what they may read and get 403 for every change (checked over HTTP, not only on the page).
3. A change without a fresh confirmation gets `REAUTH_REQUIRED`; the dialog then repeats the same action.
4. Switching `rewarded_unlocks`, `payments.gateway` or `registrations` off takes effect within 30 s without a restart.
5. A saved credential shows the result of the connection test. Its value appears in no response, log or audit row.
6. Two owners edit the same setting: the second gets `VERSION_CONFLICT` and sees both values.
7. With two owners, a change of a credential leaves one mail per owner in the outbox; a rolled-back change leaves none.
8. A reset zone that PostgreSQL does not know is refused with `VALIDATION_FAILED`.

**Tests:** `modules/admin/**/*.spec.ts`; vitest beside the features.

<a id="w2-6"></a>

#### W2-6 Android: rewarded ad, coins and plans in the app

In the app a locked episode opens with one rewarded ad, or with coins the person already has. The app waits for the word of the server, never for that of the ad SDK, and shows what is left today.

- **Priority, area:** P2, mobile
- **Owns:** `apps/mobile/**`
- **Depends on:** W1-6, W2-1, W2-2, W2-3
- **Read:** SCREENS and NAVIGATION for the screens below; USER_FLOWS F01 to F09
- **Screens:** V11, V12 with history, V15, V16 (read only), V19 (Unlocked)

**Decisions**

- Needs the package `google_mobile_ads` before the wave starts (section 7). Debug builds use only the public test ad units of Google.
- Consent comes first (BR-1404), with the consent form of Google where it is required. Refusing personal ads must not block the unlock.
- The app sells nothing and links to no web payment (ARCHITECTURE 23). It shows what the person has.

**Acceptance**

1. With a fake ad SDK and a server that confirms: the episode opens and the app says "14 of 15 left today". The SDK says earned but no confirmation comes: waiting, then expired, still locked.
2. No ad available, closed early, no network, app killed during the ad: each has its message, and the next try works.
3. Limit reached: the button is off and names the time of the next day.
4. `flutter analyze`, `flutter test`, debug APK. A run against the live network is listed as not done until the founder opens AdMob.

**Tests:** `apps/mobile/test/**`, with one test per state of the ad unlock.

### Wave 3: Owner, finance, people, trust

<a id="w3-1"></a>

#### W3-1 Finance: money in, money out, money on the account

The owner sees what was captured, what the bank and the networks paid out, what reached the account and what it cost to get there. Confirmed and estimated money are never added together. Every difference between two sources becomes an item that a person closes.

- **Priority, area:** P3, web
- **Owns:** `apps/backend/src/modules/finance/**`, `apps/web/src/app/(staff)/admin/(finance)/**`, `apps/web/src/features/finance/**`, `apps/web/src/i18n/messages/{en,ru}/finance.json`
- **Depends on:** W2-2, W2-3, W2-5
- **Read:** ARCHITECTURE 11.4; BR-890 to BR-894; FINANCIAL_MODEL.md; TV-49, TV-50
- **Screens:** A22, A23 (list and refund dialog), A24, A25, A26, reconciliation, imports, tax and exchange rates
- **Jobs:** `finance.import`, `finance.settlements-due`

**Exported services**

```ts
// FinanceImportsService, SettlementsService, OwnerReportsService: ARCHITECTURE 11.4, unchanged
FinanceImportsService.import(user: UserActor, cmd: FinanceCreateImportRequest): Promise<{ importId: string }>;
SettlementsService.expectDue(now: Date): Promise<number>;
SettlementsService.match(tx: Tx, settlementId: string): Promise<{ matched: number; items: number }>;
OwnerReportsService.overview(query: FinanceOwnerOverviewQuery): Promise<OwnerOverview>;
OwnerReportsService.cashFlow(query: FinanceCashFlowQuery): Promise<CashFlow>;
```

**Routes (24)**

- `finance` (24): listSettlements, getSettlement, listFinanceImports, createFinanceImport, listBankLines, matchBankLine, getOwnerOverview, getCashFlow, getWalletHealth, getRevenue, getRevenueBreakdown, getExpenses, getProfitability, listExpenseRecords, createExpenseRecord, reverseExpenseRecord, listReconciliationRuns, startReconciliation, listReconciliationItems, resolveReconciliationItem, listTaxRates, createTaxRate, listFxRates, createFxRate

**Decisions**

- The refund itself is W2-3. The dialog calls its preview first and shows coins, debt and access that the refund takes back.
- A figure without a source is shown as missing, with the name of the missing source. Never zero and never an example.
- A settlement line of the kind chargeback becomes a reconciliation item with a button that opens `recordDispute` of W2-3 with the payment filled in.
- The job `finance.settlements-due` also makes an item of a web refund without an answer for 24 hours (BR-726).

**Acceptance**

1. TV-49 and TV-50. No response type has a field that adds confirmed and estimated money (type test).
2. A bank statement and a settlement report in CSV are imported, matched, and the difference of one amount appears as one reconciliation item. The same file a second time is refused.
3. Every number of `getOwnerOverview` is compared in a test with a sum over the rows it comes from, on a seeded set with refunds, a chargeback, test accounts and three currencies, with every filter of the query (period, country, platform, provider). Test rows are excluded.
4. Full reports (`getOwnerOverview`, `getCashFlow`, revenue, profitability) open only for the owner, with a confirmation from the last 30 minutes, else `REAUTH_REQUIRED`. The finance manager gets 403 there and works with operations, settlements, bank lines and reconciliation. Content, marketing and support get 403 everywhere here.
5. The screens show the basis, the time zone and the rate beside each amount. Empty, loading, error and denied states exist.

**Tests:** `modules/finance/**/*.spec.ts`; vitest beside the features.

<a id="w3-2"></a>

#### W3-2 Owner dashboard, analytics and exports

One page answers the questions of the owner: how many people came, stayed, watched, unlocked and paid today, and what that earned and cost. Each report opens from there and downloads as CSV, XLSX or PDF.

- **Priority, area:** P3, web
- **Owns:** `apps/backend/src/modules/analytics/**`, `apps/backend/src/modules/admin/exports/**`, `apps/web/src/app/(staff)/admin/page.tsx`, `apps/web/src/app/(staff)/admin/(insights)/**`, `apps/web/src/features/insights/**`, `apps/web/src/i18n/messages/{en,ru}/insights.json`
- **Depends on:** W1-4, W2-2, W2-3, W3-1
- **Read:** BR-800 to BR-806, BR-890; SCREENS A01, A30; brief 6 section 5
- **Screens:** A01, A30 with the reports for series, episodes, guests, rewarded unlocks, ads and subscriptions
- **Jobs:** `analytics.rollup`, `admin.export`

**Exported services**

```ts
// AnalyticsService: ARCHITECTURE 5, unchanged
AnalyticsService.track<E extends ServerEventName>(tx: Tx | null, name: E, props: EventProperties<E>, subject: { userId?: string; guestSessionId?: string; isTest: boolean }): Promise<void>;
AnalyticsService.seriesStats(seriesIds: readonly string[], days: number): Promise<Map<string, SeriesStats>>;
```

**Routes (18)**

- `analytics` (14): getViewerFunnel, getOverview, getTimeseries, getBreakdown, getRetention, getFunnel, listSeriesPerformance, getSeriesReport, getEpisodeReport, getGuestReport, getRewardedUnlockReport, getAdsReport, getSubscriptionsReport, listAlerts
- `admin` (4): listExports, createExport, getExport, createExportDownload

**Decisions**

- The money block of A01 comes from `OwnerReportsService` (W3-1). This package calculates no money.
- Exports read the tables directly, read-only; `admin` may do that (ARCHITECTURE 3.2). Finance figures come from `OwnerReportsService`.
- The intake of events exists since wave 0, the rollup per title since wave 1. This package adds the other rollups and the reports.
- `listAlerts` fills the block "Needs your attention" of A01: alerts of BR-858, open approvals, failed jobs, a provider without an answer.
- XLSX and PDF need two packages (section 7).

**Acceptance**

1. A test writes 10 days of events for 60 people with known results, some of them test accounts. Viewers, watch time, day 1 and day 7 retention, funnel and completion match the hand-calculated values exactly.
2. Impressions, verified rewards and confirmed ad income are three separate figures with their own source.
3. A day without events shows no data, not zero growth. A range that includes today is marked as incomplete.
4. An export of 20,000 ledger rows is written in pages without loading them all. The file opens, shows filters, time zone and, when included, the words TEST DATA INCLUDED. A cell that starts with `=`, `+`, `-` or `@` cannot run as a formula.
5. Each report checks its own permission when it is made and when it is downloaded. Downloading a full financial report needs a confirmation from the last 30 minutes, like reading it.
6. A01 with real seeded data, in both colour modes, at 1440 and 390 px. The charts read without colour.

**Tests:** `modules/analytics/**/*.spec.ts`, `modules/admin/exports/**/*.spec.ts`; vitest beside the features.

<a id="w3-3"></a>

#### W3-3 People, roles, corrections and the role matrix

Support finds a person, sees wallet, unlocks, plan and sessions, and corrects a mistake with a reason. Large corrections wait for the owner. One test proves for every bound staff route which role may use it.

- **Priority, area:** P3, web
- **Owns:** `apps/backend/src/modules/admin/people/**`, `apps/backend/src/modules/wallet/admin/**`, `apps/backend/src/modules/access/admin/**`, `apps/backend/test/access/**`, `apps/web/src/app/(staff)/admin/(people)/**`, `apps/web/src/features/people/**`, `apps/web/src/i18n/messages/{en,ru}/people.json`
- **Depends on:** W2-1, W2-5
- **Read:** ARCHITECTURE 20; BR-850 to BR-860; TV-24; SCREENS A02, A03, A04, A33
- **Screens:** A02 with user detail, A03, A04, A33

**Exported services**

```ts
// Exports nothing. It calls WalletService.credit and reverseEntry, UnlocksService.revoke, EntitlementsService.apply, SessionsService, RolesService and ApprovalsService
```

**Routes (25)**

- `admin` (12): listUsers, getUser, listUserSessions, suspendUser, restoreUser, sendPasswordReset, markTestAccount, setUserRoles, getGuestSession, eraseGuestSession, listRoles, listStaff
- `finance` (13): getWallet, listLedger, grantCoins, reverseLedgerRow, unfreezeWallet, listUnlocks, revokeUnlock, listAccessGrants, createAccessGrant, revokeAccessGrant, getPremium, grantCompPremium, revokeCompPremium

**Decisions**

- Approvals run through the executor of the module that owns the rows. Each executor is registered here and is safe to run twice.

**Acceptance**

1. **Test 24.** `apps/backend/test/access/role-matrix.e2e-spec.ts` walks every bound route of the contract with `auth: staff` as guest, viewer and each of the staff roles, and compares the answer with the permission of the route. A new route without an entry makes the test fail.
2. TV-24: finance manager F1 grants 6,000 coins and the request waits. He gets `403 SELF_APPROVAL_FORBIDDEN` when he approves it, a second finance manager gets `403 FORBIDDEN`, the owner approves. The same grant by the owner runs at once and is flagged; for himself he gets `403 SELF_TARGET_FORBIDDEN`. TV-56: two small grants of two colleagues to one person add up, also at the same moment.
3. A suspended person loses every session and playback within 60 s. The last owner cannot be removed, also not by two owners who remove each other at once, and only an owner touches an owner. `createAccessGrant` and `grantCompPremium` with a repeated key give the same answer and one row.
4. A correction without a reason is refused by the API. The audit row names actor, reason, before and after.
5. Search by e-mail, id and name. Personal data is masked until a person with the permission opens it, and opening it is audited.

**Tests:** `modules/admin/people/**/*.spec.ts`, `modules/wallet/admin/**/*.spec.ts`, `modules/access/admin/**/*.spec.ts`; title `[B6-24]`.

<a id="w3-4"></a>

#### W3-4 Security center and system health

The owner sees refused callbacks, suspicious accounts, staff sign-ins, broken queues and unprocessed provider events, and can act: hold rewards, end staff sessions, replay one event or one failed job.

- **Priority, area:** P3, web
- **Owns:** `apps/backend/src/modules/security/**`, `apps/web/src/app/(staff)/admin/(system)/**`, `apps/web/src/features/system/**`, `apps/web/src/i18n/messages/{en,ru}/system.json`
- **Depends on:** W2-2
- **Read:** ARCHITECTURE 20, 21; BR-540 to BR-546; SCREENS A45, A46
- **Screens:** A45, A46

**Exported services**

```ts
// RiskService: ARCHITECTURE 5, built in W2-2, unchanged
```

**Routes (16)**

- `security` (16): getOverview, listEvents, revokeStaffSessions, resetMfa, listRiskFlags, getRiskFlag, decideRiskFlag, setRewardHold, listWebhookSources, listWebhookEvents, replayWebhookEvent, getSystemHealth, getQueues, listDeadLetters, replayDeadLetter, discardDeadLetter

**Decisions**

- Health figures are measured by the process that shows them, or read from the database. A component nobody measures is shown as not measured.

**Acceptance**

1. A forged callback, ten wrong passwords and a token of another person each appear as an event with time, kind and masked source.
2. Replaying a processed payment event credits nothing a second time. A dead job runs once after replay, with the reason in the audit log.
3. A hold on rewards stops new unlocks by ads for this person and leaves coins and plans alone.
4. Stopping the worker turns the queue state to delayed on A46; starting it turns it back.
5. Responses contain no secret, token or full address of a person.

**Tests:** `modules/security/**/*.spec.ts`; vitest beside the features.

<a id="w3-5"></a>

#### W3-5 Content desk: upload, rights, gates and removal in the panel

A content manager puts a finished series online without a command line: upload, tracks, texts, rights, quality report, approval, date. Removing a title shows first who loses access and gives their coins back.

- **Priority, area:** P3, web. Wiring owner of the wave
- **Owns:** `apps/backend/src/modules/rights/records/**`, `apps/backend/src/modules/admin/removal/**`, `apps/web/src/app/(staff)/admin/(content)/**`, `apps/web/src/features/content/**`, `apps/web/src/components/**`, `apps/web/src/config/**`, `apps/web/src/i18n/messages/index.ts`, `apps/web/src/i18n/messages/{en,ru}/{content,common,nav,staff}.json`
- **Depends on:** W1-2, W1-4, W2-1
- **Read:** BR-113, BR-253, BR-1000 to BR-1016; SCREENS A05, A06, A07, A15, A34, A17 (rights records)
- **Screens:** A05, A06 with upload, A07, A15 (list and detail), A34, rights records of A17
- **Jobs:** `rights.expire`, `rights.warn`

**Exported services**

```ts
// RightsService: ARCHITECTURE 5, unchanged. Removal calls WalletService.refundRemovedEpisode
```

**Routes (8)**

- `admin` (4): getSeriesRemovalImpact, removeSeries, getEpisodeRemovalImpact, removeEpisode
- `moderation` (4): listRightsRecords, createRightsRecord, updateRightsRecord, verifyRightsRecord

**Decisions**

- The access fields of a series (free episodes, price) are shown to a content manager and changed only by the owner.
- The rights record of a file asks who made it, under which licence and with which proof. The model licence of AI material is part of it (gate line 17).

**Acceptance**

1. In the browser: create a series, upload an episode with two audio languages and subtitles, fill the rights, see the quality report, approve, publish, and watch it as a guest.
2. Closing the browser during an upload and choosing the file again continues with the missing parts.
3. An episode whose file has no licence cannot be submitted, and the screen names the file. A licence that ends shows up 30 days before.
4. Removing an episode that 3 people unlocked with coins: the dialog names 3 people and the sum; afterwards each has the coins back once, and a repeated job gives nothing.
5. A report over all published episodes lists model, voice, track and font licences, and has no empty row for the demo catalogue.

**Tests:** `modules/rights/records/**/*.spec.ts`, `modules/admin/removal/**/*.spec.ts`, `apps/web/e2e/content-desk.spec.ts` by the integrator.

<a id="w3-6"></a>

#### W3-6 Support, reports, moderation and copyright notices

A viewer reports a problem, asks for help or a refund, and follows the answer. A rights holder sends a notice without an account. Staff work through one queue with deadlines, and each decision has a reason and can be reversed.

- **Priority, area:** P3, web
- **Owns:** `apps/backend/src/modules/moderation/**`, `apps/backend/src/modules/billing/refund-requests/**`, `apps/web/src/app/(staff)/admin/(trust)/**`, `apps/web/src/app/[locale]/(help)/**`, `apps/web/src/features/{trust,support}/**`, `apps/web/src/i18n/messages/{en,ru}/{trust,support}.json`
- **Depends on:** W2-3
- **Read:** BR-700 to BR-712, BR-1300 to BR-1334; KG_LEGAL_READINESS B-13, B-17; SCREENS V28, A16, A17
- **Screens:** V28 (help, report, tickets, refund request, copyright form), A16, A17 (notices), tickets

**Exported services**

```ts
// Exports nothing. It calls CatalogService.transitionEpisode, AccountsService.setStatus and BillingService of W2-3
```

**Routes (28)**

- `engagement` (8): createReport, listReports, listHelpArticles, getHelpArticle, createTicket, listTickets, getTicket, replyToTicket
- `admin` (4): listTickets, getTicket, updateTicket, replyTicket
- `moderation` (13): listCases, getCase, assignCase, openEvidence, decideCase, reverseAction, reportChildSafety, listReports, submitNotice, listNotices, recordNotice, getNotice, decideNotice
- `monetization` (1): requestRefund
- `finance` (2): listRefundRequests, declineRefundRequest

**Decisions**

- Evidence of a child safety report is opened by one permission, each opening is audited, and nothing is sent outside. The product shows the official contact and records that a person reported it.
- Tickets do not carry attachments in the MVP (U-08), and the form does not offer them.
- Answers reach the person by e-mail and in V28, because the inbox is unbound.
- A complaint or appeal of a person is due after `support.answer_due_working_days` (5) with `addWorkingDays`, or at the deadline of BR-1310 if that is earlier. The date is stored when the case is opened. The answer names the regulator as the next step (B-06).

**Acceptance**

1. A guest sends a copyright notice with all required statements. It gets a number, a deadline and a confirmation by e-mail. A notice without the statement is refused and says what is missing.
2. Taking down an episode ends playback within 60 s; reversing the decision restores it. Both have an audit row.
3. A refund request shows the money that would come back and the coins already spent. Approving it runs the refund of W2-3, and declining needs a text in the language of the person.
4. A person cannot read the ticket of another one (404). A report about the same episode by the same person twice is one report.
5. The moderator sees no payment data, and the support agent sees no evidence of child safety cases.

**Tests:** `modules/moderation/**/*.spec.ts`; vitest beside the features.

### Wave 4: Studio

<a id="w4-1"></a>

#### W4-1 AI gateway: one door, budgets, retries, cost of every attempt

Every AI request goes through one service that estimates, reserves a budget, sends once, survives a crash, and writes what each attempt cost. Local ComfyUI works at cost 0. A provider without a key says so.

- **Priority, area:** P4, backend
- **Owns:** `apps/backend/src/modules/ai/**`
- **Depends on:** W1-1, W2-5
- **Read:** ARCHITECTURE 12; BR-1200 to BR-1242, BR-1330 to BR-1334; TV-26 to TV-30; RESEARCH_REPORT 4
- **Jobs:** `ai.dispatch`, `ai.poll`, `ai.import`, `ai.reconcile`, `ai.sweep`, `ai.model-stats`, `ai.costs-reconcile`

**Exported services**

```ts
// AiGatewayService, AiRegistryService, AiAdapter: ARCHITECTURE 12.1 and 12.2, unchanged
AiGatewayService.estimate(cmd: GenerationCommand): Promise<GenerationEstimate>;
AiGatewayService.submit(tx: Tx, cmd: GenerationCommand): Promise<{ jobId: string; status: GenerationJobStatus; duplicate: boolean }>;
AiGatewayService.cancel(tx: Tx, jobId: string, by: UserActor, reason: string): Promise<void>;
AiGatewayService.retry(tx: Tx, jobId: string, by: UserActor, idempotencyKey: string): Promise<void>;
AiGatewayService.results(jobId: string): Promise<GenerationResultView[]>;
AiRegistryService.candidates(taskType: AiTaskType, need: AiRequirements): Promise<AiModelView[]>;
AiRegistryService.recordRating(modelId: string, rating: number): Promise<void>;
```

**Routes (38)**

- `ai` (38): createEstimate, listModelOptions, createJobs, listJobs, getJob, cancelJob, retryJob, decideSpend, getCosts, listBudgets, setBudget, listAdapters, listProviders, getProvider, updateProvider, setProviderState, testProvider, listKeys, createKey, rotateKey, revokeKey, listModels, createModel, getModel, updateModel, listModelPrices, setModelPrices, listRouting, setRouting, listPromptTemplates, getPromptTemplate, createPromptVersion, getPromptVersion, activatePromptVersion, renderPromptVersion, getQueue, setQueueState, reconcileJob

**Decisions**

- Adapters now: `anthropic` for text, `comfyui` for image, video and upscale, `character-engine` for identity checks, `dev-mock` for tests. A paid provider gets an adapter when the founder approves it.
- The budget of the platform starts at 0, so no paid request can leave before the founder sets one (BR-1201). Nobody sets it in this plan.
- The workflow files of ComfyUI belong to this package, with model name, licence and hash of each model they load.

**Acceptance**

1. TV-26 to TV-30 through the service, with a fake provider over real HTTP that can time out, answer late, refuse and repeat.
2. 20 submits at once against a budget for 3 reserve exactly 3. Afterwards reserved is 0 and spent is the sum of the cost lines.
3. Killing the worker between sending and storing ends in `UNKNOWN_NEEDS_RECONCILE`, never in a second request (counted at the fake provider).
4. A refusal for content never goes to another model.
5. With ComfyUI running, one image comes back as a scanned asset with cost 0, model, seed and prompt version. If the GPU is busy, the report says this step was not run.
6. No response, log or error contains a key. A model answer that breaks the schema is refused and counted.

**Tests:** `modules/ai/**/*.spec.ts`.

<a id="w4-2"></a>

#### W4-2 Story: idea, bible, screenplay, scenes

A producer turns an idea into a series: concept, story bible, outline, screenplay per episode, scenes with lines. AI proposes, people edit and approve. A change marks everything that depends on it as stale and regenerates nothing by itself.

- **Priority, area:** P4, web. Wiring owner of the wave
- **Owns:** `apps/backend/src/modules/studio-core/**`, `apps/backend/src/modules/studio/story/**`, `apps/web/src/app/(staff)/studio/*.tsx`, `apps/web/src/app/(staff)/studio/(story)/**`, `apps/web/src/features/{studio,story}/**`, `apps/web/src/components/**`, `apps/web/src/config/**`, `apps/web/src/i18n/messages/index.ts`, `apps/web/src/i18n/messages/{en,ru}/{story,common,nav,staff}.json`
- **Depends on:** W1-2, W4-1
- **Read:** ARCHITECTURE 13; BR-1000 to BR-1016; SCREENS S01 to S05, S08, S09
- **Screens:** S01, S02, S03, S04, S05, S08 (texts only), S09 (scene list and text)
- **Jobs:** `studio.stage`

**Exported services**

```ts
// ProjectsService, GatesService, PipelineService, ScriptsService: ARCHITECTURE 5. StageHandler: ARCHITECTURE 13.2
PipelineService.start(cmd: StartStageCommand): Promise<{ stageRunId: string }>;
PipelineService.resume(stageRunId: string): Promise<void>;
PipelineService.cancel(stageRunId: string): Promise<void>;
GatesService.require(tx: Tx | null, gate: ProductionGate, artifact: ArtifactRef): Promise<void>;
GatesService.artifactChanged(tx: Tx, artifact: ArtifactRef): Promise<void>;
ProjectsService.requireProject(actor: UserActor, projectId: string, permission: PermissionName): Promise<ProjectView>;
ScriptsService.currentVersion(episodeId: string): Promise<ScriptVersionView | null>;
ScriptsService.dialogue(scriptVersionId: string): Promise<DialogueLineView[]>;
// new: scenes for the packages that follow
export class ScenesService {
  ofEpisode(episodeId: string): Promise<SceneView[]>;
  require(actor: UserActor, sceneId: string, permission: PermissionName): Promise<SceneView>;
}
```

**Routes (41)**

- `studio` (41): getOverview, listApprovals, submitForApproval, decideGate, listGateDecisions, listProjects, createProject, getProject, updateProject, generateConcepts, listConcepts, completeSetup, listEpisodes, createEpisodes, getPipeline, resumeStage, getBible, saveBibleDraft, publishBibleVersion, generateOutline, listEpisodeSummaries, generateEpisodeSummary, setEpisodeSummary, listLocations, createLocation, updateLocation, getScript, generateScript, saveScriptDraft, listScriptVersions, createScriptVersion, getScriptVersion, runScriptChecks, breakDownScript, listScenes, createScene, setSceneOrder, getScene, updateScene, deleteScene, keepStaleScene

**Decisions**

- Without a key for a text model every screen still works by hand: write, paste, import a file. The button for AI says what is missing.
- The test story is «РАНГ: ПЕПЕЛ» from docs/series/rang-pepel, written into a test project by the test, not published.

**Acceptance**

1. An approved script that changes by one line loses G1; only the scenes with changed text become stale (checked by hash).
2. Two people approve the same version at once: one decision. An approval of an older text gets `VERSION_CONFLICT`.
3. Killing the worker during a stage and resuming runs only the missing part.
4. The script checks find a line longer than its scene, a character that does not exist and an episode without a hook in the first scene.
5. In the browser: new series, bible, script of one episode, approval, scenes, all by hand and without any key.

**Tests:** `modules/studio-core/**/*.spec.ts`, `modules/studio/story/**/*.spec.ts`; vitest beside the features.

<a id="w4-3"></a>

#### W4-3 Characters: one face for the whole series, one voice, a written consent

A character gets a profile, references, outfits and a voice. Approved and locked, it looks and sounds the same in every scene, and a changed face is a new version that shows which scenes it touches.

- **Priority, area:** P4, web
- **Owns:** `apps/backend/src/modules/characters/**`, `apps/backend/src/modules/rights/voice-consents/**`, `apps/web/src/app/(staff)/studio/(cast)/**`, `apps/web/src/features/cast/**`, `apps/web/src/i18n/messages/{en,ru}/cast.json`
- **Depends on:** W4-1, W4-2
- **Read:** ARCHITECTURE 14; FOUNDER_BRIEF_4; BR-1010 to BR-1014, BR-1330 to BR-1334; SCREENS S06, S07, S14, S25
- **Screens:** S06, S07, S14, S25

**Exported services**

```ts
// CharactersService: ARCHITECTURE 14, unchanged
lockedIdentity(characterId: string): Promise<LockedIdentity>;
identityPack(members: readonly { characterId: string; outfitId: string | null }[]): Promise<IdentityPack[]>;
transition(tx: Tx, identityVersionId: string, to: IdentityState, by: UserActor, reason: string | null): Promise<void>;
check(tx: Tx, cmd: { assetId: string; sceneId: string | null; shotId: string | null; generationResultId: string | null; characterIds: string[] }): Promise<void>;
verdict(generationResultId: string): Promise<{ result: QcResult | 'NEEDS_HUMAN'; deviations: string[] }>;
voiceFor(characterId: string, languageCode: string): Promise<VoiceView>;
RightsService.requireVoiceConsent(consentId: string, scope: { projectId: string; languageCode: string; use: 'CLONE' | 'TRANSLATE' | 'LIP_SYNC' }): Promise<void>;
```

**Routes (34)**

- `characters` (31): listCharacters, createCharacter, getCharacter, updateCharacter, deleteCharacter, listReferences, addReference, generateReferences, updateReference, deleteReference, createOutfit, updateOutfit, approveOutfit, listIdentityVersions, createIdentityVersion, getIdentityVersion, updateIdentityVersion, getIdentityImpact, submitIdentityVersion, decideIdentityVersion, lockIdentityVersion, listConsistencyChecks, runConsistencyChecks, recordConsistencyCheck, resolveConsistencyCheck, getVoiceCasting, listVoices, createVoice, auditionVoice, setCharacterVoice, decideCharacterVoice
- `moderation` (3): listVoiceConsents, createVoiceConsent, revokeVoiceConsent

**Decisions**

- No threshold is invented. Until the check is calibrated on real takes, the verdict is `NEEDS_HUMAN`.
- The test cast comes from the kit of the media lab: four invented adults, photoreal.

**Acceptance**

1. A locked version cannot be changed, not even by SQL. A new version needs a reason and G2, and the impact list names each scene that becomes stale.
2. A character without an age, or under 18, cannot be locked. A real name in the profile is refused.
3. A cloned voice without a consent for this project and language gets `CONSENT_RECORD_REQUIRED`. A revoked consent stops new lines at once.
4. Reference pictures of the kit go up, are approved, and appear in the `identityPack` of the scene that W4-4 reads.
5. Without the character engine the check says awaiting configuration, and a person records the verdict.

**Tests:** `modules/characters/**/*.spec.ts`; vitest beside the features.

<a id="w4-4"></a>

#### W4-4 Picture: storyboard, shots, takes and the quality board

A scene becomes shots with camera, light, motion and prompt. Takes are generated as drafts, judged by rubric and person, and the chosen take goes into the episode. Finished clips from outside can be uploaded as takes.

- **Priority, area:** P4, web
- **Owns:** `apps/backend/src/modules/studio/shots/**`, `apps/backend/src/modules/quality/review/**`, `apps/web/src/app/(staff)/studio/(picture)/**`, `apps/web/src/features/picture/**`, `apps/web/src/i18n/messages/{en,ru}/picture.json`
- **Depends on:** W4-1, W4-2, W4-3
- **Read:** ARCHITECTURE 13.2, 15.1; FOUNDER_BRIEF_5; SCREENS S09 (generate), S10, S11, S12, S13, S26
- **Screens:** S09 (generate), S10, S11, S12, S13, S26

**Exported services**

```ts
// QualityService: ARCHITECTURE 15.1, unchanged
review(tx: Tx, cmd: { subject: { type: QualitySubject; id: string }; stage: QualityStage; generationResultId: string | null }): Promise<void>;
recordHuman(tx: Tx, cmd: HumanReviewCommand, by: UserActor): Promise<void>;
next(shot: { id: string; stage: QualityStage; regenerations: number }): Promise<DirectorDecision>;
// new: what W4-5 cuts together
export class ShotsService { selectedTakes(episodeId: string): Promise<{ shotId: string; sceneId: string; position: number; assetId: string; durationMs: number; resultHash: string }[]> }
```

**Routes (25)**

- `studio` (18): getStoryboard, setStoryboard, generateStoryboard, generateScene, generateEpisodeShots, listShots, generateShotPrompts, createShot, getShot, updateShot, deleteShot, setShotPrompt, generateShot, listTakes, selectTake, getShoot, startShoot, stopShoot
- `quality` (7): getRubric, getBoard, listReviews, createReview, runReview, startPremium, acceptDraft

**Decisions**

- The look is cinematic and photoreal (founder feedback). Shot templates carry lens, light, grade and movement; flat or drawn styles are not offered.
- Upload as a take is a first-class path, because the launch series is made with tools outside the product.

**Acceptance**

1. Generating a scene with an unlocked character is refused and names G2.
2. Before a batch starts the screen shows number of takes, model and cost. Above the limit it waits for approval.
3. A failing draft is repeated at most `quality.auto_regen_max` times, then a person decides. A model never approves.
4. G4 belongs to the chosen take. Choosing another one voids it and marks the cut as stale.
5. One shot from the kit is generated with local ComfyUI, or the report says why it was not run. The picture is looked at by the engineer and the reviewer.

**Tests:** `modules/studio/shots/**/*.spec.ts`, `modules/quality/review/**/*.spec.ts`; vitest beside the features.

<a id="w4-5"></a>

#### W4-5 Sound, cut, render, quality check, publish

The chosen takes, voices, music and effects become one finished episode in 9:16, checked by measurement and by a person, and go live through the same gates as an uploaded one.

- **Priority, area:** P4, web
- **Owns:** `apps/backend/src/modules/studio/{sound,timeline,publication}/**`, `apps/backend/src/modules/quality/qc/**`, `apps/web/src/app/(staff)/studio/(cut)/**`, `apps/web/src/features/cut/**`, `apps/web/src/i18n/messages/{en,ru}/cut.json`
- **Depends on:** W1-1, W1-2, W4-3, W4-4
- **Read:** ARCHITECTURE 13.2, 13.3, 17; BR-1000 to BR-1016; SCREENS S15, S19, S20, S21, S23
- **Screens:** S15, S19, S20, S21, S23

**Exported services**

```ts
// registers StageHandler for VOICE_GENERATION, AUDIO_MIXING, VIDEO_ASSEMBLY, QUALITY_CONTROL and PUBLICATION, and replaces the check `production` of W1-2
// new
export class StemsService { ofEpisode(episodeId: string): Promise<{ dialogue: string | null; music: string | null; effects: string | null; mixHash: string | null }> } // asset ids, used by localization
```

**Routes (19)**

- `studio` (14): getAudio, updateAudio, generateAudioLines, mixAudio, getTimeline, saveTimeline, assembleTimeline, createRender, listRenders, getRender, cancelRender, retryRender, getPublication, submitPublication
- `captions` (2): getEpisodeCaptions, saveEpisodeCaptions
- `quality` (3): startQc, listQcReports, getQcReport

**Decisions**

- Dialogue, music and effects are kept as separate masters, because each new language needs them.
- Voices: an uploaded file always works. A voice model is used when one is connected.

**Acceptance**

1. A cut of five clips of the kit with voice, music, title and subtitles renders to 1080x1920, and `ffprobe` and the loudness measurement confirm it. The engineer watches it.
2. The automatic check finds a black scene, a frozen scene, sound that is 300 ms late and a level of -8 LUFS, each made on purpose in a test.
3. An episode with a production project cannot be published while one gate is open, and the screen names the gate.
4. The same cut rendered twice runs once. Cancelling stops FFmpeg within 10 s and leaves no file.
5. The path from cut to published episode works in the browser, and a guest watches the result.

**Tests:** `modules/studio/{sound,timeline,publication}/**/*.spec.ts`, `modules/quality/qc/**/*.spec.ts`; vitest beside the features.

<a id="w4-6"></a>

#### W4-6 Languages, subtitles, and the control room of AI

A published episode gets another language without touching its video: translation with a glossary, voices, mix, subtitles, check, approval of a person. The second half shows which model works for which task, what it costs and which jobs wait.

- **Priority, area:** P4, web
- **Owns:** `apps/backend/src/modules/localization/**`, `apps/web/src/app/(staff)/studio/(language)/**`, `apps/web/src/app/(staff)/admin/(ai)/**`, `apps/web/src/features/{localization,ai}/**`, `apps/web/src/i18n/messages/{en,ru}/{localization,ai}.json`
- **Depends on:** W1-1, W4-1, W4-2, W4-5
- **Read:** ARCHITECTURE 12, 16; BR-1100 to BR-1110, BR-1200 to BR-1210; TV-31; SCREENS S16, S18, S22, S24, A08 to A14
- **Screens:** S16, S18, S22, S24, A08, A09, A10, A11, A12, A13, A14
- **Jobs:** `localization.step`

**Exported services**

```ts
// LocalizationService: ARCHITECTURE 5, unchanged
request(cmd: LocalizationCommand): Promise<{ localizationJobId: string }>;
approveTrack(tx: Tx, cmd: TrackDecision): Promise<void>;
```

**Routes (20)**

- `localization` (20): listLanguages, updateLanguage, listVersions, createVersions, getVersion, updateLine, regenerateLines, runQc, submitVersion, decideVersion, unpublishVersion, getSubtitles, saveSubtitles, listGlossary, createGlossaryTerm, updateGlossaryTerm, deleteGlossaryTerm, listMetadata, setMetadata, generateMetadata

**Decisions**

- Build the language half first. The AI screens use the routes of W4-1 and add no rule of their own.
- Subtitles by hand or from a file always work. Translation and voice wait for a connected model.

**Acceptance**

1. TV-31. Adding Kyrgyz subtitles from a file to a published episode: after approval they appear in the player, and the video segments are unchanged (checksum).
2. A changed source line marks its translations as stale and nothing else.
3. A line that reads faster than the limit or overlaps the next one is refused by the check and shown in the editor.
4. A language without an approval never reaches a viewer.
5. A13: a prompt template gets a new version and becomes active after a preview; a running job keeps its old version. A11: a key is written once and never shown again.
6. S22 and A14 show the cost of a project as the sum of its cost lines. An unknown price is shown as unknown.

**Tests:** `modules/localization/**/*.spec.ts`; vitest beside the features.

### Wave 5: Brand, marketing, search, release

<a id="w5-1"></a>

#### W5-1 Brand kits, posters, thumbnails and trailers

Each series gets its own identity: colours, type, logo, poster, covers and a trailer cut from its episodes, in all export sizes and languages. Letters are set by our renderer, never by an image model.

- **Priority, area:** P5, web
- **Owns:** `apps/backend/src/modules/branding/**`, `apps/web/src/app/(staff)/studio/(brand)/**`, `apps/web/src/app/(staff)/admin/(brand)/**`, `apps/web/src/features/branding/**`, `apps/web/src/i18n/messages/{en,ru}/branding.json`
- **Depends on:** W1-1, W4-1, W4-3, W4-5
- **Read:** ARCHITECTURE 18.2; FOUNDER_BRIEF_5; docs/design/BRAND.md, `brand/`; SCREENS S27, A44
- **Screens:** S27, A44

**Exported services**

```ts
// new: ARCHITECTURE 18.2 names the service without a signature
export class BrandingService {
  approvedKit(seriesId: string | null): Promise<BrandKitVersionView | null>;                     // null id = corporate kit
  generate(tx: Tx, cmd: { kitVersionId: string; kind: BrandAssetKind; languageCode: string; requestedBy: string; idempotencyKey: string }): Promise<{ assetId: string; jobId: string | null }>;
  requireApproved(assetIds: readonly string[]): Promise<BrandAssetView[]>;                       // used by marketing
}
```

**Routes (17)**

- `branding` (17): listKits, createKit, getKit, createKitVersion, getKitVersion, updateKitVersion, submitKitVersion, decideKitVersion, listAssets, createAsset, generateAssets, getAsset, createAssetVersion, decideAsset, withdrawAsset, exportAsset, getExport

**Decisions**

- Promo pictures use only the approved kit and locked characters (UR-05). Frames of the episodes and uploaded key art work without any model.

**Acceptance**

1. From one key picture of the kit: poster, cover, thumbnail and story format with title in Russian, English and Kyrgyz. Nothing is cut off, and the longest title fits (screenshots).
2. A trailer of 30 s from marked moments, with the music of the series, renders and plays.
3. A changed kit marks its pictures as stale and repaints nothing.
4. An asset that is not approved can be neither exported nor used in a campaign.
5. Contrast of title on picture is measured; below AA the asset cannot be submitted.

**Tests:** `modules/branding/**/*.spec.ts`; vitest beside the features.

<a id="w5-2"></a>

#### W5-2 Marketing: campaign, calendar, links that show where viewers came from

A campaign for a series is planned, written, cut, approved and put on a calendar. A person downloads the package and posts it. Short links show which post brought viewers, sign-ups and payments.

- **Priority, area:** P5, web
- **Owns:** `apps/backend/src/modules/marketing/**`, `apps/web/src/app/(staff)/studio/(campaign)/**`, `apps/web/src/app/(staff)/admin/(marketing)/**`, `apps/web/src/app/go/**`, `apps/web/src/features/marketing/**`, `apps/web/src/i18n/messages/{en,ru}/marketing.json`, `docs/MARKETING.md`
- **Depends on:** W3-2, W4-1, W5-1
- **Read:** ARCHITECTURE 18.3; UR-08, UR-13, UR-14; SCREENS S28, A36, A38, A39
- **Screens:** S28, A36, A37 (list), A38, A39
- **Jobs:** `marketing.schedule-due` (reminders only)

**Exported services**

```ts
// SocialPublisher: ARCHITECTURE 18.3. Instagram, YouTube and TikTok answer AWAITING_CONFIGURATION. Exports nothing else
```

**Routes (39)**

- `marketing` (39): listCampaigns, createCampaign, getCampaign, updateCampaign, runCampaignStep, skipCampaignStep, createCampaignCut, runCampaignQa, submitCampaign, decideCampaign, cancelCampaign, listPosts, createPost, getPost, updatePost, deletePost, createPostVariant, updatePostVariant, deletePostVariant, submitPosts, decidePosts, markPostPublished, getPostPackage, getCalendar, setSlots, listAccounts, createAccount, updateAccount, listLinks, createLink, updateLink, followLink, recordLanding, getOverview, listCampaignResults, getAttribution, listSpend, recordSpend, reverseSpend

**Decisions**

- Nothing is posted by the product in the MVP. `marketing.publish` is not started, and no button says Publish.
- The texts of a campaign come from a text model when one is connected, otherwise from a person.

**Acceptance**

1. A campaign with three clips and their texts goes through M3 and M4. Changing one letter after the approval voids it.
2. The package holds video, text, tags and link for each platform in the right length and size.
3. `/go/{code}` leads only to our own addresses. A foreign address is refused at creation and at the click. Without consent nothing is stored.
4. A click, a registration and a test payment of the same person appear once, at the last campaign before the registration. Test accounts are excluded.
5. Missing figures are shown as missing. A cost is recorded from an invoice by a person.

**Tests:** `modules/marketing/**/*.spec.ts`; vitest beside the features.

<a id="w5-3"></a>

#### W5-3 Landing page, public pages and SEO

A search engine and a person who follows a link see a fast public page for each series, episode and genre, in the right language. The landing page shows the product as it is. Kyrgyz becomes the third language of the interface.

- **Priority, area:** P5, web. Wiring owner of the wave
- **Owns:** `apps/backend/src/modules/seo/**`, `apps/web/src/app/[locale]/**`, `apps/web/src/app/{robots,sitemap,manifest}.ts`, `apps/web/src/app/(staff)/admin/(seo)/**`, `apps/web/src/features/{landing,seo,discover,series}/**`, `apps/web/src/lib/seo/**`, `docs/SEO.md`, `apps/web/src/components/**`, `apps/web/src/config/**`, `apps/web/src/i18n/messages/index.ts`, `apps/web/src/i18n/messages/ky/**`, `apps/web/src/i18n/messages/{en,ru}/{landing,seo,common,nav,staff,viewer}.json`
- **Depends on:** W1-5, W2-4
- **Read:** ARCHITECTURE 18.1; SCREENS V01, V30 to V34, A42; KG_LEGAL_READINESS B-09, B-12
- **Screens:** V01, V30, V31, V32, V33, V34, A42, page about AI in the product
- **Jobs:** `seo.refresh`

**Exported services**

```ts
// SeoService: ARCHITECTURE 5, unchanged
SeoService.touch(tx: Tx, entity: { type: SeoEntityType; key: string }): Promise<void>;
```

**Routes (15)**

- `seo` (15): resolvePath, getPublicPage, getSitemapIndex, getSitemapPage, getOverview, listPages, getPage, updatePage, reviewPage, setNoindex, listRedirects, createRedirect, deleteRedirect, getSitemapStatus, rebuildSitemaps

**Decisions**

- The landing page shows only real titles and true statements. No invented numbers, reviews or logos.
- Kyrgyz texts are marked "needs a native reader" until a person has read them, and the owner sees this list.

**Acceptance**

1. The HTML of a series page without JavaScript has title, description, canonical, language alternatives and structured data that validates. A locked episode has its page, and its media address appears nowhere.
2. 18+ titles, demo titles and texts nobody approved are `noindex` and not in the sitemap.
3. A changed slug answers 308 to the new address.
4. Lighthouse on the production build, phone profile: performance at least 85, SEO and accessibility at least 95 for landing and series page. The numbers are in the report.
5. A test compares the keys of en, ru and ky. No screen falls back to a key name.

**Tests:** `modules/seo/**/*.spec.ts`, `apps/web/e2e/public.spec.ts` by the integrator.

<a id="w5-4"></a>

#### W5-4 Android release candidate

The app is ready to be handed to testers: help and tickets, all settings, Kyrgyz, links that open the right episode, a signed build made by a person, and proof on a small and a large screen.

- **Priority, area:** P6, mobile
- **Owns:** `apps/mobile/**`
- **Depends on:** W1-6, W2-6, W3-6
- **Read:** SCREENS V24, V28; NAVIGATION (deep links); TECHNICAL_ROADMAP
- **Screens:** V24 (all pages that are bound), V28, V29

**Decisions**

- The signing key is made and kept by the founder. The repository has the Gradle setup that reads it from outside and a README with the steps.
- The list of data the app collects (for the Data safety form) is written from the code.

**Acceptance**

1. A release build without a signing key fails with a clear message, and a debug build works. Build size is in the report.
2. A link to a series, an episode and a locked episode opens the right screen, from a closed app too (test of the router).
3. A release build refuses a test ad unit, a local server address and unencrypted traffic.
4. Large text (200 %), TalkBack labels and the smallest supported width are checked by tests or screenshots.
5. Start-up time, dropped frames while scrolling and memory are measured where a device or emulator exists. Otherwise the report says not measured.

**Tests:** `apps/mobile/test/**`, `apps/mobile/integration_test/**`.

<a id="w5-5"></a>

#### W5-5 Operations: images, deployment, backup that was restored, alarms

One person can put the platform on a server, see that it is healthy, and bring it back from a backup. The way back was really tried and timed.

- **Priority, area:** P6, infra
- **Owns:** `infra/**`, `scripts/ops/**`, `docs/DEPLOYMENT.md`, `docs/RUNBOOK.md`
- **Depends on:** wave 0 only
- **Read:** ARCHITECTURE 21, 22; TECHNICAL_ROADMAP; research/infrastructure.md

**Decisions**

- **May start right after wave 0**, whenever a slot is free, and must be finished before the closed test. It touches no application code.
- This machine has no Docker and no `pg_dump`. The drill uses the PostgreSQL of the repository on its own port: base copy with `pg_backup_start` and `pg_backup_stop`, archived WAL, restore to a point in time. The images and the `pg_dump` copy are built and checked in CI.
- The Worker for media uses the gate function of W1-1. It is written and tested locally and not deployed.
- The order of a deployment is that of ARCHITECTURE 22: `prisma migrate deploy`, reference data, `node dist/cli/jobs-ensure`, workers, API, web. The seed must run without development tools: compiled, or from its own migration image.
- The web image needs `API_INTERNAL_URL`, `PUBLIC_WEB_URL`, `MEDIA_ORIGINS`, `APP_ENV_LABEL` and `WEB_SERVER_TOKEN`; `MEDIA_ORIGINS` already at build time.
- No cloud account, domain or server is created. The founder does this with the list in DEPLOYMENT.md.

**Acceptance**

1. `node scripts/ops/backup-drill.mjs` makes a cluster, writes rows, copies, writes more, deletes a table, restores to the second before, and compares counts and the ledger sums. It prints the time and cleans up after itself.
2. One command starts each process role from the built files with a production-like environment. Missing or weak secrets, a test provider and a mock refuse to start.
3. `npm audit` and a licence list of all packages are in the report. High findings have a decision.
4. Alarm rules exist for: no heartbeat of a worker, dead jobs, a ledger difference, a broken audit chain, failed payments, free space. Each names the page of RUNBOOK.md.
5. RUNBOOK.md covers: restore, rotate each secret, stop payments, stop ads, take a title down, leaked key, lost owner account.

**Tests:** The drill itself; `scripts/ops/*.test.mjs`.

<a id="w5-6"></a>

#### W5-6 Proof: security tests, load, full journeys, the release gate

Somebody who did not write the code attacks it, loads it and walks every journey. The release gate gets a link to evidence for each line, or the word open with the reason.

- **Priority, area:** P6, infra
- **Owns:** `apps/backend/test/security/**`, `apps/backend/test/load/**`, `apps/web/e2e/journeys/**`, `scripts/gate/**`, `docs/THREAT_MODEL.md`, `docs/SECURITY_REPORT.md`, `docs/LOAD_REPORT.md`, `docs/RELEASE_GATE.md`
- **Depends on:** W3-3, W3-4, W5-5
- **Read:** FOUNDER_BRIEF_3; ARCHITECTURE 20, 24; MVP_SCOPE (release gate)

**Decisions**

- This package repairs nothing in other folders. It writes the failing test and reports the defect; the integrator repairs it.
- Attacks and load go only to servers started on this machine.
- Without k6 the load test is a Node script with `undici`. Load and servers share one computer, and the report says so.

**Acceptance**

1. Security tests over HTTP: foreign ids on every route that has an id, mass assignment, forged and repeated callbacks, token reuse, limits of sign-in, SSRF through every field that takes a URL, upload tricks, script in titles and names, foreign origins.
2. Secret scan over the history and the built web and app files: nothing. Production refuses `is_test` rows, mocks and test providers (gate line 16).
3. 1,000 viewers at once with 11 starts per second for 10 minutes: p95, errors and database connections are in LOAD_REPORT.md, with the first bottleneck. A missed target is written as missed.
4. Journeys in real Chrome: guest to second device; locked episode by coins; by plan; refund; owner changes the limit; upload to publish; studio to publish; removal with refund.
5. `node scripts/gate/check.mjs` runs the 24 tests by their `[B6-nn]` titles, fails if a number is missing, and writes RELEASE_GATE.md. Lines 3, 5 and 7 stay open without real accounts; 15, 18 and 19 name the person who must act.

**Tests:** The package is tests.

## 5. The 24 tests of brief 6

The list "Required tests" of the brief. Each has one owner, runs against PostgreSQL and is repeated by `scripts/gate/check.mjs` of W5-6.

| # | Test | Package |
|---|---|---|
| 1 | First rewarded unlock | W2-2 |
| 2 | Fifteenth rewarded unlock | W2-2 |
| 3 | Sixteenth is rejected | W2-2 |
| 4 | Daily reset of the counter | W2-2 |
| 5 | Time zone boundary | W2-2 |
| 6 | Two requests at once | W2-2 |
| 7 | Duplicate event of the network | W2-2 |
| 8 | Invalid signature | W2-2 |
| 9 | Failed ad | W2-2 |
| 10 | Impression without completion | W2-2 |
| 11 | User changes the device | W2-2 |
| 12 | User signs out and in | W2-2 |
| 13 | Direct address of locked content | W1-3 |
| 14 | Expired unlock | W2-2 |
| 15 | Existing valid unlock | W2-2 |
| 16 | Coin unlock | W2-1 |
| 17 | Too few coins | W2-1 |
| 18 | Coins spent in parallel | W2-1 |
| 19 | Successful card payment | W2-3 |
| 20 | Duplicate payment webhook | W2-3 |
| 21 | Refund | W2-3 |
| 22 | Renewal of a plan | W2-3 |
| 23 | Cancellation of a plan | W2-3 |
| 24 | Unauthorized admin access | W3-3 |

## 6. Release gate

Lines 1 to 16 are section 14 of brief 6, 17 to 19 are ours (MVP_SCOPE). A line closes only with evidence, and W5-6 collects it in `docs/RELEASE_GATE.md`.

| # | Line | Packages | Evidence | Needs from the founder |
|---|---|---|---|---|
| 1 | A new user can register | W1-5, W1-6, W5-4 | Journey on web and Android. Mail arrives only with a mail account | Mail service account |
| 2 | A user can discover and watch | W1-5, W1-6, W5-4 | Journey to the last second of an episode, on a finished series | Approval of the series |
| 3 | Unlock by a verified rewarded ad | W2-2 | Built in W2-2. **Open** until a signed callback of the live network was seen | AdMob account, app in a store |
| 4 | The limit of 15 is enforced | W2-2 | Tests 2 to 7, proof script with 40 connections | - |
| 5 | Coins can be bought | W2-3 | Built in W2-3. **Open** until one real purchase with refund and receipt | Company, bank account, Freedom Pay contract |
| 6 | Coin spending is safe | W2-1 | Test 18, ledger sum for every wallet | - |
| 7 | Plans work | W2-3 | Built in W2-3. **Open** until the sandbox run of the bank | As in line 5 |
| 8 | The player enforces access | W1-3 | Test 13 | - |
| 9 | The owner sees real analytics and income | W3-1, W3-2 | Figures compared with rows. Real income needs lines 3 and 5 | - |
| 10 | Every production step has a connected provider | W4-1, W4-2, W4-3, W4-4, W4-5, W4-6 | One episode made in the studio by the integrator of wave 4, with job log and licences | API keys, or approval to use only local models |
| 11 | Marketing material can be made | W5-1, W5-2 | Poster, trailer and three clips of the launch series, made in the product | - |
| 12 | Costs are measured | W4-1, W4-6 | Cost per finished minute of the episode of line 10 | - |
| 13 | Security tests pass | W3-3, W3-4, W5-6 | SECURITY_REPORT.md without an open high finding, role matrix | - |
| 14 | Backup and recovery tested | W5-5 | Drill with time. A drill on the real host follows | Hosting account |
| 15 | Legal blockers documented | W5-6 | RELEASE_GATE.md lists B-01 to B-17 with state | Lawyer, accountant, company |
| 16 | No secrets, no invented money data | W5-6 | Secret scan; production refuses test rows, mocks and test providers | - |
| 17 | Everything published may be published | W3-5 | Licence report over all published titles | - |
| 18 | The name is cleared | founder | Not a package | Trademark search, domain |
| 19 | The series may be shown in Kyrgyzstan | founder | Not a package | Question to the Cinema Department |

## 7. Test vectors, legal points, packages to install

**Test vectors of BUSINESS_RULES**

| Package | Vectors |
|---|---|
| W1-3 | TV-01, 02, 03, 20, 21, 22, 47; the decisions behind TV-18 and TV-19 for each entitlement state |
| W1-4 | TV-25 |
| W1-2 | TV-32 |
| W2-1 | TV-04 to 08, 14 to 17, 33 |
| W2-2 | TV-10, 35 to 46, 55, 59, 60 |
| W2-3 | TV-48, 51 to 54, 57 (database and backend), 58; the rules of TV-18, 19 and 23 with the gateway |
| W3-1 | TV-49, 50 |
| W3-3 | TV-24, 56 |
| W4-1 | TV-26 to 30 |
| W4-6 | TV-31 |
| Wave 0 | TV-34 (checked again by the integrator of wave 1) |
| U-01, not in the MVP | TV-18, 19, 23 with real messages of the stores; TV-57 in the Android app |
| U-03, not in the MVP | TV-09, 11, 12, 13 |

**Points of KG_LEGAL_READINESS section 16**

| Point | Where it is built |
|---|---|
| B-01 minimum age | **Done**: 14 for Kyrgyzstan is the default (D-027), the server checks it. W1-5 and W1-6 show it. The founder may choose a higher one |
| B-02 notice of changed terms | **Done** for the date: a major change starts at least 30 days after its publication (BR-1411). Refund on refusal: S-5 |
| B-03, B-06 deadlines | B-03 **done**: 7 working days. B-06: the setting exists, W3-6 uses it |
| B-04, B-05 refund when leaving | Request S-5, W2-3 |
| B-07, B-14 terms and retention | Texts and periods for the lawyer, no package |
| B-08 mark in the picture | W1-5, W1-6: the rating in a corner, at least 5 % of the frame, at the start of every episode (BR-1402) |
| B-09 Kyrgyz interface | W5-3, W5-4. Needs a native reader |
| B-10 prices in som | W2-3 as data, entered by the owner in W2-5 |
| B-11 fiscal receipt | Table `fiscal_receipts` exists, port in W2-3. Needs a chosen cash register service |
| B-12 page about AI | W5-3 |
| B-13 reason of automatic decisions | W2-2 gives a general reason, W3-6 takes the request for a review |
| B-15 rules for ads | Done in D-021 |
| B-16 no ads on given days | Setting `ads.days_without_ads`, W2-2 |
| B-17 local form of a notice | W3-6 |

**Packages the orchestrator installs.** None is paid. Check licence and size first.

| Before wave | Where | Package | For |
|---|---|---|---|
| 2 | `apps/mobile` | `google_mobile_ads` | Rewarded ad and consent form (W2-6) |
| 3 | `apps/backend` | a writer for XLSX and one for PDF, for example `exceljs` and `pdfkit` | Exports (W3-2) |

A package that is found missing during a wave goes into `changeRequests`. A missing one can silently come from the parent folder `C:/project/vyora/node_modules`, so check the `package.json` of the workspace.

**Documents the briefs ask for.** One document per subject instead of several short ones.

| Document | Covers (brief 3 and 6) | Written by |
|---|---|---|
| `docs/DEPLOYMENT.md`, `docs/RUNBOOK.md` | Deployment, incident response, recovery | W5-5 |
| `docs/THREAT_MODEL.md`, `docs/SECURITY_REPORT.md` | Threat model, audit, security test results. The design is ARCHITECTURE 20 | W5-6 |
| `docs/LOAD_REPORT.md` | Benchmarks, capacity. The plan for growth is TECHNICAL_ROADMAP, the cost is FINANCIAL_MODEL | W5-6 |
| `docs/RELEASE_GATE.md` | Evidence for each gate line | W5-6 |
| `docs/SEO.md` | Strategy, what was built, languages | W5-3 |
| `docs/MARKETING.md` | Strategy, how to post on each platform, first calendar, how to read the figures | W5-2 |
| OVERNIGHT_REPORT, PROGRESS, COMPLETED_FEATURES, REMAINING_TASKS, BLOCKERS, OWNER_ACTIONS, TEST_RESULTS | Morning report of brief 6 | Integrator of the last wave that ran |

## 8. Unbound routes

264 of 866 routes are in the contract but not in the MVP. They stay there as design, answer 404 and are missing from OpenAPI, the menus and every text. A client that needs one asks first; nobody binds it on the side. The lists are copied from `packages/contracts/src/route-plan.ts`, which wins.

| No. | Group | Routes | Why it waits |
|---|---|---|---|
| U-01 | Store purchases, customer portal | 9 | No company account at Apple, Google or Stripe |
| U-02 | Evidence for chargebacks, traced unlocks | 3 | Recording and closing a dispute is in W2-3. Evidence goes to the bank by mail until disputes are frequent |
| U-03 | Coins that are given away: daily bonus, tasks, promo codes, referrals | 24 | MVP_SCOPE: waits. The Rewards tab stays hidden |
| U-04 | Bundles, archive, bulk edits | 8 | Less than ten titles at launch |
| U-05 | Ranking versions and explanations | 5 | The seeded formula of BR-903 runs; nobody tunes it without data |
| U-06 | Notifications: inbox, push, broadcasts | 16 | Not in brief 6 section 3. Transactional e-mail of wave 0 stays. First item after the MVP, because it brings viewers back |
| U-07 | Less used staff reports and tools | 19 | The main facts are in the bound reports and exports. The rest waits for a larger team |
| U-08 | Creator disputes | 17 | Only our own team publishes, so there are no strikes and no takedown appeals. A suspended viewer writes a ticket |
| U-09 | Media administration | 10 | Done in the provider console until storage costs matter |
| U-10 | AI comfort and benchmarks | 31 | One model per step is enough for the first series. Comparing models waits for a second paid one |
| U-11 | Studio teamwork and comfort | 63 | One team of a few people. Members, comments, locks, history and the edit agent come with outside creators |
| U-12 | Automatic language publishing, lip sync | 11 | A person approves every language. Lip sync waits for a model with a commercial licence |
| U-13 | Automatic posting, social connections, experiments | 37 | MVP_SCOPE: waits. Posts are downloaded and published by hand |
| U-14 | Editorial pages, search console figures | 10 | No articles are planned; the console needs an account |

**U-01 Store purchases, customer portal**

- `monetization` (4): submitApplePurchase, submitGooglePurchase, restorePurchases, createBillingPortal
- `admin` (2): setProductStoreSkus, createPaymentProvider
- `finance` (3): syncSubscription, transferSubscription, listBillingEvents

**U-02 Evidence for chargebacks, traced unlocks**

- `finance` (3): submitDisputeEvidence, listTracedUnlocks, revokeTracedUnlocks

**U-03 Coins that are given away: daily bonus, tasks, promo codes, referrals**

- `wallet` (7): getRewardSummary, claimDailyReward, listTasks, claimTask, redeemPromoCode, getReferral, applyReferralCode
- `admin` (15): listPromotions, createPromotion, getPromotion, updatePromotion, changePromotionStatus, listPromoCodes, createPromoCodes, updatePromoCode, listTasks, createTask, updateTask, listRewards, decideReward, listReferrals, decideReferral
- `finance` (1): grantCoinsInBulk
- `analytics` (1): getRewardsReport

**U-04 Bundles, archive, bulk edits**

- `admin` (8): listBundles, createBundle, updateBundle, archiveSeries, bulkUpdateSeries, bulkUpdateEpisodes, setSeriesPrices, setEpisodesAccess

**U-05 Ranking versions and explanations**

- `catalog` (2): getFeedItemWhy, listTrendingSearches
- `admin` (3): listRankingConfigs, createRankingConfig, activateRankingConfig

**U-06 Notifications: inbox, push, broadcasts**

- `notifications` (16): listNotifications, getUnreadCount, markNotificationsRead, getNotificationPreferences, updateNotificationPreferences, registerPushToken, deletePushToken, unsubscribe, listCampaigns, createCampaign, estimateAudience, getCampaign, updateCampaign, sendCampaignTest, sendCampaign, cancelCampaign

**U-07 Less used staff reports and tools**

- `analytics` (3): listEvents, getProductionReport, getTrustReport
- `admin` (5): listReportSchedules, createReportSchedule, updateReportSchedule, deleteReportSchedule, updateRole
- `finance` (2): listDebtEntries, getOperation
- `security` (9): getSignInReport, listSessions, revokeSessions, getConcurrency, getCapacity, listScans, rescanFile, releaseFile, deleteQuarantinedFile

**U-08 Creator disputes**

- `moderation` (16): getSummary, createCase, getUserHistory, listAppeals, decideAppeal, listMyDecisions, createAppeal, listMyNotices, submitCounterNotice, listStrikes, removeStrike, replaceVoiceConsent, listLikenessReleases, createLikenessRelease, replaceLikenessRelease, revokeLikenessRelease
- `engagement` (1): uploadTicketAttachment

**U-09 Media administration**

- `media` (10): importManifest, getAssetLineage, replaceAsset, setAssetFocus, deleteAsset, getStorage, updateStorageLifecycle, cleanUpStorage, getCdn, purgeCdn

**U-10 AI comfort and benchmarks**

- `ai` (31): streamJob, streamJobs, rateResult, exportJobs, exportCosts, requestBudget, createProvider, compareModels, deleteProjectRouting, listSafetyTerms, createSafetyTerm, deleteSafetyTerm, createPromptTemplate, setJobPriority, listDeadLetters, resolveDeadLetter, listBenchmarkSuites, createBenchmarkSuite, getBenchmarkSuite, updateBenchmarkSuite, publishBenchmarkSuite, getBenchmarkComparison, exportBenchmarkReport, getBlindSamples, rateBlindSamples, listBenchmarkRuns, createBenchmarkRuns, getBenchmarkRun, listRecommendations, createRecommendation, applyRecommendation

**U-11 Studio teamwork and comfort**

- `studio` (38): listPeople, setMember, removeMember, listComments, createComment, updateComment, deleteComment, acquireEditLock, releaseEditLock, keepStaleStage, listBibleVersions, getBibleVersion, restoreBibleVersion, proposeBibleUpdate, getLocation, deleteLocation, setLocationReferences, generateLocationReferences, setScriptBrief, getScriptContext, restoreScriptVersion, getScriptImpact, overrideScriptCheck, assignShotModel, setShotOrder, previewShotPrompt, listShotPromptHistory, listAudioLibrary, listTimelineVersions, streamRender, getRenderLog, listAgentEdits, createAgentEdit, getAgentEdit, streamAgentEdit, reviseAgentEdit, cancelAgentEdit, applyAgentEdit
- `characters` (19): extractCharacters, listProposals, applyProposals, compareCharacters, listRelationships, setRelationships, listCharacterScenes, deleteOutfit, listCandidates, generateCandidates, decideCandidate, compareIdentityVersions, getContinuity, setContinuity, updateVoice, generateVoice, listVoiceConsents, requestVoiceConsent, listLikenessReleases
- `quality` (6): listQueue, getReview, listMasters, createMaster, getQcChecklist, setQcChecklist

**U-12 Automatic language publishing, lip sync**

- `localization` (11): createLanguage, listAutoPublishPolicies, createAutoPublishPolicy, renewAutoPublishPolicy, revokeAutoPublishPolicy, listReviews, setReviewer, cancelVersion, syncSubtitles, getLipSync, runLipSync

**U-13 Automatic posting, social connections, experiments**

- `marketing` (33): runCampaignSteps, pauseCampaign, resumeCampaign, completeCampaign, setCampaignLearnings, setCampaignSpendLimit, publishPost, markPostRemoved, getPostMetrics, proposeSlots, getAccount, connectAccount, completeAccountConnection, refreshAccount, disconnectAccount, getAccountMetrics, refreshAccountMetrics, listAutomationGrants, createAutomationGrant, revokeAutomationGrant, getLinkClicks, listPostResults, importMetrics, listExperiments, createExperiment, getExperiment, updateExperiment, startExperiment, stopExperiment, concludeExperiment, applyExperimentWinner, listAssignments, recordExposures
- `branding` (4): updateKit, recordTrademarkCheck, updateAsset, exportKitVersion

**U-14 Editorial pages, search console figures**

- `seo` (10): listEditorialTeasers, getEditorial, listPerformance, listEditorialPages, createEditorialPage, getEditorialPage, updateEditorialPage, upsertEditorialTranslation, publishEditorialPage, archiveEditorialPage

**Screens that stay hidden:** V13, V14, V22, S17, A27, A28, A29, A35, A40, A41, A43. A37 shows a list without connections. S08 has no pictures, S22 no budget request, A14 no dead letters.

**Jobs that are not started:** `notifications.*`, `marketing.publish`, `admin.report-schedules`, `seo.performance-import`, `search.reindex` (the search index sits on the title table and needs no job).

## 9. Requests to schema, contract and architecture

Owner of every open row: the integrator of the wave in the last column. No package works around them.

| No. | Request | Reason | State |
|---|---|---|---|
| S-1 | Receipt of a payment and of a refund: number, address, state, error | B-11 | **Done**: table `fiscal_receipts`, queue `billing.receipt` |
| S-2 | `billing` may import `moderation`, and `media` declares a port for rights that `rights` fills | The refund request opens a ticket. `CreateUploadRequest.rights` is required, but its table belongs to a higher layer | **Done**: ARCHITECTURE 3.3, port `ASSET_RIGHTS` |
| S-3 | Setting with days and countries without ads | B-16 | **Done**: `ads.days_without_ads`, BR-513 |
| S-4 | Deadlines by country for data requests, reports and notices | B-03, B-06, B-17 | **Done**: `privacy.request_due_working_days`, `support.answer_due_working_days`, `legal.terms_notice_days`. One value for everybody instead of one per country: the strictest law is kept everywhere, and nobody has to know the country of a person. B-17 (30 days for a blocked work) stays a rule of W3-6 |
| S-5 | Refund of unspent purchased coins and of the unused part of a plan when leaving, as a setting by country | B-04, B-05. The rule of the brief stays the default | Settings and rules exist (BR-627, BR-727), both lists are empty. The answer of the lawyer fills them |
| S-6 | SCREENS V11: one ad instead of "0/3", V08: no promise of notifications | BR-214, U-06 | **Done** in the design documents |
| S-7 | `analytics.rollup` per title and `AnalyticsService.seriesStats` | Ranking (W1-4) | Open, wave 1 (section 2) |
| S-8 | `WEB_SERVER_TOKEN` in `publicApi` of the web app | ARCHITECTURE 20.2 | API side done, `publicApi` sends it. Open: name it in the deployment settings of the web app (W5-5) |
| S-9 | Split `.claude/workflows/plan-packages.json` like the table "Packages in two parts" | Package too large for one review | Open, before wave 2 (W2-3) and wave 4 (W4-2) |
| S-10 | Free episodes follow BR-101: `defaultFreeEpisodeCount` and `series.free_episode_count_auto` | A short series has nothing to sell with 10 free episodes | Column, setting and function exist. Open, integration of wave 1: `catalog/series.service.ts` sets `auto = true` and the number when a series is created, when its type changes and when an episode is added, removed or published (after the first publication only upwards); it sets `auto = false` for a film. `access-config.service.ts` sets `auto = false` with a number and handles `freeEpisodeCountAuto: true`. The start page and the app config keep showing the setting, as "up to 10 episodes free" |
| S-11 | Tests of wave 1 with fixed defaults: price 50, duration 48 hours | The defaults are 40 coins and 72 hours (D-023, D-024) | **Done** in `modules/access`: the tests read the setting and the policy |
| S-12 | Focus of a key picture: `media.setAssetFocus`, `focus` in the answers of the catalog and of media, a small editor with four lines in the content desk | QUALITY_BAR 4: a title never covers a face | Column, schema and route exist. Open: catalog answers at the integration of wave 1, route and editor with W3-5. `framing.ts` of the web app takes the values then |
| S-13 | Generated Dart of the app after a change of the contract: `node tool/generate.mjs` in `apps/mobile` | Settings, routes and fields were added | Open, owner of the app; CI compares it |

## 10. What only the founder can do

| Action | Opens |
|---|---|
| Company and bank account, contract with Freedom Pay | Gate 5 and 7, first real payment |
| AdMob account, developer account for Google Play | Gate 3 |
| Account for e-mail, hosting, storage, domain | Gate 1 and 14, closed test |
| Key for a text model and a voice model with a budget, or approval to use only local models | Gate 10 and 12 |
| Approve the launch series, and decide its number of free episodes | Gate 2, anything to sell |
| Lawyer, accountant, question to the Cinema Department, trademark search | Gate 15, 18 and 19 |
| Signing key for Android | Build for testers |
| A native reader for the Kyrgyz texts | B-09 |

No package opens an account, buys something, enters a credential or publishes.

## 11. Risks

1. One night does not finish 30 packages with review and integration. Stop after a wave that is integrated and green, never in the middle. The shortest way to the closed test is in section 3.
2. Engineers of one wave work in parallel and depend on each other. A signature that drifts breaks others. So: types first, signatures from ARCHITECTURE.md, real combination only at integration.
3. Gate lines 3, 5 and 7 cannot close without accounts and contracts of the founder. Everything before that is tested against doubles in test code, and must be described that way.
4. The launch series has 5 episodes. By the rule of BR-101 three are free and two can be sold, which teaches us little about paying. A longer season, or another free count for this series, is a decision of the founder.
5. 264 routes of the contract are not bound. If a client calls one, it looks finished and fails. The typed web client refuses them, the app has no such protection, so the route check of section 2 must run in CI from wave 1 on.
6. Wave 4 depends on local models on a GPU that other work uses. A generation test can be impossible during the night. The studio must work fully by hand and with uploaded takes.
7. No text or voice model is connected. Script, translation and voice steps then run by hand, and gate line 10 stays open until keys exist or the founder approves local models only.
8. The machine has 16 GB of memory. FFmpeg, Next.js, PostgreSQL and tests of four engineers at once can fail for lack of memory. Two test workers, one build at a time.
9. The web has no ad network with a signed callback. On the web a locked episode opens only with coins or a plan, and until a payment contract exists it opens with nothing.
10. No Mac and no iPhone: iOS is compiled in CI and not tested by anyone.
11. One point of Kyrgyz law that changes money is still open: the refund of unspent coins when a person leaves (S-5). It waits for the lawyer. Receipts and days without ads have their fields.
12. The restore drill of W5-5 runs on this machine only. The drill on the real hosting stays open until an account exists.
13. Attribution and retention figures of a closed test with 100 people are rough. The dashboard must show the count beside each rate.

