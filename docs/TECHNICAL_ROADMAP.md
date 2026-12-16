# DASTOVIA: technical roadmap

_2026-12-17. What we build in which order, and what makes us change the infrastructure. Design: docs/ARCHITECTURE.md. Work packages: docs/IMPLEMENTATION_PLAN.md. Release gate: docs/MVP_SCOPE.md. Server prices: docs/research/infrastructure.md sections 4 and 8, read 2026-12-16._

## Order of work

| Wave | Brief 6 | Result somebody can use | Gate lines it closes |
|---|---|---|---|
| 0 | P0 | Server core, sign-up and login, first migration, web and Android shells | 1 |
| 1 | P1 | A stranger watches the launch series from home page to last second, and resumes on another device | 2, 8 |
| | | **Closed test can start** once 13, 14, 16, 17 and 19 are proven for this part | |
| 2 | P2 | Episode 11 opens by ad, coins or plan; every movement is in the ledger | 3, 4, 5, 6, 7 |
| 3 | P3 | The owner sees income, cost and users, and changes the daily limit and prices | 9 |
| 4 | P4 | One episode made in the studio from idea to published video, with its cost | 10, 12 |
| 5 | P5, P6 | Poster, trailer, clips, search pages; load, security and recovery tests | 11, 13, 14, 16 |
| | | **Public launch** after 15 and 18 and the founder's word | all |

Lines 3, 5 and 7 stay open after wave 2 until real accounts exist. The code then reports "awaiting configuration"; it does not pretend.

Three changes to the order in the briefs:

- **A backup and a restore test come before the closed test,** not in the last wave. Viewer accounts are real data from the first day.
- **The first payment adapter is Freedom Pay, not Stripe or Play Billing.** The contract and schema know only Apple, Google and Stripe today; a neutral web acquirer has to come with wave 2 (payments research section 7). Som prices and fiscal receipts belong to the same work.
- **The launch series does not wait for the studio.** It is made now with the local tools and loaded by the upload path of wave 1. The studio then automates steps that have worked by hand.

## Infrastructure decisions

Nothing here is bought yet. Each purchase is the founder's (D-018).

| Part | Why this one | Cost a month | Effort to run | Holds until | Way out |
|---|---|---|---|---|---|
| **One backend codebase in four process roles** (API, scheduler, media, AI) | One team, one database; heavy AI and video work still cannot stop playback | Included in the servers | Low | The media or AI image slows deployments, or a part needs its own team | Each role already runs alone; split the image, then the code |
| **Hetzner** server, test server, encoder on demand | Cheapest compute we compared | About $29 to $36 | Medium: our own updates and deployment | One machine cannot give 99.9%: the day paying viewers rely on it | Second server and balancer; containers run elsewhere unchanged |
| **Neon PostgreSQL** with point-in-time recovery | The ledger may lose at most 5 minutes (NFR-AVAIL-02) | $25 to $40, later $45 to $90 | Low | Sustained load near 16 compute units, or a law that demands local storage | Plain PostgreSQL 17: dump, replicate, switch |
| **R2 and Cloudflare CDN, our own HLS** | No traffic fee; at 1 million minutes about $26 plus encoding against $1,050 on Stream; full control of languages | $5 to $15, later about $50 | Medium: we own the packaging | Cloudflare refuses our use of video in writing | The delivery interface has a second driver; Bunny costs $64 to $381 at the same volume |
| **Queue in PostgreSQL** (pg-boss) | Job and data change in one transaction; nothing more to run | $0 | Low | Queue tables show up in slow queries, or a second API server needs exact shared limits | Redis for limits first, queue later |
| **Search in PostgreSQL** | Enough for a small catalogue | $0 | Low | 50,000 series-language documents, or p95 above 150 ms | A search engine fed from the same events |
| **Sentry and Grafana, free plans** | Errors and alerts from the first day | $0 | Low | 5,000 errors a month or a second person | Paid plan, $19 to $29 |
| **No DRM, no second region, no event stream, no Kubernetes** | They protect or scale something we do not have yet | $0 | - | A licence partner demands DRM; a market shows slow starts | Added at the player, the CDN and the event outbox |

Total: **$65 to $95 a month for the test, $130 to $250 at 1 million delivered minutes.**

## Growth, step by step

An episode lasts about 90 seconds, so every 1,000 people watching at once start about 11 episodes a second and draw about 1.5 Gbit/s, nearly all from the CDN (INFERENCE: 1,000 / 90, and 1.5 Mbit/s each).

| People watching at once | Episode starts a second | Video traffic | What changes |
|---|---|---|---|
| 100 | 1 | 0.15 Gbit/s | Nothing. Closed test |
| 1,000 | 11 | 1.5 Gbit/s | **MVP gate:** load test passes the latency targets of the PRD on one server |
| 10,000 | 111 | 15 Gbit/s | Two API servers, balancer, read replica, Redis for limits |
| 100,000 | 1,111 | 150 Gbit/s | Several API servers, partitioned event tables, a CDN contract |
| 1,000,000 | 11,111 | 1.5 Tbit/s | Several regions and CDNs. A capacity paper only; nothing is built for it |

Steps above 1,000 are estimates until measured. NFR-PERF-13 (5,000 streams, tested at three times that) becomes the gate for opening Kazakhstan and Uzbekistan, not for the MVP. Until a load test has run, we name no capacity.

**Move one step up when** any target holds for a week: API p95 above target, database CPU above 60% at peak, free connections under 20%, or the next campaign is expected to triple the peak.

## AI production

| Step | Tool now | Next | Trigger |
|---|---|---|---|
| Pilots | Local FLUX.2 klein and Wan 2.2, about 10 hours a finished minute | Paid image-to-video for shots that fail | A pilot is approved |
| Season | - | One paid video provider with a monthly cap | $38 benchmark done, founder releases the season budget |
| Second provider | - | Adapter behind the same interface | The first fails twice in a month, or a benchmark beats it on faces or price |
| Own rented GPU | - | RTX 4090 by the hour, about $3.50 of video a finished minute | Quality of local models accepted by viewers, and more than two seasons a month |

Every job stores model, licence, price and result. A model without a commercial licence cannot be used in a published series.

## After the MVP, in order

1. Uzbek and Kazakh dubs, local checkouts, purchases inside the Android app through a company Google can pay.
2. Apple app and purchases. Needs a Mac for testing.
3. Automatic clips from episodes and measured search pages.
4. Tests of price, daily limit and length of the ad unlock.
5. Recommendations that learn. Not before there is enough history to check them against the simple formula.
6. Studio for outside creators.
